#![forbid(unsafe_code)]
//! Turns control movements into actions (`Engine`) and actions into tasks for the executor (`plan`).

mod plan;
mod shortcut;

pub use plan::{plan, Adjust, Task, VolumeTarget};
pub use shortcut::parse_shortcut;

use serde::Deserialize;
use std::collections::HashMap;
use std::time::{Duration, Instant};

/// A press this long is a hold.
pub const HOLD_TIME: Duration = Duration::from_millis(500);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ActionType {
    App, Keys, Macro, Folder, Web, Script, Play, Next, Mute, Record, Scene, Profile, Page, KeyFolder,
    Volume, AppVolume, Microphone, Brightness, Scroll, Zoom, Timeline,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct Action {
    #[serde(rename = "type")]
    pub kind: ActionType,
    #[serde(default)]
    pub param: Option<String>,
}

/// Actions of one control. `turn` also covers moving a fader.
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
pub struct Bindings {
    pub press: Option<Action>,
    pub hold: Option<Action>,
    pub turn: Option<Action>,
}

/// Something that happened to a control. Controls are named as in the UI: `dial`, `knob-1`, `button-1`, `fader-1`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Input {
    Down(String),
    Up(String),
    /// Clockwise is positive.
    Turn(String, i32),
    Level { control: String, value: u8, previous: Option<u8> },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Motion {
    Once,
    Steps(i32),
    Level { value: u8, change: i32 },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Trigger {
    pub control: String,
    pub action: Action,
    pub motion: Motion,
}

/// A press that may still become a hold.
struct Pending {
    press: Option<Action>,
    hold: Action,
    deadline: Instant,
}

#[derive(Default)]
pub struct Engine {
    bindings: HashMap<String, Bindings>,
    pending: HashMap<String, Pending>,
}

impl Engine {
    pub fn set_bindings(&mut self, bindings: HashMap<String, Bindings>) {
        // A press in progress keeps the actions it started with.
        self.bindings = bindings;
    }

    /// Forgets presses in progress, because their release may never come.
    pub fn cancel_presses(&mut self) {
        self.pending.clear();
    }

    pub fn handle(&mut self, input: Input, now: Instant) -> Option<Trigger> {
        match input {
            Input::Down(control) => {
                let bindings = self.bindings.get(&control)?;
                let Some(hold) = bindings.hold.clone() else {
                    // Nothing to wait for, so the action starts at once.
                    return once(control, bindings.press.clone()?);
                };
                self.pending.insert(control, Pending { press: bindings.press.clone(), hold, deadline: now + HOLD_TIME });
                None
            }
            Input::Up(control) => {
                let pending = self.pending.remove(&control)?;
                let action = if now >= pending.deadline { pending.hold } else { pending.press? };
                once(control, action)
            }
            Input::Turn(_, 0) => None,
            Input::Turn(control, steps) => self.turn(control, Motion::Steps(steps)),
            Input::Level { control, value, previous } => {
                let change = previous.map_or(0, |previous| i32::from(value) - i32::from(previous));
                self.turn(control, Motion::Level { value, change })
            }
        }
    }

    fn turn(&self, control: String, motion: Motion) -> Option<Trigger> {
        let action = self.bindings.get(&control)?.turn.clone()?;
        Some(Trigger { control, action, motion })
    }

    /// Hold actions whose time has come. The later release does nothing.
    pub fn due(&mut self, now: Instant) -> Vec<Trigger> {
        let due: Vec<String> = self.pending.iter().filter(|(_, pending)| now >= pending.deadline).map(|(control, _)| control.clone()).collect();
        due.into_iter().filter_map(|control| {
            let pending = self.pending.remove(&control)?;
            once(control, pending.hold)
        }).collect()
    }

    /// When `due` has to be called next.
    pub fn next_deadline(&self) -> Option<Instant> {
        self.pending.values().map(|pending| pending.deadline).min()
    }
}

fn once(control: String, action: Action) -> Option<Trigger> {
    Some(Trigger { control, action, motion: Motion::Once })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn engine() -> Engine {
        let json = r#"{
            "button-1": {"press": {"type": "play"}},
            "button-2": {"press": {"type": "record"}, "hold": {"type": "scene", "param": "Kamera"}},
            "button-3": {"hold": {"type": "mute"}},
            "dial": {"turn": {"type": "volume", "param": "Cały system"}},
            "fader-1": {"turn": {"type": "microphone"}}
        }"#;
        let mut engine = Engine::default();
        engine.set_bindings(serde_json::from_str(json).unwrap());
        engine
    }
    fn down(control: &str) -> Input { Input::Down(control.into()) }
    fn up(control: &str) -> Input { Input::Up(control.into()) }
    fn kind(trigger: Option<Trigger>) -> Option<ActionType> { trigger.map(|trigger| trigger.action.kind) }
    fn after(start: Instant, ms: u64) -> Instant { start + Duration::from_millis(ms) }

    #[test]
    fn press_without_hold_action_starts_at_once_and_only_once() {
        let (mut engine, start) = (engine(), Instant::now());
        assert_eq!(kind(engine.handle(down("button-1"), start)), Some(ActionType::Play));
        assert!(engine.due(after(start, 900)).is_empty());
        assert_eq!(engine.handle(up("button-1"), after(start, 1000)), None);
    }

    #[test]
    fn short_press_waits_for_release_when_there_is_a_hold_action() {
        let (mut engine, start) = (engine(), Instant::now());
        assert_eq!(engine.handle(down("button-2"), start), None);
        assert_eq!(engine.next_deadline(), Some(start + HOLD_TIME));
        assert!(engine.due(after(start, 499)).is_empty());
        assert_eq!(kind(engine.handle(up("button-2"), after(start, 200))), Some(ActionType::Record));
        assert!(engine.due(after(start, 900)).is_empty());
    }

    #[test]
    fn hold_starts_while_the_key_is_down_and_release_adds_nothing() {
        let (mut engine, start) = (engine(), Instant::now());
        engine.handle(down("button-2"), start);
        let due = engine.due(after(start, 500));
        assert_eq!(due.len(), 1);
        assert_eq!(due[0].action.param.as_deref(), Some("Kamera"));
        assert_eq!(engine.handle(up("button-2"), after(start, 800)), None);
        assert_eq!(engine.next_deadline(), None);
    }

    #[test]
    fn late_release_still_counts_as_hold() {
        let (mut engine, start) = (engine(), Instant::now());
        engine.handle(down("button-2"), start);
        assert_eq!(kind(engine.handle(up("button-2"), after(start, 600))), Some(ActionType::Scene));
    }

    #[test]
    fn short_press_of_a_hold_only_key_does_nothing() {
        let (mut engine, start) = (engine(), Instant::now());
        engine.handle(down("button-3"), start);
        assert_eq!(engine.handle(up("button-3"), after(start, 100)), None);
    }

    #[test]
    fn unplugging_a_module_cancels_the_hold() {
        let (mut engine, start) = (engine(), Instant::now());
        engine.handle(down("button-2"), start);
        engine.cancel_presses();
        assert!(engine.due(after(start, 900)).is_empty());
    }

    #[test]
    fn profile_change_during_a_press_keeps_the_started_action() {
        let (mut engine, start) = (engine(), Instant::now());
        engine.handle(down("button-2"), start);
        engine.set_bindings(HashMap::new());
        assert_eq!(kind(engine.handle(up("button-2"), after(start, 100))), Some(ActionType::Record));
        assert_eq!(engine.handle(down("button-1"), after(start, 200)), None);
    }

    #[test]
    fn turning_and_sliding_report_the_movement() {
        let (mut engine, now) = (engine(), Instant::now());
        assert_eq!(engine.handle(Input::Turn("dial".into(), -1), now).unwrap().motion, Motion::Steps(-1));
        assert_eq!(engine.handle(Input::Turn("dial".into(), 0), now), None);
        assert_eq!(engine.handle(Input::Turn("knob-1".into(), 1), now), None);
        let level = Input::Level { control: "fader-1".into(), value: 40, previous: Some(55) };
        assert_eq!(engine.handle(level, now).unwrap().motion, Motion::Level { value: 40, change: -15 });
    }
}
