//! Tells how long one picture of each scene takes. `cargo run --release -p live-scenes --example measure`
use std::time::Instant;

fn main() {
    for name in live_scenes::NAMES {
        let settings = live_scenes::Settings::named(name, [139, 102, 246], [63, 200, 255], 50, 60).unwrap();
        let start = Instant::now();
        for frame in 0..40 { std::hint::black_box(live_scenes::draw(&settings, frame as f32 / 20.0, 0.5, &[], 480, 272)); }
        println!("{name}: {:.1} ms", start.elapsed().as_secs_f64() * 1000.0 / 40.0);
    }
}
