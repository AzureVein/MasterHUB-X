//! What is left of the time of a notification on the dial. The UI sends the screen with all of the time and with none of it,
//! and the pictures between them are made here, so that the change is smooth also when the window is minimized.

use std::time::{Duration, Instant};

const SIZE: usize = 240;
pub const PICTURE: usize = SIZE * SIZE * 4;
const CENTER: f32 = SIZE as f32 / 2.0;
/// Radius of the rings, for the soft end of them.
const RADIUS: f32 = 105.0;
/// 25 pictures a second, as many as the dial shows.
const STEP: Duration = Duration::from_millis(40);

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Sweep {
    /// From an angle, clockwise from the top, over so many degrees.
    Arc { from: f32, span: f32 },
    /// From one place to another, in pixels.
    X { from: f32, to: f32 },
    Y { from: f32, to: f32 },
}

impl Sweep {
    pub fn read(shape: &str, from: f32, to: f32) -> Option<Self> {
        if !from.is_finite() || !to.is_finite() || from == to { return None; }
        match shape {
            "arc" if to > 0.0 && to <= 360.0 => Some(Self::Arc { from, span: to }),
            "x" => Some(Self::X { from, to }),
            "y" => Some(Self::Y { from, to }),
            _ => None,
        }
    }

    /// In pixels.
    fn length(self) -> f32 {
        match self {
            Self::Arc { span, .. } => span.to_radians() * RADIUS,
            Self::X { from, to } | Self::Y { from, to } => (to - from).abs(),
        }
    }

    /// The part of the time at which this pixel changes. `x` and `y` are counted from the middle.
    fn place(self, x: f32, y: f32) -> f32 {
        let part = match self {
            Self::Arc { from, span } => {
                let angle = (x.atan2(-y).to_degrees() - from).rem_euclid(360.0);
                // In the gap the rounded ends belong to the nearer one.
                if angle > span + (360.0 - span) / 2.0 { 0.0 } else { angle / span }
            }
            Self::X { from, to } => (x + CENTER - from) / (to - from),
            Self::Y { from, to } => (y + CENTER - from) / (to - from),
        };
        part.clamp(0.0, 1.0)
    }
}

pub struct Countdown {
    /// RGBA, the full picture and then the empty one.
    pictures: Vec<u8>,
    places: Vec<f32>,
    length: f32,
    ends: Instant,
    stays: Duration,
    /// The part that is on the screen.
    shown: Option<f32>,
    next: Instant,
}

impl Countdown {
    /// `turn` is the turn of the module in degrees. The pictures are turned already.
    pub fn new(pictures: &[u8], sweep: Sweep, turn: f32, left: Duration, stays: Duration, now: Instant) -> Option<Self> {
        if pictures.len() != PICTURE * 2 || stays.is_zero() { return None; }
        let (sin, cos) = turn.to_radians().sin_cos();
        let places = (0..SIZE * SIZE).map(|index| {
            let (x, y) = ((index % SIZE) as f32 + 0.5 - CENTER, (index / SIZE) as f32 + 0.5 - CENTER);
            sweep.place(x * cos - y * sin, x * sin + y * cos)
        }).collect();
        Some(Self { pictures: pictures.into(), places, length: sweep.length(), ends: now + left.min(stays), stays, shown: None, next: now })
    }

    /// The next picture when its time has come.
    pub fn due(&mut self, now: Instant) -> Option<Vec<u8>> {
        if self.over() || now < self.next { return None; }
        // Counted from the planned time, so that a late picture does not delay all the others.
        self.next = if now < self.next + STEP { self.next + STEP } else { now + STEP };
        let left = self.ends.saturating_duration_since(now).as_secs_f32() / self.stays.as_secs_f32();
        self.shown = Some(left);
        Some(self.picture(left))
    }

    pub fn over(&self) -> bool { self.shown == Some(0.0) }

    /// How long until the next picture.
    pub fn wait(&self, now: Instant) -> Option<Duration> { (!self.over()).then(|| self.next.saturating_duration_since(now)) }

    /// The picture that is on the screen.
    pub fn current(&self) -> Option<Vec<u8>> { self.shown.map(|left| self.picture(left)) }

    fn picture(&self, left: f32) -> Vec<u8> {
        let (full, empty) = self.pictures.split_at(PICTURE);
        // One pixel wide, so that the end moves by less than a pixel.
        let edge = left * (self.length + 1.0);
        let mut picture = empty.to_vec();
        for ((target, full), place) in picture.chunks_exact_mut(4).zip(full.chunks_exact(4)).zip(&self.places) {
            let part = ((edge - place * self.length).clamp(0.0, 1.0) * 256.0) as i32;
            if part == 0 { continue; }
            for (below, above) in target.iter_mut().zip(full) { *below = (i32::from(*below) + ((i32::from(*above) - i32::from(*below)) * part >> 8)) as u8; }
        }
        picture
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RING: Sweep = Sweep::Arc { from: 225.0, span: 270.0 };
    fn countdown(sweep: Sweep, turn: f32, now: Instant) -> Countdown {
        let mut pictures = vec![255; PICTURE * 2];
        pictures[PICTURE..].fill(0);
        Countdown::new(&pictures, sweep, turn, Duration::from_secs(6), Duration::from_secs(6), now).unwrap()
    }
    fn lit(picture: &[u8]) -> f32 { picture.chunks_exact(4).filter(|pixel| pixel[0] > 127).count() as f32 / (SIZE * SIZE) as f32 }
    fn at(picture: &[u8], x: usize, y: usize) -> u8 { picture[(y * SIZE + x) * 4] }

    #[test]
    fn it_goes_from_the_full_picture_to_the_empty_one() {
        let now = Instant::now();
        for sweep in [RING, Sweep::Arc { from: 0.0, span: 360.0 }, Sweep::X { from: 60.0, to: 180.0 }, Sweep::Y { from: 240.0, to: 0.0 }] {
            let mut countdown = countdown(sweep, 0.0, now);
            assert!(countdown.due(now).unwrap().iter().all(|value| *value == 255), "{sweep:?}");
            assert!((lit(&countdown.due(now + Duration::from_secs(3)).unwrap()) - 0.5).abs() < 0.01, "{sweep:?}");
            assert!(!countdown.over());
            assert!(countdown.due(now + Duration::from_secs(7)).unwrap().iter().all(|value| *value == 0), "{sweep:?}");
            assert!(countdown.over() && countdown.due(now + Duration::from_secs(8)).is_none());
        }
    }

    #[test]
    fn every_picture_differs_from_the_one_before() {
        let now = Instant::now();
        let mut countdown = countdown(RING, 0.0, now);
        let mut before = countdown.due(now).unwrap();
        for step in 1..=150 {
            let next = countdown.due(now + Duration::from_millis(40 * step)).unwrap();
            // Never more than one hundredth of the ring at once. The gap goes with the ends, but both pictures are the same there.
            assert!(next != before && (!(2..149).contains(&step) || lit(&before) - lit(&next) < 0.01), "step {step}");
            before = next;
        }
    }

    #[test]
    fn the_ring_starts_at_the_bottom_left_and_follows_the_turn_of_the_module() {
        let now = Instant::now();
        let third = now + Duration::from_secs(4);
        let upright = countdown(RING, 0.0, now).due(third).unwrap();
        assert_eq!([at(&upright, 20, 120), at(&upright, 220, 120), at(&upright, 46, 194)], [255, 0, 255]);
        // The UI draws the picture turned to the left by as much as the module is turned to the right.
        let turned = countdown(RING, 90.0, now).due(third).unwrap();
        assert_eq!([at(&turned, 120, 220), at(&turned, 120, 20)], [255, 0]);
    }

    #[test]
    fn a_wrong_order_is_refused() {
        assert!(Sweep::read("arc", 0.0, 400.0).is_none() && Sweep::read("z", 0.0, 1.0).is_none() && Sweep::read("x", 5.0, 5.0).is_none() && Sweep::read("x", f32::NAN, 5.0).is_none());
        assert!(Countdown::new(&[0; 8], RING, 0.0, Duration::ZERO, Duration::from_secs(1), Instant::now()).is_none());
    }
}
