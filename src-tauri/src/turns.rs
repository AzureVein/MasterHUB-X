//! A picture turns like a card into the next one when the page or the track changes. The idea of the cards comes from HubDeck.
//! Only the pictures on the way are made here. The press that changed the page has already done its work.

use crate::outputs::{encode_frame, Outputs};
use std::collections::BTreeMap;
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const TURN: Duration = Duration::from_millis(280);
/// Keys start one after another, from the upper left corner to the lower right one.
const APART: Duration = Duration::from_millis(30);
/// Fifteen keys take about 45 ms to send.
const SHORTEST_STEP: Duration = Duration::from_millis(40);
const TIME_OF_SCREEN: Duration = Duration::from_millis(4);
/// Pictures that come later than this belong to another change.
const TOGETHER: Duration = Duration::from_millis(400);

struct Turn { old: Arc<[u8]>, new: Arc<[u8]>, start: Instant, last: String }

#[derive(Default)]
struct Stage {
    /// Still pictures on the screens, in RGBA.
    pictures: BTreeMap<String, Arc<[u8]>>,
    turns: BTreeMap<String, Turn>,
    /// The beginning of the latest change.
    began: Option<Instant>,
}

#[derive(Default)]
pub struct Turner { stage: Mutex<Stage>, changed: Condvar }

/// How many keys start before this one.
fn place(screen: &str) -> u32 {
    screen.strip_prefix("button-").and_then(|number| number.parse::<u32>().ok()).map_or(0, |number| (number - 1) % 5 + (number - 1) / 5)
}

impl Turner {
    fn stage(&self) -> MutexGuard<'_, Stage> { self.stage.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

    /// Something else is on the screen now.
    pub fn forget(&self, screen: &str) {
        let mut stage = self.stage();
        stage.turns.remove(screen);
        stage.pictures.remove(screen);
    }

    /// Shows a still picture, at once or by turning. `last` is its command for the transport.
    pub fn show(&self, screen: &str, pixels: &[u8], last: String, turning: bool, now: Instant, outputs: &Outputs) {
        let mut stage = self.stage();
        let new: Arc<[u8]> = pixels.into();
        let old = stage.pictures.insert(screen.into(), new.clone()).filter(|old| turning && old.len() == new.len() && *old != new);
        let Some(old) = old else {
            // Sent under the lock, so that no picture on the way comes after it.
            stage.turns.remove(screen);
            outputs.set_line(screen.into(), &last);
            return;
        };
        if !stage.began.is_some_and(|began| now.duration_since(began) < TOGETHER) { stage.began = Some(now); }
        let start = now.max(stage.began.unwrap_or(now) + APART * place(screen));
        stage.turns.insert(screen.into(), Turn { old, new, start, last });
        self.changed.notify_all();
    }

    /// Pictures for this moment, and the time until the next ones.
    fn due(stage: &mut Stage, now: Instant) -> (Vec<(String, String)>, Duration) {
        let mut pictures = Vec::new();
        let mut done = Vec::new();
        for (screen, turn) in &stage.turns {
            let Some(time) = now.checked_duration_since(turn.start) else { continue };
            if time >= TURN { done.push(screen.clone()); continue; }
            match encode_frame(screen, &between(&turn.old, &turn.new, time.as_secs_f32() / TURN.as_secs_f32())) {
                Ok(line) => pictures.push((screen.clone(), line)),
                Err(error) => { eprintln!("[TURN-ERROR] {screen}: {error}"); done.push(screen.clone()); }
            }
        }
        for screen in done { if let Some(turn) = stage.turns.remove(&screen) { pictures.push((screen, turn.last)); } }
        let step = SHORTEST_STEP.max(TIME_OF_SCREEN * pictures.len() as u32);
        (pictures, step)
    }

    pub fn start(app: AppHandle) {
        std::thread::spawn(move || {
            let turner = app.state::<Turner>();
            let mut stage = turner.stage();
            loop {
                if stage.turns.is_empty() { stage = turner.changed.wait(stage).unwrap_or_else(|poisoned| poisoned.into_inner()); continue; }
                let began = Instant::now();
                let (pictures, step) = Turner::due(&mut stage, began);
                for (screen, line) in pictures { app.state::<Outputs>().set_line(screen, &line); }
                drop(stage);
                std::thread::sleep(step.saturating_sub(began.elapsed()));
                stage = turner.stage();
            }
        });
    }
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

    fn picture(value: u8) -> Vec<u8> { vec![value; 72 * 72 * 4] }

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
    fn keys_turn_in_a_wave_and_end_with_the_exact_picture() {
        let turner = Turner::default();
        let outputs = Outputs::default();
        let now = Instant::now();
        for key in [1, 15] {
            let name = format!("button-{key}");
            turner.show(&name, &picture(1), "old".into(), true, now, &outputs);
            assert!(!turner.stage().turns.contains_key(&name));
            turner.show(&name, &picture(2), format!("new-{key}"), true, now, &outputs);
        }
        let mut stage = turner.stage();
        let names = |pictures: Vec<(String, String)>| pictures.into_iter().map(|(screen, _)| screen).collect::<Vec<_>>();
        assert_eq!(names(Turner::due(&mut stage, now).0), ["button-1"]);
        assert_eq!(names(Turner::due(&mut stage, now + APART * 6).0), ["button-1", "button-15"]);
        let (pictures, _) = Turner::due(&mut stage, now + TURN);
        assert_eq!(pictures.last().unwrap(), &("button-1".to_string(), "new-1".to_string()));
        assert_eq!(Turner::due(&mut stage, now + TURN * 2).0, [("button-15".to_string(), "new-15".to_string())]);
        assert!(stage.turns.is_empty());
    }

    #[test]
    fn a_new_picture_on_the_way_ends_the_turn() {
        let turner = Turner::default();
        let outputs = Outputs::default();
        let now = Instant::now();
        for (value, turning) in [(1, false), (2, true), (3, false)] { turner.show("dial", &picture(value), "line".into(), turning, now, &outputs); }
        assert!(turner.stage().turns.is_empty());
        turner.show("dial", &picture(4), "line".into(), true, now, &outputs);
        turner.forget("dial");
        assert!(turner.stage().turns.is_empty() && turner.stage().pictures.is_empty());
        // The same picture has nothing to turn into.
        for _ in 0..2 { turner.show("dial", &picture(4), "line".into(), true, now, &outputs); }
        assert!(turner.stage().turns.is_empty());
    }

    /// The whole change of 15 keys has to be ready faster than it is shown.
    #[test]
    fn pictures_on_the_way_are_small() {
        let noise: Vec<u8> = (0..72 * 72 * 4u32).map(|index| (index.wrapping_mul(2_654_435_761) >> 24) as u8).collect();
        assert!(encode_frame("button-1", &between(&noise, &noise, 0.4)).unwrap().len() < 40_000);
    }
}
