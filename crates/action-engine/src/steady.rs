//! Faders that lie still. A slider left between two values, or a worn one, reports both in turn, and every report looked like a movement.
//!
//! A fader at rest has to move by a threshold before it counts, and one that has just moved is followed step by step in its direction.
//! A fader that swings wider than the threshold gets a wider one by itself.
//!
//! The learning is based on `steady.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use std::ops::RangeInclusive;
use std::time::{Duration, Instant};

/// Percent. With one percent every report counts, as it comes.
pub const THRESHOLD: RangeInclusive<u8> = 1..=10;
pub const USUAL_THRESHOLD: u8 = 2;
/// A movement goes on for as long as the next step comes this soon.
const MOVING: Duration = Duration::from_millis(400);
/// Swings wider than this are a hand.
const WIDEST: u8 = 6;
/// So many turns of direction inside one narrow band within `WITHIN` are not a hand.
const TURNS: u8 = 6;
const WITHIN: Duration = Duration::from_secs(3);

#[derive(Clone, Copy, Debug)]
pub struct Steady {
    /// The value told last, and when and which way it went there.
    told: u8,
    moved: Option<(Instant, bool)>,
    /// How far this fader swings by itself.
    swing: u8,
    raw: u8,
    raw_up: Option<bool>,
    /// The band of the reports since `since`, and how often they turned back in it.
    band: (u8, u8),
    turns: u8,
    since: Instant,
}

impl Steady {
    pub fn new(value: u8, now: Instant) -> Self { Self { told: value, moved: None, swing: 0, raw: value, raw_up: None, band: (value, value), turns: 0, since: now } }

    /// The value before this report, when the report is a movement.
    pub fn moved(&mut self, value: u8, threshold: u8, now: Instant) -> Option<u8> {
        self.learn(value, now);
        if value == self.told { return None; }
        let threshold = threshold.clamp(*THRESHOLD.start(), *THRESHOLD.end());
        let up = value > self.told;
        let goes_on = self.moved.is_some_and(|(at, was_up)| was_up == up && now.saturating_duration_since(at) < MOVING);
        let needed = if threshold == *THRESHOLD.start() { threshold } else { threshold.max(self.swing.saturating_add(1)) };
        // The ends always count, because silence and the full volume must not stop a step before.
        if !(goes_on || matches!(value, 0 | 100) || value.abs_diff(self.told) >= needed) { return None; }
        self.moved = Some((now, up));
        Some(std::mem::replace(&mut self.told, value))
    }

    fn learn(&mut self, value: u8, now: Instant) {
        if value == self.raw { return; }
        let up = value > self.raw;
        if self.raw_up.is_some_and(|was_up| was_up != up) { self.turns = self.turns.saturating_add(1); }
        (self.raw, self.raw_up) = (value, Some(up));
        self.band = (self.band.0.min(value), self.band.1.max(value));
        let width = self.band.1 - self.band.0;
        if width > WIDEST || now.saturating_duration_since(self.since) > WITHIN {
            (self.band, self.turns, self.since) = ((value, value), 0, now);
        } else if self.turns >= TURNS {
            self.swing = self.swing.max(width);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What a fader tells for reports that come every `pause` milliseconds.
    fn told_every(pause: u64, start: u8, threshold: u8, reports: impl IntoIterator<Item = u8>) -> Vec<u8> {
        let begin = Instant::now();
        let mut fader = Steady::new(start, begin);
        reports.into_iter().enumerate().filter(|(index, value)| fader.moved(*value, threshold, begin + Duration::from_millis(pause * (*index as u64 + 1))).is_some()).map(|(_, value)| value).collect()
    }
    fn told(start: u8, threshold: u8, reports: impl IntoIterator<Item = u8>) -> Vec<u8> { told_every(10, start, threshold, reports) }
    fn swinging(values: &[u8], count: usize) -> impl Iterator<Item = u8> + '_ { values.iter().copied().cycle().take(count) }

    #[test]
    fn a_fader_between_two_values_lies_still() {
        assert_eq!(told(26, 2, swinging(&[27, 26], 500)), Vec::<u8>::new());
        assert_eq!(told(26, 1, swinging(&[27, 26], 4)), [27, 26, 27, 26], "one percent leaves everything as it comes");
    }

    #[test]
    fn a_wider_swing_is_learned() {
        let told = told(50, 2, swinging(&[50, 53, 51, 52, 50, 53, 50, 52], 800));
        assert!(told.len() <= 8, "only until it is known: {}", told.len());
    }

    #[test]
    fn a_hand_is_followed_step_by_step() {
        assert_eq!(told(40, 2, 41..=60), (42..=60).collect::<Vec<_>>(), "only the first step waits for the second");
        assert_eq!(told(40, 5, 41..=60), (45..=60).collect::<Vec<_>>());
        let there_and_back = told(40, 2, (41..=60).chain((40..60).rev()));
        assert!(there_and_back.contains(&60) && there_and_back.ends_with(&[42, 41, 40]), "{there_and_back:?}");
    }

    /// Creeping in one direction is no hand either, as long as it stays below the threshold.
    #[test]
    fn a_rested_fader_needs_the_whole_threshold_again() {
        assert_eq!(told_every(1000, 40, 3, [41, 42, 43, 44, 45, 46]), [43, 46]);
    }

    #[test]
    fn the_ends_are_always_reached() {
        assert_eq!(told(1, 10, [0]), [0]);
        assert_eq!(told(99, 10, [100]), [100]);
        assert_eq!(told(3, 2, swinging(&[4, 1, 3, 2, 4, 1], 200).chain([0])).last(), Some(&0));
    }

    #[test]
    fn a_movement_tells_where_it_began() {
        let begin = Instant::now();
        let mut fader = Steady::new(20, begin);
        assert_eq!([21, 24, 25].map(|value| fader.moved(value, 2, begin)), [None, Some(20), Some(24)]);
    }
}
