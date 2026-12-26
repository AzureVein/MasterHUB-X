//! Animated pictures. Files are kept next to the other data, because the window has too little room for them.
//! The frames are played here: Windows slows down the timers of a minimized window.

use crate::countdown::{Countdown, Sweep, PICTURE};
use crate::outputs::{encode_frame, Outputs};
use crate::turns::Turner;
use std::collections::{BTreeMap, HashMap};
use std::hash::{DefaultHasher, Hasher};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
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
/// Sending a picture to a key takes about 2 ms, so many moving keys share the time. With 15 keys this leaves room for 20 pictures a second.
const TIME_OF_KEY: Duration = Duration::from_millis(3);
/// About 12 pictures a second, for a module of keys that has disconnected on its own. The load may have been the cause.
const CAREFUL_FRAME: Duration = Duration::from_millis(83);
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
    /// What is drawn over every frame, with its transparency.
    cover: Vec<u8>,
    /// Ready pictures, until the cover changes.
    encoded: HashMap<usize, Arc<str>>,
    shown: Option<usize>,
    last: Option<Instant>,
}

#[derive(Default)]
struct Stage {
    films: HashMap<String, Film>,
    screens: BTreeMap<String, Playing>,
    /// On the dial, instead of an animation.
    countdown: Option<Countdown>,
}

impl Stage {
    fn clear(&mut self, screen: &str) {
        self.screens.remove(screen);
        if screen == DIAL { self.countdown = None; }
    }
    fn is_still(&self) -> bool { self.screens.is_empty() && self.countdown.as_ref().is_none_or(Countdown::over) }
}

pub struct Player { stage: Mutex<Stage>, changed: Condvar, started: Instant, careful: AtomicBool }

impl Default for Player {
    fn default() -> Self { Self { stage: Mutex::default(), changed: Condvar::new(), started: Instant::now(), careful: AtomicBool::new(false) } }
}

impl Player {
    fn stage(&self) -> MutexGuard<'_, Stage> { self.stage.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

    /// Slows down the pictures on the keys until the application is started again. False when they are slow already.
    pub fn be_careful(&self) -> bool { !self.careful.swap(true, Ordering::Relaxed) }

    pub fn stop(&self, screen: &str) { self.stage().clear(screen); }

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
        let film = stage.films.get(&playing.film)?;
        Some(covered(&film.frames.get(playing.shown?)?.0, &playing.cover))
    }

    /// False when the frames have to be sent first.
    fn play(&self, screen: &str, film: &str, cover: &[u8]) -> bool {
        let mut stage = self.stage();
        if !stage.films.get(film).is_some_and(Film::ready) { return false; }
        stage.clear(screen);
        stage.screens.insert(screen.into(), Playing { film: film.into(), cover: cover.into(), encoded: HashMap::new(), shown: None, last: None });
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

    /// Pictures that are due now, and the time until the next one.
    fn due(&self, stage: &mut Stage, now: Instant) -> (Vec<(String, Arc<str>)>, Duration) {
        let Stage { films, screens, countdown } = stage;
        let moving_keys = screens.keys().filter(|screen| *screen != DIAL).count() as u32;
        let careful = self.careful.load(Ordering::Relaxed);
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
            let Some(film) = films.get_mut(&playing.film) else { continue };
            film.used = Some(now);
            // One clock for all, so the same animation moves together on several keys.
            let (index, left) = film.at(now.duration_since(self.started));
            next = next.min(left);
            if playing.shown == Some(index) { continue; }
            if let Some(wait) = playing.last.and_then(|last| pause(screen, moving_keys, careful).checked_sub(now.duration_since(last))).filter(|wait| *wait > Duration::from_millis(2)) {
                next = next.min(wait);
                continue;
            }
            let picture = match playing.encoded.get(&index) {
                Some(picture) => picture.clone(),
                None => match encode_frame(screen, &covered(&film.frames[index].0, &playing.cover)) {
                    Ok(line) => { let line: Arc<str> = line.into(); playing.encoded.insert(index, line.clone()); line }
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
                let (pictures, wait) = player.due(&mut stage, now);
                // Sent under the lock, so that nothing comes after the animation has been stopped.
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

/// The shortest time between two pictures on one screen. The dial has a connection of its own, so it does not wait for the keys.
fn pause(screen: &str, moving_keys: u32, careful: bool) -> Duration {
    if screen == DIAL { return SHORTEST_FRAME; }
    if careful { CAREFUL_FRAME } else { SHORTEST_FRAME.max(TIME_OF_KEY * moving_keys) }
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

    #[test]
    fn many_moving_keys_slow_down_together() {
        let player = player(&[40, 40]);
        for key in 1..=15 { assert!(player.play(&format!("button-{key}"), "film", &vec![0; 72 * 72 * 4])); }
        assert_eq!(at(&player, 0).0, 15);
        assert_eq!(at(&player, 40).0, 0);
        assert_eq!(at(&player, 125).0, 15);
    }

    /// Pictures that every screen gets in 10 seconds of a scene behind all keys and the dial.
    fn scene(player: &Player) -> BTreeMap<String, u32> {
        let screens: Vec<String> = (1..=15).map(|key| format!("button-{key}")).chain(["dial".into()]).collect();
        for screen in &screens { assert!(player.play(screen, "film", &[])); }
        let mut stage = player.stage();
        // Only the times matter here, not the pictures.
        for playing in stage.screens.values_mut() { playing.encoded = [(0, "".into()), (1, "".into())].into(); }
        let mut counts = BTreeMap::<String, u32>::new();
        let mut time = Duration::ZERO;
        while time < Duration::from_secs(10) {
            let (pictures, wait) = player.due(&mut stage, player.started + time);
            for (screen, _) in pictures { *counts.entry(screen).or_default() += 1; }
            // As in the thread, with a sleep that ends a little late.
            time += wait.clamp(Duration::from_millis(2), LONGEST_SLEEP) + Duration::from_millis(1);
        }
        assert_eq!(counts.len(), 16);
        counts
    }

    #[test]
    fn all_screens_keep_twenty_pictures_a_second() {
        let counts = scene(&player(&[50, 50]));
        assert!(counts.values().all(|count| *count >= 199), "{counts:?}");
    }

    #[test]
    fn the_keys_slow_down_after_a_disconnection() {
        let player = player(&[50, 50]);
        assert!(player.be_careful() && !player.be_careful());
        let counts = scene(&player);
        assert!(counts.iter().all(|(screen, count)| if screen == DIAL { *count >= 199 } else { (95..=121).contains(count) }), "{counts:?}");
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
