//! Animated pictures. Files are kept next to the other data, because the window has too little room for them.
//! The frames are played here: Windows slows down the timers of a minimized window.

use crate::countdown::{Countdown, Sweep, PICTURE};
use crate::outputs::{encode_frame, encode_panel, Outputs};
use crate::scenes::{Live, SceneLook, Spot, NAME};
use crate::turns::{key_of, paste, Turner, HEIGHT, PANEL_BYTES, WIDTH};
use action_executor_windows as executor;
use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};
use std::hash::{DefaultHasher, Hasher};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State};

const FILE_LIMIT: usize = 24 * 1024 * 1024;
/// Of all frames that are kept ready.
const MEMORY_LIMIT: usize = 160 * 1024 * 1024;
const FRAME_LIMIT: usize = 300;
/// Name of its screen in the UI.
const DIAL: &str = "dial";
/// The screens do not show more than about 24 pictures a second.
const SHORTEST_FRAME: Duration = Duration::from_millis(40);
/// An animation that starts meanwhile waits no longer than this.
const LONGEST_SLEEP: Duration = Duration::from_millis(30);
/// More moving keys than this share one picture of the whole panel. The module has stopped answering after minutes of 120 to 300 pictures a second.
const MOST_ALONE: usize = 2;
/// Ready pictures of the panel, as text for the transport.
const PANEL_MEMORY: usize = 48 * 1024 * 1024;
/// A backup can still need the file.
const UNUSED_FOR: Duration = Duration::from_secs(60 * 24 * 60 * 60);

/// GIF, WebP and animated PNG.
fn is_animation(bytes: &[u8]) -> bool {
    bytes.starts_with(b"GIF8") || (bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP")) || bytes.starts_with(b"\x89PNG\r\n\x1a\n")
}

fn id_of(bytes: &[u8]) -> String {
    let mut hasher = DefaultHasher::new();
    hasher.write(bytes);
    format!("{:016x}", hasher.finish())
}

fn is_id(id: &str) -> bool { id.len() == 16 && id.bytes().all(|byte| byte.is_ascii_hexdigit()) }

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|path| path.join("animations")).map_err(|error| format!("Nie udało się znaleźć folderu animacji: {error}"))
}

/// The same file always gets the same name.
#[tauri::command(async)]
pub fn save_animation(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err("Obraz dotarł w złym formacie.".into()) };
    if !is_animation(bytes) { return Err("Obraz dotarł w złym formacie.".into()); }
    if bytes.len() > FILE_LIMIT { return Err("Animacja jest za duża. Może mieć najwyżej 24 MB.".into()); }
    let folder = folder(&app)?;
    let id = id_of(bytes);
    std::fs::create_dir_all(&folder).and_then(|()| std::fs::write(folder.join(&id), bytes)).map_err(|error| format!("Nie udało się zapisać animacji: {error}"))?;
    Ok(id)
}

#[tauri::command(async)]
pub fn read_animation(app: AppHandle, id: String) -> Result<Response, String> {
    if !is_id(&id) { return Err("Brak pliku tej animacji.".into()); }
    std::fs::read(folder(&app)?.join(id)).map(Response::new).map_err(|_| "Brak pliku tej animacji.".into())
}

/// Removes files that no profile has needed for two months.
#[tauri::command(async)]
pub fn tidy_animations(app: AppHandle, used: Vec<String>) {
    let Ok(files) = folder(&app).and_then(|folder| std::fs::read_dir(folder).map_err(|error| error.to_string())) else { return };
    for entry in files.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !is_id(&name) { continue; }
        if used.contains(&name) {
            // The time of the last use.
            if let Ok(file) = std::fs::File::options().write(true).open(entry.path()) { let _ = file.set_modified(SystemTime::now()); }
        } else if entry.metadata().and_then(|data| data.modified()).ok().and_then(|time| time.elapsed().ok()).is_some_and(|age| age > UNUSED_FOR) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Frames of one animation in the size of a screen.
#[derive(Default)]
struct Film {
    /// Without gaps, so the film is ready when all have arrived.
    frames: Vec<(Arc<[u8]>, Duration)>,
    count: usize,
    used: Option<Instant>,
}

impl Film {
    fn ready(&self) -> bool { self.count > 0 && self.frames.len() == self.count }
    fn size(&self) -> usize { self.frames.iter().map(|(pixels, _)| pixels.len()).sum() }

    /// The frame for this time from the start, and when the next one comes.
    fn at(&self, time: Duration) -> (usize, Duration) {
        let total: Duration = self.frames.iter().map(|(_, length)| *length).sum();
        let mut left = Duration::from_nanos((time.as_nanos() % total.as_nanos().max(1)) as u64);
        for (index, (_, length)) in self.frames.iter().enumerate() {
            if left < *length { return (index, *length - left); }
            left -= *length;
        }
        (0, SHORTEST_FRAME)
    }
}

struct Playing {
    film: String,
    /// The part of a scene, when it is not a film.
    spot: Option<Spot>,
    /// What is drawn over every frame, with its transparency.
    cover: Vec<u8>,
    /// Ready pictures, until the cover changes.
    encoded: HashMap<usize, Arc<str>>,
    shown: Option<usize>,
    last: Option<Instant>,
}

impl Playing {
    /// Which picture is due at this time, and how long it lasts.
    fn at(&self, films: &HashMap<String, Film>, time: Duration, step: Duration) -> Option<(usize, Duration)> {
        if self.spot.is_none() { return films.get(&self.film).map(|film| film.at(time)); }
        let index = time.as_nanos() / step.as_nanos();
        Some((index as usize, step - Duration::from_nanos((time.as_nanos() % step.as_nanos()) as u64)))
    }

    /// The picture without what lies on it.
    fn frame<'a>(&self, films: &'a HashMap<String, Film>, scenes: &[Live], index: usize) -> Option<Cow<'a, [u8]>> {
        match &self.spot {
            Some(spot) => Some(scenes.iter().find(|live| live.look == spot.look)?.part(spot).into()),
            None => films.get(&self.film)?.frames.get(index).map(|(pixels, _)| Cow::Borrowed(&**pixels)),
        }
    }
}

/// All keys as one picture, while many of them move.
struct Panel {
    canvas: Vec<u8>,
    /// By the frame of each moving key, until anything else changes.
    encoded: HashMap<Vec<usize>, Arc<str>>,
    shown: Option<Vec<usize>>,
    last: Option<Instant>,
    /// Of the still pictures that are on it.
    version: u64,
}

impl Default for Panel {
    fn default() -> Self { Self { canvas: vec![0; PANEL_BYTES], encoded: HashMap::new(), shown: None, last: None, version: 0 } }
}

impl Panel {
    fn touch(&mut self) {
        self.encoded.clear();
        self.shown = None;
    }
}

#[derive(Default)]
struct Stage {
    films: HashMap<String, Film>,
    screens: BTreeMap<String, Playing>,
    /// On the dial, instead of an animation.
    countdown: Option<Countdown>,
    panel: Panel,
    /// The pictures on the keys stand still.
    held: bool,
    /// Scenes behind the keys and on the dial. Each is drawn once for all screens that show it.
    scenes: Vec<Live>,
    /// The scenes have fewer pictures a second.
    sparing: bool,
    /// Nothing moves from this time on, for example during a game.
    rest: Option<Duration>,
    /// Time that has been spent so.
    rested: Duration,
}

/// Pictures of a scene.
const SCENE_FRAME: Duration = Duration::from_millis(50);
const SPARING_FRAME: Duration = Duration::from_millis(100);

impl Stage {
    fn clear(&mut self, screen: &str) {
        self.screens.remove(screen);
        if screen != DIAL { self.panel.touch(); }
        if screen == DIAL { self.countdown = None; }
    }
    /// Whether the keys move as one picture.
    fn together(&self) -> bool { !self.held && self.screens.keys().filter(|screen| *screen != DIAL).count() > MOST_ALONE }
    fn is_still(&self) -> bool { (self.screens.is_empty() || (self.rest.is_some() && self.screens.values().all(|playing| playing.shown.is_some()))) && self.countdown.as_ref().is_none_or(Countdown::over) }

    fn step(&self) -> Duration { if self.sparing { SPARING_FRAME } else { SCENE_FRAME } }

    /// The time of all moving pictures.
    fn time(&self, since_start: Duration) -> Duration { self.rest.unwrap_or_else(|| since_start.saturating_sub(self.rested)) }

    /// Draws the scenes that are due, and lets go of those that nobody shows.
    fn draw_scenes(&mut self, time: Duration) {
        let Self { scenes, screens, .. } = self;
        scenes.retain(|live| screens.values().any(|playing| playing.spot.as_ref().is_some_and(|spot| spot.look == live.look)));
        let (step, pulse) = (self.step(), executor::music_pulse());
        for live in &mut self.scenes { live.draw(time, step, pulse); }
        executor::hear_music(executor::Listener::Screens, self.rest.is_none() && self.scenes.iter().any(|live| live.look.music));
        executor::hear_music(executor::Listener::Tones, self.rest.is_none() && self.scenes.iter().any(|live| live.look.shows_tones()));
    }
}

pub struct Player { stage: Mutex<Stage>, changed: Condvar, started: Instant }

impl Default for Player {
    fn default() -> Self { Self { stage: Mutex::default(), changed: Condvar::new(), started: Instant::now() } }
}

impl Player {
    fn stage(&self) -> MutexGuard<'_, Stage> { self.stage.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

    /// Stops the pictures on the keys until the application is started again. False when nothing moved there.
    pub fn hold_keys(&self) -> bool {
        let mut stage = self.stage();
        if stage.held || !stage.screens.keys().any(|screen| screen != DIAL) { return false; }
        stage.held = true;
        // Each key gets a picture of its own, which is sent again after the module has come back.
        for (_, playing) in stage.screens.iter_mut().filter(|(screen, _)| *screen != DIAL) { playing.shown = None; playing.last = None; }
        true
    }

    pub fn stop(&self, screen: &str) { self.stage().clear(screen); }

    /// Everything stands still while something more important needs the computer.
    pub fn rest(&self, on: bool) {
        let mut stage = self.stage();
        if stage.rest.is_some() == on { return; }
        let now = self.started.elapsed();
        stage.rest = if on { Some(stage.time(now)) } else { stage.rested = now.saturating_sub(stage.rest.unwrap_or_default()); None };
        self.changed.notify_all();
    }

    /// A scene answers a press of its screen.
    pub fn pressed(&self, screen: &str) {
        let mut stage = self.stage();
        let time = stage.time(self.started.elapsed());
        let Stage { scenes, screens, .. } = &mut *stage;
        let Some(spot) = screens.get(screen).and_then(|playing| playing.spot.as_ref()) else { return };
        if let Some(live) = scenes.iter_mut().find(|live| live.look == spot.look) { live.press(spot, time); }
    }

    /// The scene as RGBA, as it is on the modules now.
    fn scene(&self, look: SceneLook, example: bool) -> Result<Vec<u8>, String> {
        let time = { let stage = self.stage(); let time = stage.time(self.started.elapsed()); if let Some(picture) = stage.scenes.iter().find(|live| live.look == look).and_then(Live::picture) { return Ok(picture); } time };
        look.still(time, example).map_err(Into::into)
    }

    fn count_down(&self, countdown: Countdown) {
        let mut stage = self.stage();
        stage.clear(DIAL);
        stage.countdown = Some(countdown);
        self.changed.notify_all();
    }

    /// Stops the animation and gives the picture that is on the screen.
    pub fn take(&self, screen: &str) -> Option<Vec<u8>> {
        let mut stage = self.stage();
        if screen == DIAL { if let Some(countdown) = stage.countdown.take() { return countdown.current(); } }
        let playing = stage.screens.remove(screen)?;
        stage.panel.touch();
        Some(covered(&playing.frame(&stage.films, &stage.scenes, playing.shown?)?, &playing.cover))
    }

    /// False when the frames have to be sent first.
    fn play(&self, screen: &str, film: &str, cover: &[u8]) -> bool {
        let mut stage = self.stage();
        let spot = film.strip_prefix(NAME).and_then(|text| Spot::read(text, screen == DIAL));
        if spot.is_none() && !stage.films.get(film).is_some_and(Film::ready) { return false; }
        stage.clear(screen);
        if let Some(spot) = &spot { if !stage.scenes.iter().any(|live| live.look == spot.look) { stage.scenes.extend(Live::new(spot.look.clone())); } }
        stage.screens.insert(screen.into(), Playing { film: film.into(), spot, cover: cover.into(), encoded: HashMap::new(), shown: None, last: None });
        self.changed.notify_all();
        true
    }

    fn add(&self, film: &str, index: usize, count: usize, length: Duration, pixels: Arc<[u8]>) -> Result<(), String> {
        let mut stage = self.stage();
        if index == 0 {
            make_room(&mut stage, pixels.len() * count);
            stage.films.insert(film.into(), Film { frames: Vec::with_capacity(count), count, used: None });
        }
        let film = stage.films.get_mut(film).filter(|film| film.frames.len() == index && film.count == count).ok_or("Klatki animacji dotarły w złej kolejności.")?;
        film.frames.push((pixels, length.max(SHORTEST_FRAME)));
        Ok(())
    }

    /// The picture of all keys when it is due, and the time until the next one. The keys that do not move come from `turner`.
    fn due_panel(&self, stage: &mut Stage, now: Instant, turner: &Turner) -> (Option<Arc<str>>, Duration) {
        if !stage.together() { return (None, Duration::MAX); }
        let (time, step, resting) = (stage.time(now.duration_since(self.started)), stage.step(), stage.rest.is_some());
        let Stage { films, screens, panel, scenes, .. } = stage;
        // Every picture of a scene is a new one.
        let keeps = screens.iter().all(|(screen, playing)| screen == DIAL || playing.spot.is_none());
        let mut next = Duration::MAX;
        let mut frames = Vec::new();
        let mut moving = Vec::new();
        for playing in screens.values() { if let Some(film) = films.get_mut(&playing.film) { film.used = Some(now); } }
        for (screen, playing) in screens.iter_mut() {
            // One clock for all, so the same animation moves together on several keys.
            let Some((key, (index, left))) = key_of(screen).zip(playing.at(films, time, step)) else { continue };
            let Some(pixels) = playing.frame(films, scenes, index) else { continue };
            next = if resting { next } else { next.min(left) };
            frames.push(index);
            moving.push((key, playing, pixels));
        }
        if let Some(wait) = panel.last.and_then(|last| SHORTEST_FRAME.checked_sub(now.duration_since(last))).filter(|wait| *wait > Duration::from_millis(2)) { return (None, next.min(wait)); }
        // While the page changes, its own pictures are shown.
        let Some((version, stills)) = turner.stills(now) else { return (None, SHORTEST_FRAME) };
        if version != panel.version { panel.touch(); }
        if panel.shown.as_ref() == Some(&frames) { return (None, next); }
        let picture = match panel.encoded.get(&frames) {
            Some(picture) => picture.clone(),
            None => {
                for (key, picture) in stills { paste(&mut panel.canvas, key, &picture); }
                for (key, playing, pixels) in &moving { paste(&mut panel.canvas, *key, &covered(pixels, &playing.cover)); }
                match encode_panel(&panel.canvas, WIDTH as u16, HEIGHT as u16, 85) {
                    Ok(line) => {
                        let line: Arc<str> = line.into();
                        if keeps && panel.encoded.values().map(|known| known.len()).sum::<usize>() + line.len() <= PANEL_MEMORY { panel.encoded.insert(frames.clone(), line.clone()); }
                        line
                    }
                    Err(error) => { eprintln!("[ANIMATION-ERROR] keys: {error}"); panel.shown = Some(frames); return (None, next); }
                }
            }
        };
        for ((_, playing, _), index) in moving.into_iter().zip(&frames) { playing.shown = Some(*index); }
        panel.version = version;
        panel.shown = Some(frames);
        panel.last = Some(now);
        (Some(picture), next)
    }

    /// Pictures of single screens that are due now, and the time until the next one.
    fn due(&self, stage: &mut Stage, now: Instant) -> (Vec<(String, Arc<str>)>, Duration) {
        let together = stage.together();
        let (time, step, resting) = (stage.time(now.duration_since(self.started)), stage.step(), stage.rest.is_some());
        let Stage { films, screens, countdown, held, scenes, .. } = stage;
        let mut next = Duration::MAX;
        let mut pictures = Vec::new();
        if let Some(picture) = countdown.as_mut().and_then(|countdown| countdown.due(now)) {
            match encode_frame(DIAL, &picture) {
                Ok(line) => pictures.push((DIAL.into(), line.into())),
                Err(error) => eprintln!("[ANIMATION-ERROR] {DIAL}: {error}"),
            }
        }
        if let Some(wait) = countdown.as_ref().and_then(|countdown| countdown.wait(now)) { next = wait; }
        for (screen, playing) in screens.iter_mut() {
            if together && screen != DIAL { continue; }
            if let Some(film) = films.get_mut(&playing.film) { film.used = Some(now); }
            let Some((index, left)) = (if *held && screen != DIAL { Some((0, Duration::MAX)) } else { playing.at(films, time, step) }) else { continue };
            next = if resting { next } else { next.min(left) };
            if playing.shown == Some(index) { continue; }
            if let Some(wait) = playing.last.and_then(|last| SHORTEST_FRAME.checked_sub(now.duration_since(last))).filter(|wait| *wait > Duration::from_millis(2)) {
                next = next.min(wait);
                continue;
            }
            let picture = match playing.encoded.get(&index) {
                Some(picture) => picture.clone(),
                None => match playing.frame(films, scenes, index).ok_or_else(|| "no picture".to_string()).and_then(|pixels| encode_frame(screen, &covered(&pixels, &playing.cover))) {
                    Ok(line) => { let line: Arc<str> = line.into(); if playing.spot.is_none() { playing.encoded.insert(index, line.clone()); } line }
                    Err(error) => { eprintln!("[ANIMATION-ERROR] {screen}: {error}"); playing.shown = Some(index); continue; }
                },
            };
            playing.shown = Some(index);
            playing.last = Some(now);
            pictures.push((screen.clone(), picture));
        }
        (pictures, next)
    }

    pub fn start(app: AppHandle) {
        std::thread::spawn(move || {
            let player = app.state::<Player>();
            let mut stage = player.stage();
            loop {
                let now = Instant::now();
                let time = stage.time(now.duration_since(player.started));
                stage.draw_scenes(time);
                let (panel, first) = player.due_panel(&mut stage, now, &app.state::<Turner>());
                let (pictures, wait) = player.due(&mut stage, now);
                let wait = wait.min(first);
                // Sent under the lock, so that nothing comes after the animation has been stopped.
                if let Some(line) = panel { app.state::<Outputs>().send_panel(&line); }
                for (screen, line) in pictures { app.state::<Outputs>().set_line(screen, &line); }
                stage = if stage.is_still() { player.changed.wait(stage).unwrap_or_else(|poisoned| poisoned.into_inner()) }
                else {
                    // Waiting for a change could last up to 16 ms longer than asked, which the eye notices. A sleep is exact.
                    drop(stage);
                    std::thread::sleep(wait.saturating_sub(now.elapsed()).clamp(Duration::from_millis(2), LONGEST_SLEEP));
                    player.stage()
                };
            }
        });
    }
}

/// Forgets the frames that have not been shown for the longest time.
fn make_room(stage: &mut Stage, wanted: usize) {
    while stage.films.values().map(Film::size).sum::<usize>() + wanted > MEMORY_LIMIT {
        let oldest = stage.films.iter().filter(|(id, _)| !stage.screens.values().any(|playing| playing.film == **id)).min_by_key(|(_, film)| film.used).map(|(id, _)| id.clone());
        let Some(id) = oldest else { return };
        stage.films.remove(&id);
    }
}

/// `frame` is RGB, `cover` is RGBA. The result is RGBA for the encoder.
fn covered(frame: &[u8], cover: &[u8]) -> Vec<u8> {
    frame.chunks_exact(3).zip(cover.chunks_exact(4)).flat_map(|(below, above)| {
        let part = u32::from(above[3]);
        let mix = |index: usize| ((u32::from(above[index]) * part + u32::from(below[index]) * (255 - part) + 127) / 255) as u8;
        [mix(0), mix(1), mix(2), 255]
    }).collect()
}

fn header<'a>(request: &'a Request<'_>, name: &str) -> &'a str { request.headers().get(name).and_then(|value| value.to_str().ok()).unwrap_or_default() }

/// The body holds the RGBA pixels of one frame.
#[tauri::command]
pub fn add_frame(request: Request<'_>, player: State<'_, Player>) -> Result<(), String> {
    let number = |name: &str| header(&request, name).parse::<usize>().ok();
    let (InvokeBody::Raw(pixels), Some(index), Some(count), Some(length)) = (request.body(), number("index"), number("count"), number("length")) else { return Err("Obraz dotarł w złym formacie.".into()) };
    if count > FRAME_LIMIT || pixels.len() > 240 * 240 * 4 { return Err("Obraz ma zły rozmiar.".into()); }
    let frame = pixels.chunks_exact(4).flat_map(|pixel| [pixel[0], pixel[1], pixel[2]]).collect();
    player.add(header(&request, "film"), index, count, Duration::from_millis(length as u64), frame)
}

/// The body holds the RGBA pixels that go over every frame. False when the frames are not known yet.
#[tauri::command]
pub fn play_animation(request: Request<'_>, player: State<'_, Player>, turner: State<'_, Turner>) -> Result<bool, String> {
    let InvokeBody::Raw(cover) = request.body() else { return Err("Obraz dotarł w złym formacie.".into()) };
    let screen = header(&request, "screen");
    let plays = player.play(screen, header(&request, "film"), cover);
    if plays { turner.forget(screen); }
    Ok(plays)
}

/// The scene for the preview as RGBA pixels. `example` is for the list of scenes, where nothing is measured.
#[tauri::command(async)]
pub fn scene_picture(player: State<'_, Player>, look: SceneLook, example: Option<bool>) -> Result<Response, String> { player.scene(look, example == Some(true)).map(Response::new) }

/// Fewer pictures of the scenes a second need less of the computer.
#[tauri::command]
pub fn set_sparing_motion(player: State<'_, Player>, on: bool) { player.stage().sparing = on; }

/// The body holds the RGBA pixels of the dial with all of the time and then with none of it.
#[tauri::command]
pub fn play_countdown(request: Request<'_>, player: State<'_, Player>, turner: State<'_, Turner>) -> Result<(), String> {
    let number = |name: &str| header(&request, name).parse::<f32>().ok();
    let time = |name: &str| header(&request, name).parse().ok().map(Duration::from_millis);
    let InvokeBody::Raw(pictures) = request.body() else { return Err("Obraz dotarł w złym formacie.".into()) };
    if header(&request, "screen") != DIAL || pictures.len() != PICTURE * 2 { return Err("Obraz ma zły rozmiar.".into()); }
    let countdown = (|| Countdown::new(pictures, Sweep::read(header(&request, "shape"), number("from")?, number("to")?)?, number("turn")?, time("left")?, time("stays")?, Instant::now()))();
    player.count_down(countdown.ok_or("Obraz dotarł w złym formacie.")?);
    turner.forget(DIAL);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn player(lengths: &[u64]) -> Player {
        let player = Player::default();
        for (index, length) in lengths.iter().enumerate() {
            player.add("film", index, lengths.len(), Duration::from_millis(*length), vec![index as u8 * 90; 72 * 72 * 3].into()).unwrap();
        }
        player
    }
    fn at(player: &Player, milliseconds: u64) -> (usize, Duration) {
        let (pictures, wait) = player.due(&mut player.stage(), player.started + Duration::from_millis(milliseconds));
        (pictures.len(), wait)
    }

    #[test]
    fn frames_follow_the_clock_and_go_in_a_loop() {
        let player = player(&[100, 50]);
        let cover = vec![0; 72 * 72 * 4];
        assert!(player.play("button-1", "film", &cover) && !player.play("button-1", "other", &cover));
        assert_eq!(at(&player, 0), (1, Duration::from_millis(100)));
        assert_eq!(at(&player, 60), (0, Duration::from_millis(40)));
        assert_eq!(at(&player, 100), (1, Duration::from_millis(50)));
        assert_eq!(at(&player, 150), (1, Duration::from_millis(100)));
        assert_eq!(player.stage().screens["button-1"].encoded.len(), 2);
        player.stop("button-1");
        assert_eq!(at(&player, 400).0, 0);
    }

    fn key(number: usize) -> String { format!("button-{number}") }

    /// Pictures of all keys together, and of single screens, in 10 seconds of a scene behind the keys and the dial.
    fn scene(player: &Player, turner: &Turner, keys: usize) -> (u32, BTreeMap<String, u32>) {
        for screen in (1..=keys).map(key).chain([DIAL.into()]) { assert!(player.play(&screen, "film", &[])); }
        let mut stage = player.stage();
        // Only the times matter here, not the pictures.
        for playing in stage.screens.values_mut() { playing.encoded = [(0, "".into()), (1, "".into())].into(); }
        let (mut together, mut counts, mut time) = (0, BTreeMap::<String, u32>::new(), Duration::ZERO);
        while time < Duration::from_secs(10) {
            let now = player.started + time;
            let (panel, first) = player.due_panel(&mut stage, now, turner);
            let (pictures, wait) = player.due(&mut stage, now);
            together += u32::from(panel.is_some());
            for (screen, _) in pictures { *counts.entry(screen).or_default() += 1; }
            // As in the thread, with a sleep that ends a little late.
            time += wait.min(first).clamp(Duration::from_millis(2), LONGEST_SLEEP) + Duration::from_millis(1);
        }
        (together, counts)
    }

    #[test]
    fn many_moving_keys_share_one_picture() {
        let (together, counts) = scene(&player(&[50, 50]), &Turner::default(), 15);
        assert!((199..=201).contains(&together) && counts.len() == 1 && counts[DIAL] >= 199, "{together} {counts:?}");
        let (together, counts) = scene(&player(&[50, 50]), &Turner::default(), 2);
        assert!(together == 0 && counts.len() == 3 && counts.values().all(|count| *count >= 199), "{together} {counts:?}");
    }

    #[test]
    fn the_keys_stand_still_after_the_module_has_stopped_answering() {
        let player = player(&[50, 50]);
        assert!(!player.hold_keys());
        for number in 1..=15 { player.play(&key(number), "film", &[]); }
        assert!(player.hold_keys() && !player.hold_keys());
        let (together, counts) = scene(&player, &Turner::default(), 15);
        assert!(together == 0 && counts.iter().all(|(screen, count)| if screen == DIAL { *count >= 199 } else { *count == 1 }), "{together} {counts:?}");
    }

    #[test]
    fn the_shared_picture_has_the_still_keys_too() {
        let (player, turner, outputs) = (player(&[50, 50]), Turner::default(), Outputs::default());
        for number in 1..=3 { player.play(&key(number), "film", &vec![0; 72 * 72 * 4]); }
        let still = |light: u8| turner.show("button-15", &[light, light, light, 255].repeat(72 * 72), String::new(), false, Instant::now(), &outputs);
        let due = |time: u64| player.due_panel(&mut player.stage(), player.started + Duration::from_millis(time), &turner).0.is_some();
        // The last key, and the first one with the second frame.
        let light = || { let stage = player.stage(); let at = |x: usize, y: usize| stage.panel.canvas[(y * WIDTH + x) * 4]; (at(5, 1), at(402, 199)) };
        still(200);
        assert!(due(0) && !due(45));
        assert_eq!(light(), (0, 200));
        assert!(due(50));
        assert_eq!((light(), player.stage().panel.encoded.len()), ((90, 200), 2));
        // A change of a still key is shown at once and makes the ready pictures useless.
        still(100);
        assert!(due(95));
        assert_eq!((light(), player.stage().panel.encoded.len()), ((90, 100), 1));
    }

    #[test]
    fn a_countdown_moves_the_dial_until_it_ends_or_something_else_is_shown() {
        let player = Player::default();
        let start = || Countdown::new(&vec![200; PICTURE * 2], Sweep::Arc { from: 0.0, span: 360.0 }, 0.0, Duration::from_millis(100), Duration::from_millis(100), player.started).unwrap();
        player.count_down(start());
        assert_eq!([0, 40, 80, 120, 160].map(|time| at(&player, time).0), [1, 1, 1, 1, 0]);
        assert!(player.stage().is_still() && player.take(DIAL).is_some());
        player.count_down(start());
        player.stop("button-1");
        assert!(!player.stage().is_still());
        player.stop(DIAL);
        assert!(player.stage().is_still() && player.take(DIAL).is_none());
    }

    #[test]
    fn a_film_is_ready_when_all_frames_have_come() {
        let player = Player::default();
        let frame = || Arc::from(vec![0; 3]);
        player.add("film", 0, 2, SHORTEST_FRAME, frame()).unwrap();
        assert!(!player.play("dial", "film", &[]));
        assert!(player.add("film", 0, 0, SHORTEST_FRAME, frame()).is_ok() && player.add("film", 5, 2, SHORTEST_FRAME, frame()).is_err());
    }

    #[test]
    fn the_cover_is_mixed_with_the_frame() {
        assert_eq!(covered(&[100, 100, 100, 0, 0, 0], &[200, 0, 100, 255, 255, 255, 255, 51]), [200, 0, 100, 255, 51, 51, 51, 255]);
    }

    #[test]
    fn only_animations_are_kept() {
        assert!(is_animation(b"GIF89a") && is_animation(b"RIFF0000WEBPVP8X") && !is_animation(b"\xFF\xD8") && !is_animation(b"RIFF0000WAVE"));
        assert!(is_id(&id_of(b"GIF89a")) && !is_id("../../../secret0") && !is_id(""));
    }
}
