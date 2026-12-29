//! Scenes behind the keys and on the dial. The pictures themselves come from the `live-scenes` crate, and the realistic
//! ones from the graphics card through `realistic-scenes`.

use crate::facts;
use action_executor_windows as executor;
use live_scenes::{draw, Press, Settings, World, PRESS_TIME};
use realistic_scenes::{Picture, Shot};
use serde::Deserialize;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::Duration;

/// Before the settings of a scene, where a film has its name.
pub const NAME: &str = "scene/";
/// The panel of the keys in both directions, and the dial.
const SIZES: [(usize, usize); 3] = [(480, 272), (272, 480), (240, 240)];
const KEY: usize = 72;
/// The clock has 12 hours.
static HALF_DAY: AtomicBool = AtomicBool::new(false);
/// The other screens wait no longer for the graphics card.
const PATIENCE: Duration = Duration::from_millis(30);
/// Drawn instead of a realistic scene on a computer whose graphics card cannot do it.
const INSTEAD: [(&str, &str); 18] = [
    ("garage", "drive"), ("metro", "deep"), ("station", "warp"), ("clock", "circuit"), ("hearth", "sparks"), ("hole", "warp"), ("sakura", "snow"),
    ("koi", "pond"), ("lamp", "lava"), ("tokyo", "digits"), ("north", "aurora"), ("ice", "snow"), ("summer", "sparks"),
    ("storm", "waves"), ("reef", "pond"), ("grove", "aurora"), ("dunes", "lava"), ("frost", "snow"),
];

/// A scene as the user has set it, on a picture of this size.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct SceneLook { scene: String, color: String, color2: String, speed: u8, amount: u8, reacts: bool, pub music: bool, width: usize, height: usize }

impl SceneLook {
    fn settings(&self) -> Option<Settings> {
        let color = |text: &str| u32::from_str_radix(text.strip_prefix('#').filter(|digits| digits.len() == 6)?, 16).ok().map(|color| [(color >> 16) as u8, (color >> 8) as u8, color as u8]);
        if !SIZES.contains(&(self.width, self.height)) { return None; }
        let scene = INSTEAD.iter().find(|(realistic, _)| *realistic == self.scene).map_or(self.scene.as_str(), |(_, simple)| simple);
        Settings::named(scene, color(&self.color)?, color(&self.color2)?, self.speed, self.amount)
    }
    fn is_realistic(&self) -> bool { realistic_scenes::knows(&self.scene) }
    /// Whether it needs the tones of the music.
    pub fn shows_tones(&self) -> bool { self.scene == "spectrum" }

    /// The scene as it is, or with an example of what it shows.
    fn simple(&self, settings: &Settings, seconds: f32, pulse: f32, presses: &[Press], example: bool) -> Vec<u8> {
        let mut world = World { pulse, ..World::default() };
        let (tones, history, moment);
        match self.scene.as_str() {
            "spectrum" => { tones = if example { example_tones() } else { executor::music_tones() }; world.bands = &tones.bands; world.peaks = &tones.peaks; }
            "time" => { let (clock, part) = system_readings_windows::local_clock(); let hour = if HALF_DAY.load(Relaxed) { (clock[0] + 11) % 12 + 1 } else { clock[0] }; world.clock = [hour, clock[1], clock[2]]; world.moment = part; }
            "graph" => { (history, moment) = if example { (facts::example(), 0.0) } else { facts::history() }; world.history = [&history[0], &history[1]]; world.moment = moment; }
            _ => {}
        }
        draw(settings, seconds, &world, presses, self.width, self.height)
    }

    fn order(&self, settings: &Settings, seconds: f32, pulse: f32, presses: &[Press]) -> Receiver<Picture> {
        let presses = presses.iter().map(|press| realistic_scenes::Press { x: press.x, y: press.y, age: press.age }).collect();
        realistic_scenes::order(Shot { scene: self.scene.clone(), color: settings.color, color2: settings.color2, speed: self.speed.min(100), amount: self.amount.min(100), pulse, seconds, presses, width: self.width, height: self.height })
    }

    /// One picture for the preview as RGBA. It fails while the scene is still being prepared.
    pub fn still(&self, time: Duration, example: bool) -> Result<Vec<u8>, &'static str> {
        let settings = self.settings().ok_or("Nieznana scena.")?;
        let seconds = time.as_secs_f32();
        if self.is_realistic() {
            match self.order(&settings, seconds, 0.0, &[]).recv_timeout(Duration::from_secs(2)) { Ok(Picture::Ready(picture)) => return Ok(rgba(&picture)), Ok(Picture::Later) | Err(RecvTimeoutError::Timeout) => return Err("Scena się przygotowuje."), _ => {} }
        }
        Ok(rgba(&self.simple(&settings, seconds, 0.0, &[], example)))
    }
}

#[tauri::command]
pub fn set_half_day(on: bool) { HALF_DAY.store(on, Relaxed); }

fn rgba(picture: &[u8]) -> Vec<u8> { picture.chunks_exact(3).flat_map(|pixel| [pixel[0], pixel[1], pixel[2], 255]).collect() }

fn example_tones() -> executor::Tones {
    let mut tones = executor::Tones::default();
    for (index, (band, peak)) in tones.bands.iter_mut().zip(&mut tones.peaks).enumerate() { let at = index as f32; *band = (0.62 - at * 0.012 + 0.26 * (at * 1.3).sin() + 0.12 * (at * 3.1).cos()).clamp(0.05, 1.0); *peak = (*band + 0.16).min(1.0); }
    tones
}

/// The part of a scene that one screen shows. The place is the one that the user sees, whatever the turn of the module.
#[derive(Clone, Debug, Deserialize)]
pub struct Spot { #[serde(flatten)] pub look: SceneLook, x: usize, y: usize, turn: u16 }

impl Spot {
    pub fn read(text: &str, dial: bool) -> Option<Self> {
        let spot: Self = serde_json::from_str(text).ok()?;
        let side = if dial { spot.look.height } else { KEY };
        (spot.look.settings().is_some() && dial == (spot.look.width == spot.look.height) && spot.x + side <= spot.look.width && spot.y + side <= spot.look.height).then_some(spot)
    }

    fn side(&self) -> usize { if self.look.width == self.look.height { self.look.height } else { KEY } }
}

pub struct Live {
    pub look: SceneLook,
    settings: Settings,
    /// RGB.
    picture: Vec<u8>,
    drawn: Option<u128>,
    presses: Vec<(f32, f32, Duration)>,
    /// The graphics card is drawing.
    coming: Option<Receiver<Picture>>,
    /// The graphics card cannot draw it.
    simple: bool,
}

impl Live {
    pub fn new(look: SceneLook) -> Option<Self> { Some(Self { settings: look.settings()?, simple: !look.is_realistic(), look, picture: Vec::new(), drawn: None, presses: Vec::new(), coming: None }) }

    pub fn draw(&mut self, time: Duration, step: Duration, pulse: f32) {
        let index = time.as_nanos() / step.as_nanos();
        if self.drawn == Some(index) { return; }
        self.drawn = Some(index);
        self.presses.retain(|(_, _, at)| time.saturating_sub(*at).as_secs_f32() < PRESS_TIME);
        let presses: Vec<Press> = self.presses.iter().map(|(x, y, at)| Press { x: *x, y: *y, age: time.saturating_sub(*at).as_secs_f32() }).collect();
        let (seconds, pulse) = (time.as_secs_f32(), if self.look.music { pulse } else { 0.0 });
        if !self.simple {
            let coming = self.coming.take().unwrap_or_else(|| self.look.order(&self.settings, seconds, pulse, &presses));
            // Until the next picture comes, the last one stays.
            match coming.recv_timeout(PATIENCE) {
                Ok(Picture::Ready(picture)) => self.picture = picture,
                Ok(Picture::Later) => {}
                Err(RecvTimeoutError::Timeout) => self.coming = Some(coming),
                Ok(Picture::Never) | Err(RecvTimeoutError::Disconnected) => self.simple = true,
            }
        }
        if self.simple { self.picture = self.look.simple(&self.settings, seconds, pulse, &presses, false); }
    }

    pub fn press(&mut self, spot: &Spot, time: Duration) {
        let middle = spot.side() as f32 / 2.0;
        if self.look.reacts { self.presses.push((spot.x as f32 + middle, spot.y as f32 + middle, time)); }
    }

    /// RGBA, once there is something to show.
    pub fn picture(&self) -> Option<Vec<u8>> { (!self.picture.is_empty()).then(|| rgba(&self.picture)) }

    /// What one screen shows as RGB, turned for its module.
    pub fn part(&self, spot: &Spot) -> Vec<u8> {
        let (side, end) = (spot.side(), spot.side() - 1);
        let mut part = Vec::with_capacity(side * side * 3);
        for row in 0..side { for column in 0..side {
            let (x, y) = match spot.turn { 90 => (end - row, column), 180 => (end - column, end - row), 270 => (row, end - column), _ => (column, row) };
            let at = ((spot.y + y) * self.look.width + spot.x + x) * 3;
            part.extend_from_slice(self.picture.get(at..at + 3).unwrap_or(&[0; 3]));
        } }
        part
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(scene: &str, x: usize, turn: u16) -> String { format!(r##"{{"scene":"{scene}","color":"#ff4fae","color2":"#3fc8ff","speed":50,"amount":60,"reacts":true,"music":false,"width":480,"height":272,"x":{x},"y":101,"turn":{turn}}}"##) }

    #[test]
    fn only_a_known_scene_at_a_real_place_is_read() {
        assert!(Spot::read(&text("drive", 402, 0), false).is_some());
        for (scene, x, dial) in [("other", 5, false), ("drive", 440, false), ("drive", 5, true)] { assert!(Spot::read(&text(scene, x, 0), dial).is_none(), "{scene} {x}"); }
        assert!(Spot::read("", false).is_none());
    }

    #[test]
    fn every_realistic_scene_has_a_simple_one_instead() {
        for (realistic, simple) in INSTEAD { assert!(realistic_scenes::knows(realistic) && live_scenes::NAMES.contains(&simple), "{realistic}"); }
        assert!(Spot::read(&text("garage", 5, 0), false).is_some_and(|spot| spot.look.is_realistic()));
        // Without a picture from the card the keys are dark, but they have the right size.
        let spot = Spot::read(&text("garage", 5, 0), false).unwrap();
        assert_eq!(Live::new(spot.look.clone()).unwrap().part(&spot).len(), KEY * KEY * 3);
    }

    #[test]
    fn a_turned_module_gets_a_turned_picture() {
        let straight = Spot::read(&text("drive", 203, 0), false).unwrap();
        let mut live = Live::new(straight.look.clone()).unwrap();
        live.draw(Duration::from_secs(1), Duration::from_millis(50), 0.0);
        let picture = live.part(&straight);
        let at = |picture: &[u8], x: usize, y: usize| picture[(y * KEY + x) * 3..][..3].to_vec();
        for (turn, place) in [(90, (0, 71)), (180, (71, 71)), (270, (71, 0))] {
            let turned = live.part(&Spot { turn, ..straight.clone() });
            // The upper left corner that the user sees.
            assert_eq!(at(&turned, place.0, place.1), at(&picture, 0, 0), "{turn}");
        }
    }

    #[test]
    fn a_press_changes_the_picture_and_fades() {
        let spot = Spot::read(&text("warp", 203, 0), false).unwrap();
        let picture = |pressed: bool, seconds: u64| {
            let mut live = Live::new(spot.look.clone()).unwrap();
            if pressed { live.press(&spot, Duration::from_secs(1)); }
            live.draw(Duration::from_millis(seconds), Duration::from_millis(50), 0.0);
            live.picture().unwrap()
        };
        assert!(picture(true, 1400) != picture(false, 1400) && picture(true, 2500) == picture(false, 2500));
    }
}
