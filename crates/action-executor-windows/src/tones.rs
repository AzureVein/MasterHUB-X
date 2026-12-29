//! Splits a sound into tones, from the low ones to the high ones.

use std::f32::consts::{PI, TAU};

pub const BANDS: usize = 24;
const LENGTH: usize = 2048;
/// Hertz.
const LOWEST: f32 = 45.0;
const HIGHEST: f32 = 14_000.0;
/// Seconds between two looks at the sound.
const EVERY: f32 = 0.02;

/// How strong each tone is and how strong it was a moment ago, from 0 to 1.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Tones { pub bands: [f32; BANDS], pub peaks: [f32; BANDS] }

pub struct Splitter { rate: f32, recent: Vec<f32>, next: usize, waiting: f32, /** The loudest tone of the last seconds, in decibels. */ loudest: f32, tones: Tones, /** Seconds since each peak. */ held: [f32; BANDS] }

impl Splitter {
    pub fn new(rate: u32) -> Self { Self { rate: rate.max(8000) as f32, recent: vec![0.0; LENGTH], next: 0, waiting: 0.0, loudest: -30.0, tones: Tones::default(), held: [0.0; BANDS] } }

    pub fn hear(&mut self, samples: &[f32]) -> Tones {
        for sample in samples { self.recent[self.next] = *sample; self.next = (self.next + 1) % LENGTH; }
        self.waiting += samples.len() as f32 / self.rate;
        if self.waiting < EVERY { return self.tones; }
        let time = std::mem::take(&mut self.waiting).min(0.2);
        let mut real: Vec<f32> = (0..LENGTH).map(|index| self.recent[(self.next + index) % LENGTH] * (0.5 - 0.5 * (TAU * index as f32 / LENGTH as f32).cos())).collect();
        let mut other = vec![0.0; LENGTH];
        transform(&mut real, &mut other);
        let bin = self.rate / LENGTH as f32;
        let edge = |band: usize| LOWEST * (HIGHEST / LOWEST).powf(band as f32 / BANDS as f32) / bin;
        let levels: [f32; BANDS] = std::array::from_fn(|band| {
            // The lowest bands are narrower than one step of the transform.
            let (from, to) = (edge(band), edge(band + 1));
            let first = (from.round() as usize).max(1);
            let last = (to.round() as usize).clamp(first + 1, LENGTH / 2);
            let strongest = (first..last).map(|index| real[index].powi(2) + other[index].powi(2)).fold(0.0, f32::max);
            // High tones are weaker in every music.
            10.0 * (strongest / (LENGTH as f32 / 4.0).powi(2) + 1e-12).log10() + band as f32 * 0.9
        });
        let now = levels.iter().copied().fold(f32::MIN, f32::max);
        // Quiet music fills the picture too, but noise does not.
        self.loudest = (if now > self.loudest { self.loudest + (now - self.loudest) * (time * 8.0).min(1.0) } else { self.loudest - time * 2.5 }).clamp(-52.0, 0.0);
        for (band, level) in levels.iter().enumerate() {
            let goal = ((level - self.loudest + 42.0) / 42.0).clamp(0.0, 1.0).powf(1.3);
            let value = &mut self.tones.bands[band];
            *value += (goal - *value) * (time * if goal > *value { 32.0 } else { 9.0 }).min(1.0);
            let peak = &mut self.tones.peaks[band];
            self.held[band] += time;
            if *value >= *peak { *peak = *value; self.held[band] = 0.0; } else if self.held[band] > 0.35 { *peak = (*peak - time * 0.7).max(*value); }
        }
        self.tones
    }
}

/// The fast Fourier transform for a length that is a power of two.
fn transform(real: &mut [f32], other: &mut [f32]) {
    let length = real.len();
    let bits = length.trailing_zeros();
    for index in 0..length {
        let mirrored = index.reverse_bits() >> (usize::BITS - bits);
        if mirrored > index { real.swap(index, mirrored); other.swap(index, mirrored); }
    }
    let mut half = 1;
    while half < length {
        for turn in 0..half {
            let (sin, cos) = (-PI * turn as f32 / half as f32).sin_cos();
            for upper in (turn..length).step_by(half * 2) {
                let lower = upper + half;
                let (a, b) = (real[lower] * cos - other[lower] * sin, real[lower] * sin + other[lower] * cos);
                (real[lower], other[lower]) = (real[upper] - a, other[upper] - b);
                real[upper] += a;
                other[upper] += b;
            }
        }
        half *= 2;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn heard(tone: f32, strength: f32) -> Tones {
        let mut splitter = Splitter::new(48_000);
        (0..200).map(|packet| splitter.hear(&(0..480).map(|index| (TAU * tone * (packet * 480 + index) as f32 / 48_000.0).sin() * strength).collect::<Vec<_>>())).last().unwrap()
    }
    fn strongest(tones: &Tones) -> usize { (0..BANDS).max_by(|a, b| tones.bands[*a].total_cmp(&tones.bands[*b])).unwrap() }

    #[test]
    fn a_tone_lights_its_own_band() {
        let places: Vec<usize> = [60.0, 440.0, 3000.0, 12_000.0].map(|tone| strongest(&heard(tone, 0.5))).into();
        assert!(places[0] <= 2 && places.windows(2).all(|pair| pair[0] < pair[1]) && places[3] >= 22, "{places:?}");
        assert!(heard(440.0, 0.5).bands[strongest(&heard(440.0, 0.5))] > 0.8);
    }

    #[test]
    fn quiet_music_is_seen_and_silence_is_not() {
        assert!(heard(440.0, 0.01).bands.iter().any(|band| *band > 0.5));
        assert!(heard(440.0, 0.0).bands.iter().all(|band| *band < 0.01));
    }
}
