//! Light effects. The modules get plain colors, because their own effects ignore the speed setting.

use hardware_core::DeviceKind;
use hardware_protocol::output::{light_brightness, light_color, light_mode, HostReport, LightTarget};
use serde::Deserialize;
use std::{f64::consts::TAU, time::{Duration, Instant}};

const OFF: u8 = 0;
const SOLID: u8 = 1;
const BREATHING: u8 = 2;
const STROBE: u8 = 3;
const CYCLE: u8 = 5;
const RANDOM: u8 = 6;
/// The only effect left to the module, because it moves inside one ring.
const SHIMMER: u8 = 8;
const RAINBOW: u8 = 9;
const GRADIENT: u8 = 10;
/// The color of a fader follows its position.
const POSITION: u8 = 11;
/// The color of a knob follows the volume that it controls.
const LEVEL: u8 = 12;
/// The color follows the music.
const MUSIC: u8 = 13;
/// The module keeps all three LEDs of a fader dark below this position.
const FIRST_LED: f64 = 0.25;
/// Faders report nothing until one of them moves. This is the middle of the visible range.
const UNKNOWN_POSITION: f64 = 0.625;

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct ElementLight {
    /// Number of the control in its module, from 1.
    pub element: u8,
    pub effect: u8,
    pub color: [u8; 3],
    pub color2: [u8; 3],
    pub reverse: bool,
    pub brightness: u8,
    pub speed: u8,
}

impl ElementLight {
    pub fn check(&self, device: DeviceKind) -> Result<(), String> {
        if ![OFF, SOLID, BREATHING, STROBE, CYCLE, RANDOM, SHIMMER, RAINBOW, GRADIENT, POSITION, LEVEL, MUSIC].contains(&self.effect) { return Err(format!("unknown light effect {}", self.effect)); }
        if self.effect == POSITION && device != DeviceKind::Faders5 { return Err(format!("{device:?} has no position")); }
        if self.effect == LEVEL && device != DeviceKind::Knobs3 { return Err(format!("{device:?} has no level")); }
        place(device, self.element).map(|_| ())
    }

    fn mode(&self) -> u8 { if [OFF, SHIMMER].contains(&self.effect) { self.effect } else { SOLID } }
}

/// Index of the element on the wire and its place in the module, from 0 (left) to 1 (right).
fn place(device: DeviceKind, element: u8) -> Result<(u8, f64), String> {
    match (device, element) {
        (DeviceKind::Base4x6, 1) => Ok((0, 0.5)),
        // Top, lower left, lower right.
        (DeviceKind::Knobs3, 1) => Ok((2, 0.5)),
        (DeviceKind::Knobs3, 2) => Ok((0, 0.0)),
        (DeviceKind::Knobs3, 3) => Ok((1, 1.0)),
        (DeviceKind::Faders5, 1..=5) => Ok((element - 1, f64::from(element - 1) / 4.0)),
        _ => Err(format!("no light {element} on {device:?}")),
    }
}

fn element_count(device: DeviceKind) -> usize {
    match device { DeviceKind::Knobs3 => 3, DeviceKind::Faders5 => 5, _ => 1 }
}

/// Another project saw the faders leave the USB bus at 50 reports a second and advises less than 30.
/// The base and the knobs worked with 250.
fn pause(device: DeviceKind) -> Duration { Duration::from_millis(if device == DeviceKind::Faders5 { 50 } else { 33 }) }

fn wave(turns: f64) -> f64 { (1.0 - (TAU * turns).cos()) / 2.0 }

fn hue(turns: f64) -> [u8; 3] {
    [0.0, 2.0 / 3.0, 1.0 / 3.0].map(|shift| (255.0 * (((turns + shift).rem_euclid(1.0) * 6.0 - 3.0).abs() - 1.0).clamp(0.0, 1.0)).round() as u8)
}

/// Same as `colorAt` in src/light.ts, which draws the preview.
/// From one color to the other. A plain mix of two strong colors would be dark in the middle.
fn bright_mix(from: [u8; 3], to: [u8; 3], part: f64) -> [u8; 3] {
    let mix = |from: u8, to: u8| f64::from(from) + (f64::from(to) - f64::from(from)) * part;
    let strongest = |color: [u8; 3]| color.into_iter().max().unwrap_or(0);
    let mixed: [f64; 3] = std::array::from_fn(|index| mix(from[index], to[index]));
    let scale = mix(strongest(from), strongest(to)) / mixed.into_iter().fold(1.0, f64::max);
    mixed.map(|part| (part * scale).round() as u8)
}

/// `position` is the place of the fader cap, the volume of a knob or the pulse of the music, from 0 to 1.
fn color_at(light: &ElementLight, x: f64, seconds: f64, position: Option<f64>) -> [u8; 3] {
    let (slow, fast): (f64, f64) = match light.effect {
        GRADIENT | RAINBOW | CYCLE => (60.0, 3.0),
        BREATHING => (10.0, 1.2),
        STROBE => (2.0, 0.35),
        RANDOM => (6.0, 0.5),
        _ => (1.0, 1.0),
    };
    let turns = seconds / (slow * (fast / slow).powf(f64::from(light.speed) / 100.0));
    let moved = if light.reverse { turns } else { -turns };
    match light.effect {
        OFF => [0; 3],
        BREATHING => light.color.map(|part| (f64::from(part) * wave(turns)).round() as u8),
        STROBE => if turns.rem_euclid(1.0) < 0.5 { light.color } else { [0; 3] },
        CYCLE => hue(turns),
        RANDOM => hue(turns.floor() * 0.618 + x * 1.7),
        RAINBOW => hue(x * 0.8 + moved),
        GRADIENT => {
            let part = wave(x / 2.0 + moved);
            std::array::from_fn(|index| {
                let (from, to) = (f64::from(light.color[index]), f64::from(light.color2[index]));
                (from + (to - from) * part).round() as u8
            })
        }
        POSITION => {
            let position = position.unwrap_or(UNKNOWN_POSITION);
            bright_mix(light.color, light.color2, ((position - FIRST_LED) / (1.0 - FIRST_LED)).max(0.0))
        }
        // Dark when the knob controls no volume or its program is closed.
        LEVEL => position.map_or([0; 3], |level| bright_mix(light.color, light.color2, level)),
        // The light never goes out between the beats.
        MUSIC => { let pulse = position.unwrap_or(0.0); bright_mix(light.color, light.color2, pulse).map(|part| (f64::from(part) * (0.12 + 0.88 * pulse)).round() as u8) }
        _ => light.color,
    }
}

#[derive(Default)]
struct Shown {
    mode: Option<u8>,
    color: Option<[u8; 3]>,
    brightness: Option<u8>,
}

/// What one module shows and the last report sent to it.
#[derive(Default)]
pub struct LightSender {
    shown: [Shown; 5],
    /// Positions of the faders or levels of the knobs in percent.
    positions: [Option<u8>; 5],
    /// The music, in percent.
    pulse: u8,
    /// Elements take turns, so that all of them move equally.
    turn: usize,
    last: Option<Instant>,
}

impl LightSender {
    /// `fader` counts from 1.
    pub fn set_position(&mut self, fader: u8, percent: u8) {
        if let Some(position) = self.positions.get_mut(usize::from(fader).wrapping_sub(1)) { *position = Some(percent); }
    }

    pub fn set_pulse(&mut self, pulse: u8) { self.pulse = pulse.min(100); }

    /// In the order of the controls.
    pub fn set_levels(&mut self, device: DeviceKind, levels: &[Option<u8>]) {
        for (element, level) in (1..).zip(levels) {
            if let Ok((index, _)) = place(device, element) { self.positions[usize::from(index)] = *level; }
        }
    }

    /// At most one report, so that the module is never flooded. `seconds` is the time of the animation.
    pub fn next(&mut self, device: DeviceKind, lights: &[ElementLight], seconds: f64, now: Instant) -> Option<HostReport> {
        if self.wait(device, lights, now) > Duration::ZERO { return None; }
        let report = self.changed(device, lights, seconds)?;
        self.last = Some(now);
        Some(report)
    }

    /// Time until `next` should be asked again.
    pub fn wait(&self, device: DeviceKind, lights: &[ElementLight], now: Instant) -> Duration {
        if lights.is_empty() { return Duration::MAX; }
        self.last.map_or(Duration::ZERO, |last| pause(device).saturating_sub(now.duration_since(last)))
    }

    fn changed(&mut self, device: DeviceKind, lights: &[ElementLight], seconds: f64) -> Option<HostReport> {
        let places: Vec<(u8, f64)> = lights.iter().map(|light| place(device, light.element)).collect::<Result<_, _>>().ok()?;
        for (light, (index, _)) in lights.iter().zip(&places) {
            let shown = &mut self.shown[usize::from(*index)];
            if shown.mode != Some(light.mode()) {
                *shown = Shown { mode: Some(light.mode()), color: None, brightness: shown.brightness };
                return light_mode(device, LightTarget::One(*index), light.mode()).ok();
            }
            if shown.brightness != Some(light.brightness) {
                shown.brightness = Some(light.brightness);
                return light_brightness(device, LightTarget::One(*index), light.brightness).ok();
            }
        }
        let colors: Vec<(u8, [u8; 3])> = lights.iter().zip(&places).filter(|(light, _)| light.mode() == SOLID)
            .map(|(light, (index, x))| {
                let position = if light.effect == MUSIC { Some(self.pulse) } else { self.positions[usize::from(*index)] }.map(|percent| f64::from(percent.min(100)) / 100.0);
                (*index, color_at(light, *x, seconds, position))
            }).collect();
        // One report is enough when the whole module has the same color.
        if colors.len() > 1 && colors.len() == element_count(device) && colors.iter().all(|(_, color)| *color == colors[0].1) {
            let color = colors[0].1;
            if colors.iter().all(|(index, _)| self.shown[usize::from(*index)].color == Some(color)) { return None; }
            for (index, _) in &colors { self.shown[usize::from(*index)].color = Some(color); }
            return light_color(device, LightTarget::All, color).ok();
        }
        for step in 0..colors.len() {
            let at = (self.turn + step) % colors.len();
            let (index, color) = colors[at];
            let shown = &mut self.shown[usize::from(index)];
            if shown.color != Some(color) {
                shown.color = Some(color);
                self.turn = at + 1;
                return light_color(device, LightTarget::One(index), color).ok();
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn light(element: u8, effect: u8) -> ElementLight {
        ElementLight { element, effect, color: [0, 0, 255], color2: [255, 0, 128], reverse: false, brightness: 80, speed: 50 }
    }
    fn faders(effect: u8) -> Vec<ElementLight> { (1..=5).map(|element| light(element, effect)).collect() }
    fn bytes(report: HostReport) -> Vec<u8> {
        match report { HostReport::Output(bytes) => bytes, HostReport::Feature(_) => panic!("lights use Output reports") }
    }
    /// Runs the worker loop every 5 ms of simulated time.
    fn run(sender: &mut LightSender, device: DeviceKind, lights: &[ElementLight], from: u64, to: u64, start: Instant) -> Vec<Vec<u8>> {
        (from..to).step_by(5).filter_map(|ms| sender.next(device, lights, ms as f64 / 1000.0, start + Duration::from_millis(ms))).map(bytes).collect()
    }

    /// The preview in the app has to show the same colors (tests/light.test.mjs reads the same file).
    #[test]
    fn colors_match_the_preview() {
        #[derive(Deserialize)]
        struct Case { light: ElementLight, x: f64, seconds: f64, position: Option<f64>, rgb: [u8; 3] }
        let cases: Vec<Case> = serde_json::from_str(include_str!("../../../tests/light-colors.json")).unwrap();
        assert!(cases.len() > 10);
        for case in cases {
            let color = color_at(&case.light, case.x, case.seconds, case.position);
            assert!(color.iter().zip(case.rgb).all(|(ours, theirs)| ours.abs_diff(theirs) <= 1), "{:?} x={} t={}: {color:?} {:?}", case.light, case.x, case.seconds, case.rgb);
        }
    }

    #[test]
    fn a_still_light_is_sent_once() {
        let (mut sender, start) = (LightSender::default(), Instant::now());
        let sent = run(&mut sender, DeviceKind::Faders5, &faders(SOLID), 0, 3000, start);
        assert_eq!(sent.len(), 11, "mode and brightness of 5 faders, one common color");
        assert_eq!(sent[10][..8], [0x02, 0x2D, 1, 0xFF, 0, 0, 255, 0]);
        assert!(run(&mut sender, DeviceKind::Faders5, &faders(SOLID), 3000, 5000, start).is_empty());
    }

    #[test]
    fn faders_never_get_more_than_twenty_reports_a_second() {
        for effect in [GRADIENT, RAINBOW, STROBE, BREATHING, RANDOM] {
            let mut lights = faders(effect);
            for light in &mut lights { light.speed = 100; }
            let sent = run(&mut LightSender::default(), DeviceKind::Faders5, &lights, 0, 10_000, Instant::now());
            assert!(sent.len() <= 201, "{effect}: {}", sent.len());
        }
    }

    #[test]
    fn all_elements_take_part_in_a_gradient() {
        let mut sender = LightSender::default();
        let start = Instant::now();
        run(&mut sender, DeviceKind::Faders5, &faders(GRADIENT), 0, 1000, start);
        let sent = run(&mut sender, DeviceKind::Faders5, &faders(GRADIENT), 1000, 3000, start);
        for index in 0..5 { assert!(sent.iter().filter(|report| report[1] == 0x2D && report[3] == index).count() >= 6, "{index}"); }
    }

    #[test]
    fn the_color_of_a_fader_follows_its_position() {
        let (mut sender, start) = (LightSender::default(), Instant::now());
        let lights: Vec<_> = (1..=5).map(|element| ElementLight { color: [255, 0, 0], color2: [0, 255, 0], ..light(element, POSITION) }).collect();
        run(&mut sender, DeviceKind::Faders5, &lights, 0, 1000, start);
        sender.set_position(2, 100);
        sender.set_position(5, 25);
        let sent = run(&mut sender, DeviceKind::Faders5, &lights, 1000, 2000, start);
        let colors: Vec<&[u8]> = sent.iter().map(|report| &report[1..7]).collect();
        assert_eq!(colors, [&[0x2D, 1, 1, 0, 255, 0][..], &[0x2D, 1, 4, 255, 0, 0]]);
        assert!(light(1, POSITION).check(DeviceKind::Knobs3).is_err());
        assert!(light(5, POSITION).check(DeviceKind::Faders5).is_ok());
    }

    #[test]
    fn the_color_of_a_knob_follows_its_level() {
        let (mut sender, start) = (LightSender::default(), Instant::now());
        let lights: Vec<_> = (1..=3).map(|element| ElementLight { color: [255, 0, 0], color2: [0, 255, 0], ..light(element, LEVEL) }).collect();
        run(&mut sender, DeviceKind::Knobs3, &lights, 0, 1000, start);
        sender.set_levels(DeviceKind::Knobs3, &[Some(100), Some(0), None]);
        let sent = run(&mut sender, DeviceKind::Knobs3, &lights, 1000, 2000, start);
        let mut colors: Vec<&[u8]> = sent.iter().map(|report| &report[1..7]).collect();
        colors.sort();
        // The third knob stays dark. The top knob has index 2.
        assert_eq!(colors, [&[0x2D, 2, 0, 255, 0, 0][..], &[0x2D, 2, 2, 0, 255, 0]]);
        assert!(light(1, LEVEL).check(DeviceKind::Faders5).is_err());
        assert!(light(3, LEVEL).check(DeviceKind::Knobs3).is_ok());
    }

    #[test]
    fn a_whole_module_beats_with_the_music() {
        let (mut sender, start) = (LightSender::default(), Instant::now());
        run(&mut sender, DeviceKind::Faders5, &faders(MUSIC), 0, 1000, start);
        assert!(run(&mut sender, DeviceKind::Faders5, &faders(MUSIC), 1000, 2000, start).is_empty(), "silence");
        sender.set_pulse(100);
        let sent = run(&mut sender, DeviceKind::Faders5, &faders(MUSIC), 2000, 3000, start);
        assert_eq!((sent.len(), &sent[0][..7]), (1, &[0x02, 0x2D, 1, 0xFF, 255, 0, 128][..]));
    }

    #[test]
    fn elements_have_their_own_settings() {
        let lights = [ElementLight { color: [9, 9, 9], ..light(1, SOLID) }, light(3, OFF)];
        let sent = run(&mut LightSender::default(), DeviceKind::Knobs3, &lights, 0, 1000, Instant::now());
        let starts: Vec<&[u8]> = sent.iter().map(|report| &report[1..5]).collect();
        assert_eq!(starts, [&[0x2C, 2, 2, 1][..], &[0x2E, 2, 2, 80], &[0x2C, 2, 1, 0], &[0x2E, 2, 1, 80], &[0x2D, 2, 2, 9]]);
        assert!(light(2, SOLID).check(DeviceKind::Base4x6).is_err());
        assert!(light(1, 4).check(DeviceKind::Base4x6).is_err());
    }
}
