//! What happens on the computer apart from the actions: the song that plays, the sound devices in use, the microphone, a call, screenshots, finished downloads, and whether anybody is there.
//! Only what the window needs is watched.

use crate::HardwareEventPayload;
use action_executor_windows as executor;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

const PAUSE: Duration = Duration::from_secs(1);
const FOLDER_PAUSE: Duration = Duration::from_secs(2);
/// While the modules are dark, so that they wake up at once, and for the clipboard, so that a screenshot is there when the user looks at the dial.
const SHORT_PAUSE: Duration = Duration::from_millis(250);
/// A fader that rests between two steps reports both of them by turns.
const FADER_NOISE: u8 = 1;

/// When the modules should go dark. No minutes means never.
#[derive(Clone, Copy, Default, Deserialize)]
pub struct Blank { minutes: u32, locked: bool }

impl Blank {
    fn wanted(self) -> bool { self.minutes > 0 || self.locked }
    fn is_due(self, idle: Duration, locked: bool) -> bool { (self.locked && locked) || (self.minutes > 0 && idle >= Duration::from_secs(u64::from(self.minutes) * 60)) }
}

#[derive(Clone, Copy, Default, Deserialize)]
pub struct Watched { song: bool, devices: bool, microphone: bool, call: bool, screenshots: bool, downloads: bool, blank: Blank }

impl Watched {
    fn any(self) -> bool { self.song || self.devices || self.microphone || self.call || self.screenshots || self.downloads || self.blank.wanted() }
}

#[derive(Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Computer {
    microphone_muted: bool,
    /// File name of the program.
    call: Option<String>,
    call_name: Option<&'static str>,
    /// Nobody is there, so the modules should be dark.
    dark: bool,
}

/// The last use of the modules. Windows does not count them as input.
struct Touch { at: Instant, dark: bool, faders: HashMap<u8, u8> }

impl Touch {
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

enum Message { Watch(Watched), Touched }

#[derive(Clone, PartialEq, Serialize)]
struct SongState {
    title: String,
    artist: String,
    playing: bool,
    /// Seconds from the start, and of the whole song.
    time: Option<(u32, u32)>,
    /// Changes with the picture, which `get_song_cover` returns. Zero means that there is none.
    cover: u32,
}

#[derive(Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device { name: String, is_default: bool }

#[derive(Clone, PartialEq, Serialize)]
pub struct Devices { output: Vec<Device>, input: Vec<Device> }

fn devices(list: &[executor::SoundDevice]) -> Vec<Device> {
    list.iter().map(|device| Device { name: device.name.clone(), is_default: device.is_default }).collect()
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
        thread::spawn(move || run(&app, &receiver));
        Self { sender, touch: Mutex::new(Touch { at: Instant::now(), dark: false, faders: HashMap::new() }), cover: Mutex::default(), screenshot: Mutex::default(), downloads: Mutex::default() }
    }

    fn touch(&self) -> MutexGuard<'_, Touch> { self.touch.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

    pub fn hardware_event(&self, event: &HardwareEventPayload) {
        let mut touch = self.touch();
        if !touch.is_use(event) { return; }
        touch.at = Instant::now();
        if touch.dark { let _ = self.sender.send(Message::Touched); }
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
    let mut next_look = Instant::now();
    let mut next_folder_look = Instant::now();
    loop {
        let dark = computer.as_ref().is_some_and(|computer| computer.dark);
        let message = if watched.any() { receiver.recv_timeout(if dark || watched.screenshots { SHORT_PAUSE } else { PAUSE }) } else { receiver.recv().map_err(|_| RecvTimeoutError::Disconnected) };
        let message_was_silence = matches!(message, Err(RecvTimeoutError::Timeout));
        match message {
            // A new window does not know anything yet.
            Ok(Message::Watch(new)) => { watched = new; song = None; known = None; computer = None; }
            Ok(Message::Touched) => {}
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
        if message_was_silence && !dark && Instant::now() < next_look { continue; }
        next_look = Instant::now() + PAUSE - SHORT_PAUSE / 2;
        if watched.song {
            if media.refresh() {
                let picture = media.cover().unwrap_or_default();
                covers += 1;
                cover = if picture.is_empty() { 0 } else { covers };
                *app.state::<Surroundings>().cover.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = picture.to_vec();
            }
            let now = media.song().map(|now| SongState { title: now.title.clone(), artist: now.artist.clone(), playing: now.playing, time: now.time, cover });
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
        let call = if watched.call { calls.now() } else { None };
        let now = Computer {
            microphone_muted: watched.microphone && executor::microphone_muted() == Some(true),
            call_name: call.as_ref().map(|call| call.name),
            call: call.map(|call| call.program),
            dark: watched.blank.wanted() && {
                let touched = app.state::<Surroundings>().touch().at.elapsed();
                watched.blank.is_due(executor::idle_time().unwrap_or_default().min(touched), watched.blank.locked && executor::is_locked() == Some(true))
            },
        };
        if computer.as_ref() != Some(&now) {
            app.state::<Surroundings>().touch().dark = now.dark;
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

/// Number of the input that an external monitor shows now. Monitors are counted from 1.
#[tauri::command(async)]
pub fn read_monitor_input(monitor: usize) -> Result<u8, String> { executor::monitor_input(monitor) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_modules_go_dark_when_nobody_is_there() {
        let due = |minutes, locked, idle, is_locked| Blank { minutes, locked }.is_due(Duration::from_secs(idle), is_locked);
        assert!(due(10, false, 600, false) && due(0, true, 0, true));
        assert!(!due(10, false, 599, true) && !due(0, true, 9999, false) && !due(0, false, 9999, true));
    }

    #[test]
    fn a_resting_fader_is_not_a_use() {
        let mut touch = Touch { at: Instant::now(), dark: true, faders: HashMap::new() };
        let mut fader = |value| touch.is_use(&HardwareEventPayload {
            device_id: "f".into(), control_type: "fader".into(), control_index: Some(1), event_type: "faderValueChanged".into(), value: Some(value), previous: None, direction: None, raw_direction: None, timestamp_ms: 0,
        });
        assert_eq!([40, 41, 40, 41, 43, 42, 43, 41].map(&mut fader), [false, false, false, false, true, false, false, true]);
    }
}
