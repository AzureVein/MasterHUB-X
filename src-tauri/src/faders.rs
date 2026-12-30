//! Lets through only the reports of the faders that are movements.

use crate::HardwareEventPayload;
use action_engine::{Steady, THRESHOLD, USUAL_THRESHOLD};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::Instant;
use tauri::State;

pub struct Faders {
    threshold: AtomicU8,
    /// By the module and the number of the fader.
    known: Mutex<HashMap<(String, u8), Steady>>,
}

impl Default for Faders {
    fn default() -> Self { Self { threshold: AtomicU8::new(USUAL_THRESHOLD), known: Mutex::default() } }
}

impl Faders {
    /// False for a report that only looks like a movement. Otherwise the event tells the value from before the movement.
    pub fn let_through(&self, event: &mut HardwareEventPayload, now: Instant) -> bool {
        let (Some(index), Some(value)) = (event.control_index, event.value) else { return true };
        let begins = match event.event_type.as_str() {
            "faderPosition" => true,
            "faderValueChanged" => event.previous.is_none(),
            _ => return true,
        };
        let mut known = self.known.lock().unwrap_or_else(PoisonError::into_inner);
        let place = (event.device_id.clone(), index);
        match known.get_mut(&place).filter(|_| !begins) {
            Some(fader) => {
                let before = fader.moved(value, self.threshold.load(Ordering::Relaxed), now);
                if before.is_some() { event.previous = before; }
                before.is_some()
            }
            None => { known.insert(place, Steady::new(value, now)); true }
        }
    }
}

/// How many percent a fader at rest has to move before it counts.
#[tauri::command]
pub fn set_fader_threshold(faders: State<'_, Faders>, percent: u8) { faders.threshold.store(percent.clamp(*THRESHOLD.start(), *THRESHOLD.end()), Ordering::Relaxed); }

#[cfg(test)]
mod tests {
    use super::*;

    fn event(kind: &str, index: u8, previous: Option<u8>, value: u8) -> HardwareEventPayload {
        HardwareEventPayload { device_id: "faders".into(), control_type: "fader".into(), control_index: Some(index), event_type: kind.into(), value: Some(value), previous, direction: None, raw_direction: None, timestamp_ms: 0 }
    }

    #[test]
    fn only_movements_of_faders_come_through() {
        let (faders, now) = (Faders::default(), Instant::now());
        let passes = |mut event: HardwareEventPayload| faders.let_through(&mut event, now).then_some(event.previous);
        assert_eq!(passes(event("faderPosition", 1, None, 50)), Some(None));
        assert_eq!(passes(event("faderValueChanged", 1, Some(50), 51)), None);
        assert_eq!(passes(event("faderValueChanged", 2, None, 51)), Some(None), "the first report of a fader that is not known yet");
        assert_eq!(passes(event("faderValueChanged", 1, Some(51), 52)), Some(Some(50)), "counted from where it lay");
        assert_eq!(passes(event("buttonPressed", 1, None, 1)), Some(None), "other modules are not touched");
    }

    /// The threshold may change at any time.
    #[test]
    fn the_threshold_is_the_one_of_the_user() {
        let (faders, now) = (Faders::default(), Instant::now());
        faders.let_through(&mut event("faderPosition", 1, None, 50), now);
        faders.threshold.store(5, Ordering::Relaxed);
        assert!(!faders.let_through(&mut event("faderValueChanged", 1, Some(50), 54), now));
        assert!(faders.let_through(&mut event("faderValueChanged", 1, Some(54), 55), now));
    }
}
