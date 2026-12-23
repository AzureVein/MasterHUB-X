//! Recorded keys and mouse clicks. How they are captured and played is in crates/action-executor-windows.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MouseButton { Left, Right, Middle, X1, X2 }

/// `after` is the time in milliseconds since the previous event. Positions are pixels of the whole desktop.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum InputEvent {
    Key { after: u32, key: u16, scan: u16, #[serde(default)] extended: bool, #[serde(default)] up: bool },
    Button { after: u32, button: MouseButton, x: i32, y: i32, #[serde(default)] up: bool },
    Wheel { after: u32, wheel: i32, #[serde(default)] horizontal: bool, x: i32, y: i32 },
}

/// A key or a button that can be held down.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Held { Key { key: u16, extended: bool }, Button(MouseButton) }

impl InputEvent {
    pub fn after(&self) -> u32 {
        match *self { Self::Key { after, .. } | Self::Button { after, .. } | Self::Wheel { after, .. } => after }
    }

    fn with_after(mut self, value: u32) -> Self {
        match &mut self { Self::Key { after, .. } | Self::Button { after, .. } | Self::Wheel { after, .. } => *after = value }
        self
    }

    /// What the event presses (`true`) or releases (`false`).
    pub fn held(&self) -> Option<(Held, bool)> {
        match *self {
            Self::Key { key, extended, up, .. } => Some((Held::Key { key, extended }, !up)),
            Self::Button { button, up, .. } => Some((Held::Button(button), !up)),
            Self::Wheel { .. } => None,
        }
    }
}

/// Removes presses without a release and releases without a press, so that playing never leaves a key held down.
/// They come from the beginning and the end of a recording: the click on its button and the shortcut that ends it.
pub fn balanced(events: &[InputEvent]) -> Vec<InputEvent> {
    let mut open: HashMap<Held, Vec<usize>> = HashMap::new();
    let mut keep = vec![true; events.len()];
    for (index, event) in events.iter().enumerate() {
        match event.held() {
            // A held key repeats its press.
            Some((held, true)) => open.entry(held).or_default().push(index),
            Some((held, false)) => if open.remove(&held).is_none() { keep[index] = false; },
            None => {}
        }
    }
    for index in open.into_values().flatten() { keep[index] = false; }
    let mut skipped = 0u32;
    let mut result: Vec<InputEvent> = Vec::new();
    for (event, keep) in events.iter().zip(keep) {
        skipped = skipped.saturating_add(event.after());
        if !keep { continue; }
        // Nothing to wait for before the first one.
        result.push(event.with_after(if result.is_empty() { 0 } else { skipped }));
        skipped = 0;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(after: u32, key: u16, up: bool) -> InputEvent { InputEvent::Key { after, key, scan: 1, extended: false, up } }
    fn button(after: u32, up: bool) -> InputEvent { InputEvent::Button { after, button: MouseButton::Left, x: -5, y: 7, up } }

    #[test]
    fn keys_without_a_pair_are_removed_and_the_time_is_kept() {
        let events = [button(300, true), key(100, 65, false), key(80, 65, true), key(1000, 17, false), key(20, 66, false), key(30, 66, true), key(500, 17, false), key(10, 16, false)];
        assert_eq!(balanced(&events), [key(0, 65, false), key(80, 65, true), key(1020, 66, false), key(30, 66, true)]);
        assert!(balanced(&events[6..]).is_empty());
    }

    #[test]
    fn repeats_of_a_held_key_and_wheel_stay() {
        let wheel = InputEvent::Wheel { after: 5, wheel: -120, horizontal: false, x: 1, y: 2 };
        let events = [key(0, 8, false), key(500, 8, false), key(30, 8, false), wheel, key(9, 8, true)];
        assert_eq!(balanced(&events), events);
    }

    #[test]
    fn events_have_the_form_used_by_the_ui() {
        let json = r#"[{"after":0,"key":65,"scan":30},{"after":9,"button":"right","x":-5,"y":7,"up":true},{"after":1,"wheel":-120,"x":1,"y":2}]"#;
        let events: Vec<InputEvent> = serde_json::from_str(json).unwrap();
        assert_eq!(events[0], InputEvent::Key { after: 0, key: 65, scan: 30, extended: false, up: false });
        assert_eq!(events[1], InputEvent::Button { after: 9, button: MouseButton::Right, x: -5, y: 7, up: true });
        assert_eq!(events[2], InputEvent::Wheel { after: 1, wheel: -120, horizontal: false, x: 1, y: 2 });
        assert_eq!(serde_json::from_str::<Vec<InputEvent>>(&serde_json::to_string(&events).unwrap()).unwrap(), events);
    }
}
