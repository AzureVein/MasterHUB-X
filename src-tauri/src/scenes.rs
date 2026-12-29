//! Scenes behind the keys and on the dial. The pictures themselves come from the `live-scenes` crate.

use live_scenes::{draw, Press, Settings, PRESS_TIME};
use serde::Deserialize;
use std::time::Duration;

/// Before the settings of a scene, where a film has its name.
pub const NAME: &str = "scene/";
/// The panel of the keys in both directions, and the dial.
const SIZES: [(usize, usize); 3] = [(480, 272), (272, 480), (240, 240)];
const KEY: usize = 72;

/// A scene as the user has set it, on a picture of this size.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct SceneLook { scene: String, color: String, color2: String, speed: u8, amount: u8, reacts: bool, pub music: bool, width: usize, height: usize }

impl SceneLook {
    fn settings(&self) -> Option<Settings> {
        let color = |text: &str| u32::from_str_radix(text.strip_prefix('#').filter(|digits| digits.len() == 6)?, 16).ok().map(|color| [(color >> 16) as u8, (color >> 8) as u8, color as u8]);
        if !SIZES.contains(&(self.width, self.height)) { return None; }
        Settings::named(&self.scene, color(&self.color)?, color(&self.color2)?, self.speed, self.amount)
    }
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
}

impl Live {
    pub fn new(look: SceneLook) -> Option<Self> { Some(Self { settings: look.settings()?, look, picture: Vec::new(), drawn: None, presses: Vec::new() }) }

    pub fn draw(&mut self, time: Duration, step: Duration, pulse: f32) {
        let index = time.as_nanos() / step.as_nanos();
        if self.drawn == Some(index) { return; }
        self.drawn = Some(index);
        self.presses.retain(|(_, _, at)| time.saturating_sub(*at).as_secs_f32() < PRESS_TIME);
        let presses: Vec<Press> = self.presses.iter().map(|(x, y, at)| Press { x: *x, y: *y, age: time.saturating_sub(*at).as_secs_f32() }).collect();
        self.picture = draw(&self.settings, time.as_secs_f32(), if self.look.music { pulse } else { 0.0 }, &presses, self.look.width, self.look.height);
    }

    pub fn press(&mut self, spot: &Spot, time: Duration) {
        let middle = spot.side() as f32 / 2.0;
        if self.look.reacts { self.presses.push((spot.x as f32 + middle, spot.y as f32 + middle, time)); }
    }

    /// RGBA, once there is something to show.
    pub fn picture(&self) -> Option<Vec<u8>> { self.drawn.map(|_| self.picture.chunks_exact(3).flat_map(|pixel| [pixel[0], pixel[1], pixel[2], 255]).collect()) }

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
