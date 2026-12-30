//! What happens on the computer apart from the actions: the song that plays, the sound devices in use, the microphone, a call, screenshots, finished downloads, and whether anybody is there.
//! Only what the window needs is watched.

use crate::HardwareEventPayload;
use action_executor_windows as executor;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

const PAUSE: Duration = Duration::from_secs(1);
const FOLDER_PAUSE: Duration = Duration::from_secs(2);
/// Asking the taskbar costs more than the rest.
const UNREAD_PAUSE: Duration = Duration::from_secs(3);
/// While the modules are dark, so that they wake up at once, and for the clipboard, so that a screenshot is there when the user looks at the dial.
const SHORT_PAUSE: Duration = Duration::from_millis(250);
/// A fader that rests between two steps reports both of them by turns.
const FADER_NOISE: u8 = 1;

/// The base tells its position twice a second, and Windows can take that for use of the computer.
const BASE_REPORTS: usize = 8;
const BASE_SILENCE: Duration = Duration::from_secs(3);
/// Input this close to a report of the base is taken for the report.
const BASE_TIME: Duration = Duration::from_millis(120);

/// The last real use of the keyboard or the mouse.
struct LastInput {
    at: Instant,
    /// Checked with the next look, because the report of the base may still be on its way.
    waiting: Option<Instant>,
}

impl LastInput {
    fn update(&mut self, input: Instant, base: &VecDeque<Instant>, now: Instant) -> Duration {
        let near = |one: Instant, other: Instant| one.max(other).duration_since(one.min(other)) < BASE_TIME;
        if base.back().is_none_or(|last| now.duration_since(*last) > BASE_SILENCE) {
            self.waiting = None;
            self.at = self.at.max(input);
        } else if let Some(before) = self.waiting.replace(input) {
            if !base.iter().any(|report| near(*report, before)) { self.at = self.at.max(before); }
        }
        now.saturating_duration_since(self.at)
    }
}

/// When the modules should go dark. No minutes means never.
#[derive(Clone, Copy, Default, Deserialize)]
#[serde(default)]
pub struct Blank { minutes: u32, locked: bool, /** The screen saver comes after so many minutes. */ saver: u32, /** It does not come over a game, a film or a presentation. */ busy: bool, /** Something else keeps it away, for example a recording. */ hold: bool, /** A call sends it away. */ call: bool, /** The first press only wakes the screens. */ wakes: bool }

impl Blank {
    fn wanted(self) -> bool { self.minutes > 0 || self.locked || self.saver > 0 }
    fn is_due(self, idle: Duration, locked: bool) -> bool { (self.locked && locked) || (self.minutes > 0 && idle >= Duration::from_secs(u64::from(self.minutes) * 60)) }
    fn saves(self, idle: Duration, calls: bool, taken: impl FnOnce() -> bool) -> bool {
        self.saver > 0 && idle >= Duration::from_secs(u64::from(self.saver) * 60) && !self.hold && !(self.call && calls) && !(self.busy && taken())
    }
}

/// When the moving pictures stand still.
#[derive(Clone, Copy, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Rest { full_screen: bool, battery: bool }

impl Rest {
    fn wanted(self) -> bool { self.full_screen || self.battery }
    fn now(self) -> bool { (self.full_screen && executor::screen_is_taken()) || (self.battery && executor::on_battery()) }
}

#[derive(Clone, Copy, Default, Deserialize)]
pub struct Watched { song: bool, devices: bool, microphone: bool, call: bool, screenshots: bool, downloads: bool, #[serde(default)] whatsapp: bool, blank: Blank, #[serde(default)] rest: Rest }

impl Watched {
    fn any(self) -> bool { self.song || self.devices || self.microphone || self.call || self.screenshots || self.downloads || self.whatsapp || self.blank.wanted() || self.rest.wanted() }
}

#[derive(Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Computer {
    microphone_muted: bool,
    /// File name of the program.
    call: Option<String>,
    call_name: Option<&'static str>,
    /// Unread chats of WhatsApp. Nothing when its button is not on the taskbar.
    unread: Option<u32>,
    /// Nobody is there, so the modules should be dark.
    dark: bool,
    /// Nobody has been there for a while, so the modules show the screen saver.
    saver: bool,
}

/// The last use of the modules. Windows does not count them as input.
struct Touch { at: Instant, /** The screens are dark or show the screen saver. */ away: bool, wakes: bool, /** Controls whose press only woke the screens, until they are released. */ woke: HashSet<(String, Option<u8>)>, faders: HashMap<u8, u8>, base: VecDeque<Instant> }

impl Default for Touch {
    fn default() -> Self { Self { at: Instant::now(), away: false, wakes: false, woke: HashSet::new(), faders: HashMap::new(), base: VecDeque::new() } }
}

impl Touch {
    /// Whether the event did nothing more than waking the screens.
    fn only_wakes(&mut self, event: &HardwareEventPayload) -> bool {
        let control = (event.control_type.clone(), event.control_index);
        match event.event_type.as_str() {
            "buttonPressed" | "dialButtonPressed" if self.away && self.wakes => { self.woke.insert(control); true }
            "buttonPressed" | "dialButtonPressed" => { self.woke.remove(&control); false }
            "buttonReleased" | "dialButtonReleased" => self.woke.remove(&control),
            _ => false,
        }
    }

    /// Whether somebody really used a control.
    fn is_use(&mut self, event: &HardwareEventPayload) -> bool {
        let (Some(index), Some(value)) = (event.control_index, event.value) else { return true };
        if event.event_type != "faderValueChanged" { return true; }
        // The first report has the positions of all faders.
        let rest = self.faders.entry(index).or_insert(value);
        let moved = rest.abs_diff(value) > FADER_NOISE;
        if moved { *rest = value; }
        moved
    }
}

/// A file that a browser has finished downloading.
#[derive(Clone, Serialize)]
struct Download {
    path: PathBuf,
    name: String,
    /// It can be opened. Otherwise only its folder is.
    document: bool,
}

enum Message { Watch(Watched), Touched, /** Something has been changed here, so it is worth looking at once. */ Look }

#[derive(Clone, PartialEq, Serialize)]
struct SongState {
    title: String,
    artist: String,
    playing: bool,
    /// Seconds from the start, and of the whole song.
    time: Option<(u32, u32)>,
    /// Changes with the picture, which `get_song_cover` returns. Zero means that there is none.
    cover: u32,
    shuffle: Option<bool>,
    repeat: Option<&'static str>,
    /// The song comes from Spotify itself, and not for example from a browser.
    spotify: bool,
    /// What plays it and where, so that the user may leave some of it out.
    source: &'static str,
    site: Option<&'static str>,
    player: String,
}

#[derive(Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device { id: String, name: String, is_default: bool }

#[derive(Clone, PartialEq, Serialize)]
pub struct Devices { output: Vec<Device>, input: Vec<Device> }

fn devices(list: &[executor::SoundDevice]) -> Vec<Device> {
    list.iter().map(|device| Device { id: device.id.clone(), name: device.name.clone(), is_default: device.is_default }).collect()
}

pub struct Surroundings {
    sender: Sender<Message>,
    touch: Mutex<Touch>,
    cover: Mutex<Vec<u8>>,
    /// The last one as a BMP file, until the window takes it.
    screenshot: Mutex<Vec<u8>>,
    /// Only these can be opened.
    downloads: Mutex<Vec<PathBuf>>,
}

impl Surroundings {
    pub fn start(app: AppHandle) -> Self {
        let (sender, receiver) = mpsc::channel();
        crate::guard::vital(&app.clone(), "surroundings", move || run(&app, &receiver));
        Self { sender, touch: Mutex::default(), cover: Mutex::default(), screenshot: Mutex::default(), downloads: Mutex::default() }
    }

    fn touch(&self) -> MutexGuard<'_, Touch> { self.touch.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

    pub fn look(&self) { let _ = self.sender.send(Message::Look); }

    pub fn base_report(&self) {
        let base = &mut self.touch().base;
        if base.len() == BASE_REPORTS { base.pop_front(); }
        base.push_back(Instant::now());
    }

    /// False when the event only woke the screens, so that it does nothing else.
    pub fn hardware_event(&self, event: &HardwareEventPayload) -> bool {
        let mut touch = self.touch();
        if !touch.is_use(event) { return true; }
        touch.at = Instant::now();
        let only_wakes = touch.only_wakes(event);
        // The next press is meant for the action already.
        if std::mem::take(&mut touch.away) { let _ = self.sender.send(Message::Touched); }
        !only_wakes
    }
}

fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> { value.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

fn run(app: &AppHandle, receiver: &Receiver<Message>) {
    executor::init_thread();
    let mut watched = Watched::default();
    let (mut media, mut covers, mut cover) = (executor::MediaWatcher::default(), 0, 0);
    let (mut outputs, mut inputs) = (executor::DeviceList::default(), executor::DeviceList::default());
    let mut song: Option<Option<SongState>> = None;
    let mut known: Option<Devices> = None;
    let mut computer: Option<Computer> = None;
    let (mut clipboard, mut downloads) = (None, None);
    let mut calls = executor::CallWatcher::default();
    let mut last_input = LastInput { at: Instant::now(), waiting: None };
    let mut next_look = Instant::now();
    let mut next_folder_look = Instant::now();
    let (mut chats, mut unread, mut next_unread_look) = (executor::UnreadWatcher::default(), None, Instant::now());
    loop {
        let away = computer.as_ref().is_some_and(|computer| computer.dark || computer.saver);
        let message = if watched.any() { receiver.recv_timeout(if away || watched.screenshots { SHORT_PAUSE } else { PAUSE }) } else { receiver.recv().map_err(|_| RecvTimeoutError::Disconnected) };
        let message_was_silence = matches!(message, Err(RecvTimeoutError::Timeout));
        match message {
            // A new window does not know anything yet.
            Ok(Message::Watch(new)) => {
                if !watched.blank.wanted() { last_input = LastInput { at: Instant::now(), waiting: None }; }
                if new.whatsapp && !watched.whatsapp { next_unread_look = Instant::now(); }
                watched = new; song = None; known = None; computer = None;
            }
            Ok(Message::Touched | Message::Look) => {}
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        if !watched.screenshots { clipboard = None; }
        else if let Some(copied) = clipboard.get_or_insert_with(executor::ClipboardWatcher::default).next() {
            let picture = if let executor::Copied::Screenshot(picture) = copied { picture } else { Vec::new() };
            let is_new = !picture.is_empty();
            *lock(&app.state::<Surroundings>().screenshot) = picture;
            let _ = app.emit("screenshot", is_new);
        }
        // The rest changes less often and costs more to ask about.
        if message_was_silence && !away && Instant::now() < next_look { continue; }
        next_look = Instant::now() + PAUSE - SHORT_PAUSE / 2;
        if watched.song {
            if media.refresh() {
                let picture = media.cover().unwrap_or_default();
                covers += 1;
                cover = if picture.is_empty() { 0 } else { covers };
                *app.state::<Surroundings>().cover.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = picture.to_vec();
            }
            let now = media.song().map(|now| SongState { title: now.title.clone(), artist: now.artist.clone(), playing: now.playing, time: now.time, cover, shuffle: now.shuffle, repeat: now.repeat, spotify: now.source == "music" && now.player.to_lowercase().contains("spotify"), source: now.source, site: now.site, player: now.player.clone() });
            if song.as_ref() != Some(&now) { let _ = app.emit("song", &now); }
            song = Some(now);
        }
        if watched.devices {
            let now = Devices { output: devices(outputs.current(false)), input: devices(inputs.current(true)) };
            if known.as_ref() != Some(&now) { let _ = app.emit("sound-devices", &now); }
            known = Some(now);
        }
        if !watched.downloads { downloads = None; }
        else if Instant::now() >= next_folder_look {
            next_folder_look = Instant::now() + FOLDER_PAUSE;
            for path in downloads.get_or_insert_with(executor::DownloadWatcher::default).next() {
                let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
                lock(&app.state::<Surroundings>().downloads).push(path.clone());
                let _ = app.emit("download", Download { document: executor::is_document(&path), name, path });
            }
        }
        if !watched.whatsapp { unread = None; }
        else if Instant::now() >= next_unread_look { unread = chats.now(); next_unread_look = Instant::now() + UNREAD_PAUSE; }
        let call = if watched.call { calls.now() } else { None };
        app.state::<crate::animations::Player>().rest(watched.rest.now());
        let (dark, saver) = if watched.blank.wanted() {
            let now = Instant::now();
            let surroundings = app.state::<Surroundings>();
            let touch = surroundings.touch();
            let input = executor::idle_time().and_then(|idle| now.checked_sub(idle)).unwrap_or(now);
            let idle = last_input.update(input, &touch.base, now).min(touch.at.elapsed());
            drop(touch);
            (watched.blank.is_due(idle, watched.blank.locked && executor::is_locked() == Some(true)), watched.blank.saves(idle, call.is_some(), executor::screen_is_taken))
        } else { (false, false) };
        let now = Computer {
            microphone_muted: watched.microphone && executor::microphone_muted() == Some(true),
            call_name: call.as_ref().map(|call| call.name),
            call: call.map(|call| call.program),
            unread,
            dark,
            saver,
        };
        if computer.as_ref() != Some(&now) {
            let surroundings = app.state::<Surroundings>();
            let mut touch = surroundings.touch();
            (touch.away, touch.wakes) = (now.dark || now.saver, watched.blank.wakes);
            drop(touch);
            let _ = app.emit("computer", &now);
        }
        computer = Some(now);
    }
}

#[tauri::command]
pub fn watch_surroundings(surroundings: State<'_, Surroundings>, watched: Watched) {
    if surroundings.sender.send(Message::Watch(watched)).is_err() { eprintln!("[SURROUNDINGS-THREAD-GONE]"); }
}

/// The picture of the song, as the player gives it.
#[tauri::command(async)]
pub fn get_song_cover(surroundings: State<'_, Surroundings>) -> tauri::ipc::Response {
    tauri::ipc::Response::new(surroundings.cover.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone())
}

/// The last screenshot as a BMP file. It is given only once.
#[tauri::command(async)]
pub fn take_screenshot(surroundings: State<'_, Surroundings>) -> tauri::ipc::Response { tauri::ipc::Response::new(std::mem::take(&mut *lock(&surroundings.screenshot))) }

/// Opens a file that was announced before, or its folder.
#[tauri::command(async)]
pub fn open_download(surroundings: State<'_, Surroundings>, path: PathBuf) -> Result<(), String> {
    if lock(&surroundings.downloads).contains(&path) { executor::open_download(&path) } else { Err(format!("Nie ma takiego pliku: {}", path.display())) }
}

/// Devices that can be chosen for the action now.
#[tauri::command(async)]
pub fn list_sound_devices() -> Result<Devices, String> {
    // Its own thread, because the shared one may use another kind of COM apartment.
    thread::spawn(|| Ok(Devices { output: devices(&executor::list_devices(false)?), input: devices(&executor::list_devices(true)?) }))
        .join().map_err(|_| "Nie udało się odczytać urządzeń dźwięku.".to_string())?
}

/// Whether the WhatsApp application is on this computer.
#[tauri::command(async)]
pub fn is_whatsapp_installed() -> bool { executor::whatsapp_installed() }

/// Number of the input that an external monitor shows now. Monitors are counted from 1.
#[tauri::command(async)]
pub fn read_monitor_input(monitor: usize) -> Result<u8, String> { executor::monitor_input(monitor) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_modules_go_dark_when_nobody_is_there() {
        let due = |minutes, locked, idle, is_locked| Blank { minutes, locked, ..Default::default() }.is_due(Duration::from_secs(idle), is_locked);
        assert!(due(10, false, 600, false) && due(0, true, 0, true));
        assert!(!due(10, false, 599, true) && !due(0, true, 9999, false) && !due(0, false, 9999, true));
    }

    #[test]
    fn reports_of_a_leaning_base_are_not_a_use() {
        let start = Instant::now();
        let at = |milliseconds| start + Duration::from_millis(milliseconds);
        let mut last = LastInput { at: start, waiting: None };
        let mut base = VecDeque::new();
        // Looks every second for a minute. The base reports every half a second, and Windows counts it.
        let mut look = |last: &mut LastInput, from: u64, input: &dyn Fn(u64) -> u64| (from..from + 60).map(|second| {
            for report in [second * 1000, second * 1000 + 500] { if base.len() == BASE_REPORTS { base.pop_front(); } base.push_back(at(report)); }
            last.update(at(input(second * 1000 + 700)), &base, at(second * 1000 + 700))
        }).last().unwrap().as_millis();
        assert_eq!(look(&mut last, 1, &|now| now - 185), 60_700);
        // One key pressed in the 80th second.
        assert_eq!(look(&mut last, 61, &|now| if now == 80_700 { 80_300 } else { now - 185 }), 120_700 - 80_300);
        // Without the base every input counts at once.
        assert_eq!(last.update(at(130_000), &VecDeque::new(), at(130_100)).as_millis(), 100);
    }

    #[test]
    fn the_saver_waits_for_what_is_going_on() {
        let blank = Blank { saver: 3, busy: true, call: true, ..Default::default() };
        let saves = |blank: Blank, idle, calls, taken| blank.saves(Duration::from_secs(idle), calls, || taken);
        assert!(saves(blank, 180, false, false) && !saves(blank, 179, false, false));
        assert!(!saves(blank, 180, true, false) && !saves(blank, 180, false, true) && !saves(Blank { hold: true, ..blank }, 180, false, false));
        assert!(saves(Blank { busy: false, call: false, ..blank }, 180, true, true) && !saves(Blank::default(), 9999, false, false));
    }

    #[test]
    fn the_first_press_only_wakes() {
        let event = |kind: &str, index| HardwareEventPayload { device_id: "k".into(), control_type: "button".into(), control_index: Some(index), event_type: kind.into(), value: None, previous: None, direction: None, raw_direction: None, timestamp_ms: 0 };
        let mut touch = Touch { away: true, wakes: true, ..Default::default() };
        assert!(touch.only_wakes(&event("buttonPressed", 1)));
        touch.away = false;
        // The release of the same key does nothing either, and the next press works.
        assert_eq!([("buttonPressed", 2), ("buttonReleased", 2), ("buttonReleased", 1), ("buttonPressed", 1), ("buttonReleased", 1)].map(|(kind, index)| touch.only_wakes(&event(kind, index))), [false, false, true, false, false]);
        assert!(!Touch { away: true, ..Default::default() }.only_wakes(&event("buttonPressed", 1)));
    }

    #[test]
    fn a_resting_fader_is_not_a_use() {
        let mut touch = Touch::default();
        let mut fader = |value| touch.is_use(&HardwareEventPayload {
            device_id: "f".into(), control_type: "fader".into(), control_index: Some(1), event_type: "faderValueChanged".into(), value: Some(value), previous: None, direction: None, raw_direction: None, timestamp_ms: 0,
        });
        assert_eq!([40, 41, 40, 41, 43, 42, 43, 41].map(&mut fader), [false, false, false, false, true, false, false, true]);
    }
}
