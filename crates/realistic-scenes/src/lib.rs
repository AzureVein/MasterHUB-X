//! Realistic moving backgrounds of the screens. Rooms and landscapes are finished pictures with their lights kept
//! apart; the graphics card adds everything that moves. One thread of its own talks to the card, so preparing a scene
//! never stops anything else. Scenes that nobody shows are let go.

mod gl;
mod hearth;
mod life;
mod picture;
mod trouble;

use gl::{Gl, Program, Target, Value};
use hearth::Fire;
use life::{Life, Touch};
use std::collections::HashMap;
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

pub use trouble::{forget_work, keep_notes};

/// A scene that was not drawn for so long is let go.
const KEPT: Duration = Duration::from_secs(20);
const PRESS_TIME: f32 = 1.3;
/// The finished pictures have this size.
const MAP: (i32, i32) = (1056, 672);
/// Width of a finished picture for its height.
const WIDE: f32 = 1.5714;

struct Sight { name: &'static str, code: &'static str, maps: &'static [&'static [u8]], /** The middle and the height of what the dial shows. */ dial: [f32; 3] }

macro_rules! sights {
    ($($name:literal, [$($map:literal),*], $dial:expr;)*) => { [$(Sight { name: $name, code: include_str!(concat!("../shaders/", $name, ".glsl")), maps: &[$(include_bytes!(concat!("../maps/", $map, ".jpg"))),*], dial: $dial }),*] };
}
static SIGHTS: [Sight; 18] = sights! {
    "garage", ["garage-0", "garage-1", "garage-2"], [0.17, -0.03, 0.62];
    "metro", ["metro-0", "metro-1", "metro-2", "metro-3", "metro-4"], [0.20, -0.06, 0.72];
    "station", ["station-0", "station-1", "station-2"], [0.17, 0.02, 0.80];
    "clock", [], [0.36, -0.06, 0.80];
    "hearth_show", ["hearth-0", "hearth-1", "hearth-2", "hearth-3"], [-0.161, -0.065, 0.491];
    "hole", [], [0.13, 0.0, 0.86];
    "sakura", ["sakura-0", "sakura-1", "sakura-2"], [-0.02, 0.06, 0.74];
    "koi", [], [0.0, 0.0, 0.62];
    "lamp", [], [0.05, -0.02, 0.66];
    "tokyo", ["tokyo-0", "tokyo-1", "tokyo-2"], [-0.02, 0.04, 0.86];
    "north", ["north-0", "north-1", "north-2"], [0.10, 0.03, 0.86];
    "ice", ["ice-0", "ice-1", "ice-2"], [0.03, -0.02, 0.80];
    "summer", ["summer-0", "summer-1"], [-0.08, 0.0, 0.84];
    "storm", [], [0.0, 0.0, 0.86];
    "reef", [], [0.0, -0.06, 0.80];
    "grove", [], [0.04, 0.0, 0.84];
    "dunes", [], [-0.22, 0.0, 0.84];
    "frost", [], [0.06, 0.05, 0.80];
};
const NOISE: &str = include_str!("../shaders/noise.glsl");
const SIGHT: &str = include_str!("../shaders/sight.glsl");
const GAS: &str = include_str!("../shaders/hearth_gas.glsl");
/// The names of the pictures in the shaders, in the order of the files. The fire takes the fourth place itself.
const MAP_NAMES: [&str; 5] = ["A", "B", "C", "D", "E"];
const HEARTH_NAMES: [&str; 4] = ["A", "B", "C", "E"];

fn sight(name: &str) -> Option<usize> { let name = if name == "hearth" { "hearth_show" } else { name }; SIGHTS.iter().position(|sight| sight.name == name) }
pub fn knows(name: &str) -> bool { name != "hearth_show" && sight(name).is_some() }

/// A press at a place of the picture in pixels.
#[derive(Clone, Copy, Debug)]
pub struct Press { pub x: f32, pub y: f32, /** Seconds. */ pub age: f32 }

/// What to draw.
#[derive(Clone, Debug)]
pub struct Shot {
    pub scene: String,
    pub color: [u8; 3],
    pub color2: [u8; 3],
    /// Percent. 50 is the usual speed.
    pub speed: u8,
    /// Percent of what can go on at once.
    pub amount: u8,
    /// How strongly music beats now, from 0 to 1.
    pub pulse: f32,
    pub seconds: f32,
    pub presses: Vec<Press>,
    /// The same width and height means the dial.
    pub width: usize,
    pub height: usize,
}

pub enum Picture {
    /// RGB from the upper left corner.
    Ready(Vec<u8>),
    /// The scene is still being prepared.
    Later,
    /// This computer cannot draw it.
    Never,
}

struct Job { shot: Shot, reply: Sender<Picture> }

/// Asks the graphics card for a picture. The answer that never comes means the same as `Picture::Never`.
pub fn order(shot: Shot) -> Receiver<Picture> {
    static JOBS: OnceLock<Mutex<Sender<Job>>> = OnceLock::new();
    let jobs = JOBS.get_or_init(|| {
        let (jobs, orders) = channel();
        // Without the thread every order fails, and that says the same as a missing card.
        let _ = std::thread::Builder::new().name("realistic-scenes".into()).spawn(move || work(&orders));
        Mutex::new(jobs)
    });
    let (reply, answer) = channel();
    // When the thread is gone, the way back closes together with the order.
    let _ = jobs.lock().unwrap_or_else(|broken| broken.into_inner()).send(Job { shot, reply });
    answer
}

struct Loaded { program: Program, maps: Vec<u32>, fire: Option<Fire>, lives: HashMap<(usize, usize), Life>, used: Instant }

struct Studio { gl: Gl, scenes: HashMap<usize, Loaded>, broken: Vec<usize>, targets: HashMap<(usize, usize), (Target, Target)> }

fn work(orders: &Receiver<Job>) {
    let mut studio: Option<Studio> = None;
    // A driver that was just changed needs a moment.
    let mut failed: Option<Instant> = None;
    loop {
        let job = match orders.recv_timeout(KEPT / 2) {
            Ok(job) => job,
            Err(RecvTimeoutError::Disconnected) => return,
            Err(RecvTimeoutError::Timeout) => { if let Some(open) = &mut studio { open.tidy(); if open.scenes.is_empty() { studio = None; } } continue; }
        };
        let Some(index) = sight(&job.shot.scene) else { let _ = job.reply.send(Picture::Never); continue };
        if trouble::refuses(trouble::CARD) || trouble::refuses(SIGHTS[index].name) { let _ = job.reply.send(Picture::Never); continue; }
        if studio.is_none() && failed.is_none_or(|at| at.elapsed() > KEPT) { studio = trouble::noted(trouble::CARD, Gl::open).map(|gl| Studio { gl, scenes: HashMap::new(), broken: Vec::new(), targets: HashMap::new() }); failed = studio.is_none().then(Instant::now); }
        let Some(open) = &mut studio else { let _ = job.reply.send(Picture::Never); continue };
        if open.broken.contains(&index) { let _ = job.reply.send(Picture::Never); continue; }
        if !open.scenes.contains_key(&index) {
            // Preparing takes up to a few seconds.
            let _ = job.reply.send(Picture::Later);
            match trouble::noted(SIGHTS[index].name, || open.prepare(index)) {
                Ok(loaded) => { open.scenes.insert(index, loaded); }
                Err(error) => { eprintln!("scene {}: {error}", SIGHTS[index].name); open.broken.push(index); }
            }
            open.tidy();
            continue;
        }
        match open.draw(index, &job.shot) {
            Some(picture) => { let _ = job.reply.send(Picture::Ready(picture)); }
            None => { studio = None; let _ = job.reply.send(Picture::Later); }
        }
    }
}

impl Studio {
    fn prepare(&self, index: usize) -> Result<Loaded, String> {
        let sight = &SIGHTS[index];
        let program = self.gl.program(&format!("#version 330\n{NOISE}{SIGHT}{}", sight.code))?;
        let maps = sight.maps.iter().map(|file| picture::read(file, MAP).map(|pixels| self.gl.picture(MAP.0, MAP.1, &pixels))).collect::<Result<_, _>>()?;
        let fire = (sight.name == "hearth_show").then(|| Fire::new(&self.gl, &format!("#version 330\n{NOISE}{GAS}"))).transpose()?;
        Ok(Loaded { program, maps, fire, lives: HashMap::new(), used: Instant::now() })
    }

    fn tidy(&mut self) {
        let old: Vec<usize> = self.scenes.iter().filter(|(_, scene)| scene.used.elapsed() > KEPT).map(|(index, _)| *index).collect();
        for scene in old.iter().filter_map(|index| self.scenes.remove(index)) {
            self.gl.forget_program(scene.program);
            for map in scene.maps { self.gl.forget_picture(map); }
            if let Some(fire) = scene.fire { fire.forget(&self.gl); }
        }
    }

    fn draw(&mut self, index: usize, shot: &Shot) -> Option<Vec<u8>> {
        let size = (shot.width, shot.height);
        let (wide, high) = (shot.width as f32, shot.height as f32);
        // Drawn twice as large, so thin lines stay smooth.
        if !self.targets.contains_key(&size) { let make = |times: i32| self.gl.target(shot.width as i32 * times, shot.height as i32 * times, false, false); self.targets.insert(size, (make(2)?, make(1)?)); }
        let (large, small) = self.targets[&size];
        let scene = self.scenes.get_mut(&index)?;
        scene.used = Instant::now();
        // The panel is wider than the pictures, so it shows a little less of their height.
        let [x, y, tall] = if shot.width == shot.height { SIGHTS[index].dial } else { [0.0, 0.0, (WIDE * high / wide).min(1.0)] };
        let touches: Vec<Touch> = shot.presses.iter().rev().take(4).rev().filter(|press| press.age < PRESS_TIME)
            .map(|press| Touch { x: x + (press.x / wide - 0.5) * wide / high * tall, y: y + (0.5 - press.y / high) * tall, part: press.age / PRESS_TIME, age: press.age }).collect();
        // The beginning is dull in some of the scenes.
        let time = 20.0 + shot.seconds * f32::from(shot.speed) / 50.0;
        let power = f32::from(shot.amount) / 100.0;
        let lives = scene.lives.entry(size).or_insert_with(|| Life::new(&shot.scene)).values(time, shot.seconds, &touches);
        let mut presses = [[0.0; 4]; 4];
        for (place, touch) in presses.iter_mut().zip(&touches) { *place = [touch.x, touch.y, touch.part, 1.0]; }
        let light = |color: [u8; 3]| color.map(|part| (f32::from(part) / 255.0).powf(2.2));
        let mut values = vec![("T", Value::One(time)), ("R", Value::Two([large.width as f32, large.height as f32])), ("VW", Value::Four([x, y, tall, 0.0])), ("CA", Value::Three(light(shot.color))), ("CB", Value::Three(light(shot.color2))),
            ("PW", Value::One(power)), ("BE", Value::One(shot.pulse.clamp(0.0, 1.0))), ("MO", Value::One(0.0)), ("K[0]", Value::Fours(&presses))];
        let names: &[&str] = if scene.fire.is_some() { &HEARTH_NAMES } else { &MAP_NAMES };
        values.extend(names.iter().zip(&scene.maps).map(|(name, map)| (*name, Value::Picture(*map))));
        values.extend(lives.iter().map(|(name, list)| (*name, Value::Fours(list))));
        if let Some(fire) = &mut scene.fire {
            let strength = (0.7 + 0.4 * power) * (0.85 + 0.6 * shot.pulse.clamp(0.0, 1.0));
            fire.burn(&self.gl, shot.seconds * f32::from(shot.speed) / 50.0, strength, &touches);
            // The colors of the theme only tint the fire.
            let usual = [255.0, 138.0, 30.0];
            let tint = std::array::from_fn(|part| ((f32::from(shot.color[part]) / 255.0 + 0.06) / (usual[part] / 255.0 + 0.06)).min(4.0));
            values.extend([("TI", Value::Three(tint)), ("H", Value::One((0.75 + 0.25 * strength).min(1.35))), ("D", Value::Picture(fire.heat()))]);
        }
        self.gl.draw(&scene.program, &large, &values);
        self.gl.read(&large, &small)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The colors that some scenes have at first. The other ones are fine with any.
    fn colors(scene: &str) -> [[u8; 3]; 2] {
        match scene {
            "storm" => [[111, 140, 255], [223, 233, 255]],
            "reef" => [[47, 224, 208], [27, 107, 255]],
            "grove" => [[90, 255, 176], [155, 107, 255]],
            "dunes" => [[255, 176, 58], [255, 79, 138]],
            "frost" => [[207, 232, 255], [63, 155, 255]],
            _ => [[255, 138, 60], [80, 140, 255]],
        }
    }
    fn shot(scene: &str, seconds: f32, width: usize, height: usize) -> Shot { let [color, color2] = colors(scene); Shot { scene: scene.into(), color, color2, speed: 50, amount: 60, pulse: 0.0, seconds, presses: Vec::new(), width, height } }

    #[test]
    fn names_are_known() {
        assert!(["garage", "metro", "station", "clock", "hearth"].iter().all(|name| knows(name)));
        assert!(!knows("drive") && !knows("hearth_show"));
    }

    #[test]
    fn every_finished_picture_can_be_read() {
        for map in SIGHTS.iter().flat_map(|sight| sight.maps) { assert_eq!(picture::read(map, MAP).unwrap().len(), (MAP.0 * MAP.1 * 3) as usize); }
    }

    /// Needs a graphics card, so it does not run on a build server: `cargo test -p realistic-scenes -- --ignored --nocapture`.
    /// With SCENES_TO set to a folder it leaves the pictures there.
    #[test]
    #[ignore]
    fn the_card_draws_every_scene() {
        let mut studio = Studio { gl: Gl::open().expect("a graphics card"), scenes: HashMap::new(), broken: Vec::new(), targets: HashMap::new() };
        let folder = std::env::var("SCENES_TO").ok();
        for (index, sight) in SIGHTS.iter().enumerate() {
            let begun = Instant::now();
            let loaded = studio.prepare(index).unwrap_or_else(|error| panic!("{}: {error}", sight.name));
            studio.scenes.insert(index, loaded);
            let prepared = begun.elapsed();
            let name = sight.name.trim_end_matches("_show");
            let mut take = |seconds: f32, press: Option<Press>, (width, height): (usize, usize)| studio.draw(index, &Shot { presses: press.into_iter().collect(), ..shot(name, seconds, width, height) }).expect("a picture");
            let usual = take(3.0, None, (480, 272));
            let dial = take(3.0, None, (240, 240));
            take(3.0, None, (272, 480));
            let begun = Instant::now();
            for turn in 0..40 { take(3.0 + turn as f32 * 0.05, None, (480, 272)); }
            let one = begun.elapsed() / 40;
            let before = take(5.0, None, (480, 272));
            let pressed = (1..14).map(|turn| take(5.0 + turn as f32 * 0.05, Some(Press { x: 330.0, y: 150.0, age: turn as f32 * 0.05 }), (480, 272))).last().unwrap();
            let light = |picture: &[u8]| picture.iter().map(|part| f64::from(*part)).sum::<f64>() / picture.len() as f64;
            let change = |one: &[u8], other: &[u8]| one.iter().zip(other).map(|(one, other)| f64::from(one.abs_diff(*other))).sum::<f64>() / one.len() as f64;
            println!("{name}: prepared in {prepared:?}, one picture {one:?}, light {:.0}, moves {:.2}, press {:.2}", light(&usual), change(&usual, &before), change(&before, &pressed));
            assert!((3.0..200.0).contains(&light(&usual)) && light(&dial) > 3.0, "{name}");
            assert!(change(&usual, &before) > 0.2 && change(&before, &pressed) > 0.3, "{name}");
            if let Some(folder) = &folder { for (kind, picture, (width, height)) in [("panel", &usual, (480, 272)), ("press", &pressed, (480, 272)), ("dial", &dial, (240, 240))] { let mut file = format!("P6 {width} {height} 255\n").into_bytes(); file.extend(picture); std::fs::write(format!("{folder}/{name}-{kind}.ppm"), file).unwrap(); } }
        }
    }
}
