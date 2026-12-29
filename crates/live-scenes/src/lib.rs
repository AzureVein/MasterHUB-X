//! Moving backgrounds of the screens. Each picture comes only from the time, the settings and the last presses, so the
//! modules and the preview always show the same. Every scene is drawn from its settings and the time, without files.

mod canvas;
mod facts;
mod scenes;

use canvas::{mix, Canvas, Color};

/// A press is seen for this many seconds.
pub const PRESS_TIME: f32 = 1.3;

/// Names in the profile, in the order of the list in the application.
pub const NAMES: [&str; 15] = ["drive", "warp", "plasma", "digits", "waves", "sparks", "circuit", "deep", "aurora", "snow", "lava", "pond", "spectrum", "time", "graph"];

#[derive(Clone, Debug, PartialEq)]
pub struct Settings {
    pub scene: usize,
    pub color: [u8; 3],
    pub color2: [u8; 3],
    /// Percent. 50 is the usual speed.
    pub speed: u8,
    /// Percent of what can go on at once.
    pub amount: u8,
}

impl Settings {
    pub fn named(name: &str, color: [u8; 3], color2: [u8; 3], speed: u8, amount: u8) -> Option<Self> {
        Some(Self { scene: NAMES.iter().position(|known| *known == name)?, color, color2, speed: speed.min(100), amount: amount.min(100) })
    }
}

/// A press at a place of the picture.
#[derive(Clone, Copy, Debug)]
pub struct Press { pub x: f32, pub y: f32, /** Seconds. */ pub age: f32 }

/// What goes on around the scene now.
#[derive(Clone, Copy, Debug, Default)]
pub struct World<'a> {
    /// How strongly the music beats, from 0 to 1.
    pub pulse: f32,
    /// The strength of the tones from the lowest to the highest, from 0 to 1, and their highest values of a moment ago.
    pub bands: &'a [f32],
    pub peaks: &'a [f32],
    /// Hours, minutes and seconds.
    pub clock: [u8; 3],
    /// Percent of the processor and of the graphics card for each of the last seconds. The newest is the last one.
    pub history: [&'a [f32]; 2],
    /// The part of the current second that is over.
    pub moment: f32,
}

/// What the scene knows apart from its settings.
pub(crate) struct Look<'a> { time: f32, first: Color, second: Color, amount: f32, pulse: f32, world: &'a World<'a>, presses: &'a [Press], /** One hundredth of the shorter side. */ unit: f32 }

/// The scene after so many seconds as RGB.
pub fn draw(settings: &Settings, seconds: f32, world: &World, presses: &[Press], width: usize, height: usize) -> Vec<u8> {
    let color = |bytes: [u8; 3]| bytes.map(|part| f32::from(part) / 255.0);
    let mut canvas = Canvas::new(width, height);
    // The start is boring in some of the scenes.
    let time = 20.0 + seconds * f32::from(settings.speed) / 50.0;
    let look = Look { time, first: color(settings.color), second: color(settings.color2), amount: f32::from(settings.amount) / 100.0, pulse: world.pulse.clamp(0.0, 1.0), world, presses, unit: width.min(height) as f32 / 100.0 };
    scenes::SCENES[settings.scene.min(NAMES.len() - 1)](&mut canvas, &look);
    // These answer in their own way.
    if !["pond", "spectrum"].contains(&NAMES[settings.scene]) {
        for press in presses.iter().filter(|press| press.age < PRESS_TIME) {
            let part = press.age / PRESS_TIME;
            canvas.ring(press.x, press.y, look.unit * (8.0 + part * 150.0), look.unit * (3.0 + 9.0 * (1.0 - part)), mix(look.first, [1.0; 3], 0.45), (1.0 - part) * 0.9);
        }
    }
    canvas.bytes()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings(name: &str) -> Settings { Settings::named(name, [139, 102, 246], [63, 200, 255], 50, 60).unwrap() }
    fn light(picture: &[u8]) -> f64 { picture.iter().map(|part| f64::from(*part)).sum::<f64>() / picture.len() as f64 }
    fn change(one: &[u8], other: &[u8]) -> f64 { one.iter().zip(other).map(|(one, other)| f64::from(one.abs_diff(*other))).sum::<f64>() / one.len() as f64 }

    /// Music, a clock and a busy computer that change with the time.
    fn shown(settings: &Settings, seconds: f32, pulse: f32, presses: &[Press], width: usize, height: usize) -> Vec<u8> {
        let list = |shift: f32| (0..90).map(|index| 50.0 + 40.0 * ((index as f32 + seconds) * 0.3 + shift).sin()).collect::<Vec<_>>();
        let bands: Vec<f32> = list(0.0)[..24].iter().map(|value| (value / 100.0 + pulse * 0.2).min(1.0)).collect();
        draw(settings, seconds, &World { pulse, bands: &bands, peaks: &bands, clock: [9, 41, seconds as u8], history: [&list(0.0), &list(2.0)], moment: 0.3 }, presses, width, height)
    }

    #[test]
    fn every_scene_moves_and_answers() {
        for name in NAMES {
            let settings = settings(name);
            for (width, height) in [(480, 272), (272, 480), (240, 240)] {
                let now = shown(&settings, 3.0, 0.0, &[], width, height);
                assert_eq!(now.len(), width * height * 3);
                assert!((4.0..150.0).contains(&light(&now)), "{name}: {}", light(&now));
                assert_eq!(now, shown(&settings, 3.0, 0.0, &[], width, height), "{name}");
                assert!(change(&now, &shown(&settings, 4.0, 0.0, &[], width, height)) > 0.2, "{name} stands still");
                assert!(change(&now, &shown(&settings, 3.0, 0.0, &[Press { x: 100.0, y: 100.0, age: 0.3 }], width, height)) > 0.3, "{name} does not answer");
                assert!(change(&now, &shown(&settings, 3.0, 1.0, &[], width, height)) > 0.2, "{name} does not hear");
            }
        }
        assert!(Settings::named("other", [0; 3], [0; 3], 50, 50).is_none());
    }

    #[test]
    fn colors_and_the_amount_matter() {
        for name in NAMES {
            let usual = settings(name);
            let now = shown(&usual, 3.0, 0.0, &[], 480, 272);
            assert!(change(&now, &shown(&Settings { color: [255, 40, 0], color2: [255, 200, 0], ..usual.clone() }, 3.0, 0.0, &[], 480, 272)) > 1.0, "{name}");
            // A road and a graph always have the same lines.
            assert!(["drive", "graph"].contains(&name) || change(&now, &shown(&Settings { amount: 5, ..usual }, 3.0, 0.0, &[], 480, 272)) > 0.2, "{name}");
        }
    }

    #[test]
    fn scenes_with_facts_wait_for_them() {
        for name in ["spectrum", "time", "graph"] { for (width, height) in [(480, 272), (272, 480), (240, 240)] { assert_eq!(draw(&settings(name), 0.0, &World::default(), &[], width, height).len(), width * height * 3); } }
    }
}
