//! Pictures between two pages of the keys, and between two pictures of one screen. The ideas of the cards and of the wave
//! come from HubDeck. Only the pictures on the way are made here. The press that changed the page has already done its work.

use crate::animations::Player;
use crate::outputs::{encode_frame, encode_panel, encode_still, key_name, key_of, Outputs};
use std::collections::BTreeMap;
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, State};

/// The panel under all keys and the places of the keys on it, as in src/wallpaper.ts.
pub(crate) const WIDTH: usize = 480;
pub(crate) const HEIGHT: usize = 272;
const COLUMNS: [usize; 5] = [5, 104, 203, 303, 402];
const ROWS: [usize; 3] = [1, 101, 199];
const KEY: usize = 72;
const KEY_BYTES: usize = KEY * KEY * 4;
pub(crate) const PANEL_BYTES: usize = WIDTH * HEIGHT * 4;

/// One screen turns on its own.
const TURN: Duration = Duration::from_millis(280);
/// The keys show about 24 pictures a second.
const STEP: Duration = Duration::from_millis(42);
/// Seconds that one card needs, and how far the change goes in a second to the next cards.
const CARD: f32 = 0.3;
const CARD_PIXELS: f32 = 1700.0;

#[derive(Clone, Copy, Debug, PartialEq)]
enum Motion { Cards, Slide, Wave, Zoom, Fade }

impl Motion {
    fn named(name: &str) -> Option<Self> {
        Some(match name { "cards" => Self::Cards, "slide" => Self::Slide, "wave" => Self::Wave, "zoom" => Self::Zoom, "fade" => Self::Fade, _ => return None })
    }

    /// Seconds.
    fn length(self) -> f32 { match self { Self::Cards => 0.6, Self::Slide => 0.42, Self::Wave => 0.6, Self::Zoom => 0.4, Self::Fade => 0.35 } }
}

struct Turn { old: Arc<[u8]>, new: Arc<[u8]>, start: Instant, last: String }

struct PageTurn {
    old: Vec<u8>,
    new: Vec<u8>,
    /// Pictures of the keys to send at the end.
    lines: BTreeMap<String, String>,
    start: Instant,
    motion: Motion,
    /// The key from which the change goes out, from 0.
    from: usize,
    /// Clockwise turn of the module in degrees.
    turned: u16,
    forward: bool,
}

impl PageTurn {
    fn at(&self, now: Instant) -> Option<Vec<u8>> {
        let time = now.saturating_duration_since(self.start).as_secs_f32();
        (time < self.motion.length()).then(|| draw(self, time))
    }
}

#[derive(Default)]
struct Stage {
    /// Still pictures on the screens, in RGBA.
    pictures: BTreeMap<String, Arc<[u8]>>,
    turns: BTreeMap<String, Turn>,
    /// By the module of keys, as each has its own page.
    pages: BTreeMap<u8, PageTurn>,
    /// Grows with every change of the pictures on a module of keys.
    versions: BTreeMap<u8, u64>,
}

impl Stage {
    fn touch(&mut self, screen: &str) { if let Some((module, _)) = key_of(screen) { *self.versions.entry(module).or_default() += 1; } }
}

#[derive(Default)]
pub struct Turner { stage: Mutex<Stage>, changed: Condvar }

/// The key of a screen on this module, from 0.
pub(crate) fn key_on(module: u8, screen: &str) -> Option<usize> { key_of(screen).filter(|(own, _)| *own == module).map(|(_, key)| key) }

fn corner(key: usize) -> (usize, usize) { (COLUMNS[key % 5], ROWS[key / 5]) }

pub(crate) fn paste(panel: &mut [u8], key: usize, picture: &[u8]) {
    let (x, y) = corner(key);
    for (row, line) in picture.chunks_exact(KEY * 4).take(KEY).enumerate() {
        let to = ((y + row) * WIDTH + x) * 4;
        panel[to..to + KEY * 4].copy_from_slice(line);
    }
}

impl Turner {
    fn stage(&self) -> MutexGuard<'_, Stage> { self.stage.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

    /// Something else is on the screen now.
    pub fn forget(&self, screen: &str) {
        let mut stage = self.stage();
        stage.touch(screen);
        stage.turns.remove(screen);
        stage.pictures.remove(screen);
        for page in stage.pages.values_mut() { page.lines.remove(screen); }
    }

    /// The still pictures of the keys of a module as they are now, with a number that grows when they change. `None` while the page changes.
    pub(crate) fn stills(&self, module: u8, now: Instant) -> Option<(u64, Vec<(usize, Arc<[u8]>)>)> {
        let mut stage = self.stage();
        if stage.pages.contains_key(&module) { return None; }
        if stage.turns.keys().any(|screen| key_on(module, screen).is_some()) { *stage.versions.entry(module).or_default() += 1; }
        let pictures = stage.pictures.iter().filter_map(|(screen, picture)| {
            let key = key_on(module, screen)?;
            let turned = stage.turns.get(screen).map(|turn| between(&turn.old, &turn.new, now.saturating_duration_since(turn.start).as_secs_f32() / TURN.as_secs_f32()).into());
            Some((key, turned.unwrap_or_else(|| picture.clone())))
        }).collect();
        Some((stage.versions.get(&module).copied().unwrap_or_default(), pictures))
    }

    /// Shows a still picture, at once or by turning. `last` is its command for the transport.
    pub fn show(&self, screen: &str, pixels: &[u8], last: String, turning: bool, now: Instant, outputs: &Outputs) {
        let mut stage = self.stage();
        stage.touch(screen);
        let new: Arc<[u8]> = pixels.into();
        let old = stage.pictures.insert(screen.into(), new.clone()).filter(|old| turning && old.len() == new.len() && *old != new);
        if let Some((page, key)) = key_of(screen).and_then(|(module, key)| Some((stage.pages.get_mut(&module)?, key))) {
            // The page is still changing, so the picture joins it.
            paste(&mut page.new, key, pixels);
            page.lines.insert(screen.into(), last);
            return;
        }
        let Some(old) = old else {
            // Sent under the lock, so that no picture on the way comes after it.
            stage.turns.remove(screen);
            outputs.set_line(screen.into(), &last);
            return;
        };
        stage.turns.insert(screen.into(), Turn { old, new, start: now, last });
        self.changed.notify_all();
    }

    /// Changes all keys of a module together. `lines` are the commands with their pictures.
    fn show_page(&self, module: u8, pictures: &[u8], lines: Vec<String>, change: impl FnOnce(Vec<u8>, Vec<u8>) -> PageTurn, now: Instant) {
        let mut stage = self.stage();
        *stage.versions.entry(module).or_default() += 1;
        // A change that has not ended goes on from what is on the screens.
        let old = stage.pages.remove(&module).map(|page| page.at(now).unwrap_or(page.new)).unwrap_or_else(|| {
            let mut panel = vec![0; PANEL_BYTES];
            for (screen, picture) in &stage.pictures { if let Some(key) = key_on(module, screen) { paste(&mut panel, key, picture); } }
            panel
        });
        let mut new = vec![0; PANEL_BYTES];
        for (key, picture) in pictures.chunks_exact(KEY_BYTES).enumerate() {
            let screen = key_name(module, key);
            paste(&mut new, key, picture);
            stage.turns.remove(&screen);
            stage.pictures.insert(screen, picture.into());
        }
        let mut page = change(old, new);
        page.lines = lines.into_iter().enumerate().map(|(key, line)| (key_name(module, key), line)).collect();
        stage.pages.insert(module, page);
        self.changed.notify_all();
    }

    /// Pictures of single screens for this moment.
    fn due(stage: &mut Stage, now: Instant) -> Vec<(String, String)> {
        let mut pictures = Vec::new();
        let mut done = Vec::new();
        for (screen, turn) in &stage.turns {
            let time = now.saturating_duration_since(turn.start);
            if time >= TURN { done.push(screen.clone()); continue; }
            match encode_frame(screen, &between(&turn.old, &turn.new, time.as_secs_f32() / TURN.as_secs_f32())) {
                Ok(line) => pictures.push((screen.clone(), line)),
                Err(error) => { eprintln!("[TURN-ERROR] {screen}: {error}"); done.push(screen.clone()); }
            }
        }
        for screen in done { if let Some(turn) = stage.turns.remove(&screen) { pictures.push((screen, turn.last)); } }
        pictures
    }

    /// One picture of each changing page. The last one is followed by the pictures of the keys, which stay.
    fn due_pages(stage: &mut Stage, now: Instant, outputs: &Outputs) {
        let mut done = Vec::new();
        for (module, page) in &stage.pages {
            let (panel, quality) = match page.at(now) { Some(panel) => (panel, 82), None => { done.push(*module); (page.new.clone(), 92) } };
            match encode_panel(*module, &panel, WIDTH as u16, HEIGHT as u16, quality) {
                Ok(line) => outputs.send_once(&line),
                Err(error) => eprintln!("[TURN-ERROR] page: {error}"),
            }
        }
        for module in done { for (screen, line) in stage.pages.remove(&module).map(|page| page.lines).unwrap_or_default() { outputs.set_line(screen, &line); } }
    }

    pub fn start(app: AppHandle) {
        crate::guard::vital(&app.clone(), "turns", move || {
            let turner = app.state::<Turner>();
            let mut stage = turner.stage();
            loop {
                if stage.turns.is_empty() && stage.pages.is_empty() { stage = turner.changed.wait(stage).unwrap_or_else(|poisoned| poisoned.into_inner()); continue; }
                let began = Instant::now();
                let outputs = app.state::<Outputs>();
                Turner::due_pages(&mut stage, began, &outputs);
                for (screen, line) in Turner::due(&mut stage, began) { outputs.set_line(screen, &line); }
                drop(stage);
                std::thread::sleep(STEP.saturating_sub(began.elapsed()));
                stage = turner.stage();
            }
        });
    }
}

/// The body holds the RGBA pixels of the 15 keys of a module, one after another.
#[tauri::command]
pub fn turn_page(request: Request<'_>, player: State<'_, Player>, turner: State<'_, Turner>) -> Result<(), String> {
    let header = |name: &str| request.headers().get(name).and_then(|value| value.to_str().ok()).unwrap_or_default();
    let (InvokeBody::Raw(pixels), Some(motion)) = (request.body(), Motion::named(header("motion"))) else { return Err("Obraz dotarł w złym formacie.".into()) };
    if pixels.len() != KEY_BYTES * 15 { return Err("Obraz ma zły rozmiar.".into()); }
    let from = header("from").parse().ok().filter(|key| *key < 15).unwrap_or(7);
    let module = header("module").parse().ok().filter(|module| *module < 8).unwrap_or(0);
    let turned = header("turned").parse().unwrap_or(0);
    let (forward, fresh) = (header("back") != "1", header("fresh") == "1");
    let lines = pixels.chunks_exact(KEY_BYTES).enumerate().map(|(key, picture)| encode_still(&key_name(module, key), picture)).collect::<Result<Vec<_>, _>>()?;
    for key in 0..15 {
        let screen = key_name(module, key);
        if let Some(picture) = player.take(&screen) { turner.stage().pictures.insert(screen, picture.into()); }
    }
    let now = Instant::now();
    // A trial of the motion goes out from dark keys, because the page stays the same.
    turner.show_page(module, pixels, lines, |old, new| PageTurn { old: if fresh { vec![0; PANEL_BYTES] } else { old }, new, lines: BTreeMap::new(), start: now, motion, from, turned, forward }, now);
    Ok(())
}

fn ease(part: f32) -> f32 { let part = part.clamp(0.0, 1.0); part * part * (3.0 - 2.0 * part) }

fn pixel(panel: &[u8], x: usize, y: usize) -> [u8; 3] { let at = (y * WIDTH + x) * 4; [panel[at], panel[at + 1], panel[at + 2]] }

fn mixed(from: [u8; 3], to: [u8; 3], part: f32) -> [u8; 3] {
    let part = (part.clamp(0.0, 1.0) * 256.0) as i32;
    [0, 1, 2].map(|index| (i32::from(from[index]) + (i32::from(to[index]) - i32::from(from[index])) * part / 256) as u8)
}

fn draw(page: &PageTurn, time: f32) -> Vec<u8> {
    let part = time / page.motion.length();
    let across = page.turned % 180 == 0;
    let middle = |key: usize| { let (x, y) = corner(key); ((x + KEY / 2) as f32, (y + KEY / 2) as f32) };
    let origin = middle(page.from);
    let mut out = vec![0; PANEL_BYTES];
    out.chunks_exact_mut(4).for_each(|pixel| pixel[3] = 255);
    match page.motion {
        Motion::Cards | Motion::Zoom => for key in 0..15 {
            let (left, top) = corner(key);
            let (x, y) = middle(key);
            let far = (x - origin.0).hypot(y - origin.1);
            let part = if page.motion == Motion::Cards { ((time - far / CARD_PIXELS) / CARD).clamp(0.0, 1.0) } else { part };
            // The old picture leaves in the first half, the new one comes in the second.
            let source = if part < 0.5 { &page.old } else { &page.new };
            let left_over = (part * std::f32::consts::PI).cos().abs().max(0.02);
            let (wide, tall) = if page.motion == Motion::Zoom { (left_over, left_over) } else if across { (left_over, 1.0) } else { (1.0, left_over) };
            let light = 0.4 + 0.6 * left_over;
            let place = |at: usize, scale: f32| ((at as f32 + 0.5 - KEY as f32 / 2.0) / scale + KEY as f32 / 2.0).floor();
            for row in 0..KEY { for column in 0..KEY {
                let (from_x, from_y) = (place(column, wide), place(row, tall));
                if from_x < 0.0 || from_y < 0.0 || from_x >= KEY as f32 || from_y >= KEY as f32 { continue; }
                let color = mixed([0; 3], pixel(source, left + from_x as usize, top + from_y as usize), light);
                let at = ((top + row) * WIDTH + left + column) * 4;
                out[at..at + 3].copy_from_slice(&color);
            } }
        },
        Motion::Slide | Motion::Wave | Motion::Fade => {
            let length = if across { WIDTH } else { HEIGHT } as i32;
            // What the user sees as the right side is another side of a turned module.
            let sign = if matches!(page.turned, 90 | 180) != page.forward { 1 } else { -1 };
            let moved = (ease(part) * length as f32) as i32 * sign;
            let front = ease(part) * 580.0;
            for y in 0..HEIGHT { for x in 0..WIDTH {
                let color = match page.motion {
                    Motion::Slide => {
                        let at = if across { x } else { y } as i32 + moved;
                        let (source, at) = if (0..length).contains(&at) { (&page.old, at) } else { (&page.new, at - length * sign) };
                        if across { pixel(source, at as usize, y) } else { pixel(source, x, at as usize) }
                    }
                    Motion::Wave => {
                        let far = (x as f32 - origin.0).hypot(y as f32 - origin.1);
                        let color = mixed(pixel(&page.old, x, y), pixel(&page.new, x, y), (front - far) / 24.0 + 0.5);
                        mixed(color, [190, 160, 255], (1.0 - (far - front).abs() / 26.0).max(0.0) * 0.6)
                    }
                    _ => mixed(pixel(&page.old, x, y), pixel(&page.new, x, y), ease(part)),
                };
                let at = (y * WIDTH + x) * 4;
                out[at..at + 3].copy_from_slice(&color);
            } }
        }
    }
    out
}

/// The card on its way: the old picture gets narrower and darker, then the new one gets wider. `part` goes from 0 to 1.
fn between(old: &[u8], new: &[u8], part: f32) -> Vec<u8> {
    let size = (old.len() / 4).isqrt();
    let wide = (part * std::f32::consts::PI).cos().abs().max(0.04);
    let light = 0.45 + 0.55 * wide;
    let from = if part < 0.5 { old } else { new };
    let half = size as f32 / 2.0;
    let mut picture = vec![0; old.len()];
    for x in 0..size {
        let source = (x as f32 + 0.5 - half) / wide + half;
        if source < 0.0 || source >= size as f32 { continue; }
        for y in 0..size {
            let [to, at] = [(y * size + x) * 4, (y * size + source as usize) * 4];
            for index in 0..3 { picture[to + index] = (f32::from(from[at + index]) * light) as u8; }
        }
    }
    picture.chunks_exact_mut(4).for_each(|pixel| pixel[3] = 255);
    picture
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture(value: u8) -> Vec<u8> { vec![value; KEY_BYTES] }

    fn page(motion: Motion, turned: u16, forward: bool) -> PageTurn {
        PageTurn { old: vec![200; PANEL_BYTES], new: vec![100; PANEL_BYTES], lines: BTreeMap::new(), start: Instant::now(), motion, from: 0, turned, forward }
    }

    #[test]
    fn a_card_turns_from_the_old_picture_to_the_new_one() {
        let at = |part| { let picture = between(&picture(200), &picture(100), part); [picture[36 * 72 * 4], picture[(36 * 72 + 36) * 4]] };
        assert_eq!(at(0.0), [200, 200]);
        assert_eq!(at(1.0), [100, 100]);
        // Half way only a thin edge is left in the middle.
        assert_eq!(at(0.5)[0], 0);
        assert!(at(0.3)[0] == 0 && at(0.3)[1] > 100);
    }

    #[test]
    fn every_motion_goes_from_the_old_page_to_the_new_one() {
        for motion in [Motion::Cards, Motion::Slide, Motion::Wave, Motion::Zoom, Motion::Fade] {
            let page = page(motion, 0, true);
            let last = |time| { let (x, y) = corner(14); pixel(&draw(&page, time), x + 36, y + 36)[0] };
            assert!(last(0.0).abs_diff(200) < 3, "{motion:?}: {}", last(0.0));
            assert!(last(motion.length()).abs_diff(100) < 3, "{motion:?}: {}", last(motion.length()));
        }
    }

    #[test]
    fn a_page_slides_the_way_the_user_sees_it() {
        // The place of the new page a moment after the start: at the right side of the user.
        let new_at = |turned, forward| {
            let panel = draw(&page(Motion::Slide, turned, forward), 0.1);
            [(0, 136), (479, 136), (240, 0), (240, 271)].map(|(x, y)| pixel(&panel, x, y)[0] == 100)
        };
        assert_eq!(new_at(0, true), [false, true, false, false]);
        assert_eq!(new_at(0, false), [true, false, false, false]);
        assert_eq!(new_at(180, true), [true, false, false, false]);
        assert_eq!(new_at(90, true), [false, false, true, false]);
        assert_eq!(new_at(270, true), [false, false, false, true]);
    }

    #[test]
    fn a_page_ends_with_the_pictures_of_the_keys() {
        let turner = Turner::default();
        let outputs = Outputs::default();
        let now = Instant::now();
        let lines = || (1..=15).map(|key| format!("line-{key}")).collect::<Vec<_>>();
        let change = |start| move |old, new| PageTurn { old, new, start, ..page(Motion::Fade, 0, true) };
        turner.show("button-3", &picture(50), "old".into(), false, now, &outputs);
        turner.show_page(0, &vec![100; KEY_BYTES * 15], lines(), change(now), now);
        assert_eq!(pixel(&turner.stage().pages[&0].old, 203, 1), [50; 3]);
        // A clock ticks on the way.
        turner.show("button-3", &picture(120), "tick".into(), false, now, &outputs);
        let mut stage = turner.stage();
        assert_eq!(stage.pages[&0].lines["button-3"], "tick");
        Turner::due_pages(&mut stage, now, &outputs);
        assert!(!stage.pages.is_empty());
        Turner::due_pages(&mut stage, now + Duration::from_secs(1), &outputs);
        assert!(stage.pages.is_empty() && stage.pictures.len() == 15);
    }

    #[test]
    fn a_page_changes_only_the_keys_of_its_module() {
        let (turner, outputs, now) = (Turner::default(), Outputs::default(), Instant::now());
        turner.show("button-1", &picture(50), "first".into(), false, now, &outputs);
        let before = turner.stills(0, now).unwrap().0;
        turner.show_page(1, &vec![100; KEY_BYTES * 15], (0..15).map(|key| format!("line-{key}")).collect(), |old, new| PageTurn { old, new, start: now, ..page(Motion::Fade, 0, true) }, now);
        assert!(turner.stills(1, now).is_none());
        let (version, stills) = turner.stills(0, now).unwrap();
        assert_eq!((version, stills.len(), stills[0].1[0]), (before, 1, 50));
        assert!(turner.stage().pages[&1].lines.contains_key("button-16") && turner.stage().pictures.contains_key("button-30"));
    }

    #[test]
    fn a_new_picture_on_the_way_ends_the_turn() {
        let turner = Turner::default();
        let outputs = Outputs::default();
        let now = Instant::now();
        for (value, turning) in [(1, false), (2, true), (3, false)] { turner.show("dial", &picture(value), "line".into(), turning, now, &outputs); }
        assert!(turner.stage().turns.is_empty());
        turner.show("dial", &picture(4), "line".into(), true, now, &outputs);
        assert_eq!(Turner::due(&mut turner.stage(), now + TURN), [("dial".to_string(), "line".to_string())]);
        // The same picture has nothing to turn into.
        for _ in 0..2 { turner.show("dial", &picture(4), "line".into(), true, now, &outputs); }
        assert!(turner.stage().turns.is_empty());
        turner.forget("dial");
        assert!(turner.stage().pictures.is_empty());
    }
}
