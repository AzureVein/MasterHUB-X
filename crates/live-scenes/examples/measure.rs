//! Tells how long one picture of each scene takes. `cargo run --release -p live-scenes --example measure`
//! With a folder it also leaves pictures of the scenes there: `... --example measure -- <folder>`
use live_scenes::{draw, Settings, World, NAMES};
use std::time::Instant;

fn main() {
    let list = |shift: f32| (0..100).map(|index| { let at = index as f32 * 0.13 + shift; 42.0 + 22.0 * at.sin() + 14.0 * (at * 2.7).sin() + 8.0 * (at * 6.1).sin() }).collect::<Vec<f32>>();
    let bands: Vec<f32> = (0..24).map(|index| { let at = index as f32; (0.62 - at * 0.012 + 0.26 * (at * 1.3).sin() + 0.12 * (at * 3.1).cos()).clamp(0.05, 1.0) }).collect();
    let peaks: Vec<f32> = bands.iter().map(|band| (band + 0.16).min(1.0)).collect();
    let (first, second) = (list(0.0), list(2.0));
    let world = World { pulse: 0.3, bands: &bands, peaks: &peaks, clock: [20, 47, 38], history: [&first, &second], moment: 0.5 };
    let folder = std::env::args().nth(1);
    for name in NAMES {
        let settings = Settings::named(name, [139, 102, 246], [63, 200, 255], 50, 60).unwrap();
        let start = Instant::now();
        for frame in 0..40 { std::hint::black_box(draw(&settings, frame as f32 / 20.0, &world, &[], 480, 272)); }
        println!("{name}: {:.1} ms", start.elapsed().as_secs_f64() * 1000.0 / 40.0);
        let Some(folder) = &folder else { continue };
        for (kind, width, height) in [("panel", 480, 272), ("press", 272, 480), ("dial", 240, 240)] {
            let mut file = format!("P6 {width} {height} 255\n").into_bytes();
            file.extend(draw(&settings, 3.0, &world, &[], width, height));
            std::fs::write(format!("{folder}/{name}-{kind}.ppm"), file).unwrap();
        }
    }
}
