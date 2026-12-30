#![forbid(unsafe_code)]
//! Turns control movements into actions (`Engine`) and actions into tasks for the executor (`plan`).

mod condition;
mod help;
mod macros;
mod plan;
mod recording;
mod rules;
mod shortcut;
mod steady;
mod studio;
mod windows;

pub use help::GuestInput;
pub use condition::{Condition, Fact, World};
pub use macros::{plan_step, DueStep, Macro, MacroRunner, Step, Work};
pub use recording::{balanced, Held, InputEvent, MouseButton};
pub use rules::{plan_rule, Facts, Needs, ObsEvent, ObsFacts, Outcome, ProgramState, Rule, RuleEngine, When};
pub use windows::{read_part, Area, KeptWindow, Place, Shape, WindowRef, WHOLE};
pub use plan::{plan, Again, Recorder, Leave, Sheet, Adjust, ClaudeTask, WhatsAppTask, HomeTask, MediaStep, ObsTask, ObsView, Screens, SpotifyTask, Switch, Task, VolumeTarget};
pub use shortcut::parse_shortcut;
pub use studio::{CameraPart, CameraTask, ChatMode, ClipLink, StreamlabsTask, TwitchTask};
pub use steady::{Steady, THRESHOLD, USUAL_THRESHOLD};

use help::{caught, lends, Grip, Guest, MEANT_BEFORE};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::time::{Duration, Instant};

/// Limits of both times. The UI offers a narrower range.
const TIME_RANGE: (u64, u64) = (50, 5000);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Timing {
    /// A press this long is a hold.
    hold_ms: u64,
    /// The second press of a double click has to come this soon after the first release.
    double_ms: u64,
}

impl Default for Timing {
    fn default() -> Self { Self { hold_ms: 500, double_ms: 300 } }
}

impl Timing {
    fn hold(self) -> Duration { Duration::from_millis(self.hold_ms.clamp(TIME_RANGE.0, TIME_RANGE.1)) }
    fn double(self) -> Duration { Duration::from_millis(self.double_ms.clamp(TIME_RANGE.0, TIME_RANGE.1)) }
}

/// How long an empty key is held before it keeps the place of the user.
const KEEP_AFTER: Duration = Duration::from_millis(1200);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ActionType {
    App, Game, Keys, Text, CopyText, Macro, StopSounds, AutoProfiles, NightMode, TurnInput, Folder, Web, Http, Script, Play, Song, Stop, Previous, Next, Shuffle, Repeat, Mute, MuteProgram, SoundDevice, Sound, Record, Scene, Profile, Page, KeyFolder,
    Undo, Redo, Copy, Cut, Paste, ZoomIn, ZoomOut, ScrollUp, ScrollDown, Desktop, Screenshot, Lock, Sleep, MonitorInput, ModuleLight, Away, Shutdown, RecordPause, Stream, VirtualCamera, ReplayBuffer, ReplaySave, SourceVisibility, ObsMute, ObsVolume,
    ObsStudio, ObsPreview, ObsTransition, ObsScenes, ObsFilter, ObsCollection, ObsProfile, ObsMedia, ObsScreenshot, ObsSplit, ObsChapter, ObsRefresh, ObsHotkey, ObsText, ObsProjector,
    /// Only shows how OBS is doing.
    ObsStats,
    HaSwitch, HaRun, HaService, HaLevel, SpotifyLike, SpotifyAdd, SpotifyRemove, SpotifyPlay, SpotifyQueue, SpotifyDevice, SpotifyVolume, SpotifyPick, SpotifyBrowse,
    ClaudeSession, ClaudeAnswer, ClaudeBrowse, ClaudePrompt, ClaudePick, ClaudeStop, ClaudeNew, ClaudeLimit, Assistant, AssistantPick,
    WhatsappChat, WhatsappKeys, WhatsappUnread,
    /// The controls of a camera.
    Camera, CameraSet,
    TwitchViewers, TwitchChat, TwitchClear, TwitchMode, TwitchAd, TwitchMarker, TwitchClip, TwitchTitle,
    StreamlabsRecord, StreamlabsStream, StreamlabsReplay, StreamlabsReplaySave, StreamlabsStudio, StreamlabsTransition, StreamlabsScene, StreamlabsSource, StreamlabsMute, StreamlabsVolume,
    /// Windows of programs.
    PlaceWindow, WindowSet, Windows, WindowView, PeekWindow,
    /// A live part of the screen, the last copied things, and what the dial repeats.
    ScreenPart, Clips, Crank,
    /// Tabs of web browsers.
    Tabs, TabTurn,
    /// Goes through the pages of the keys, shows the other side of a key, and saves the last moments of a game.
    PageTurn, OtherSide, ClipSave,
    /// Puts on the key what is in front. The window also gives it to the hold of every empty key.
    KeepPlace,
    /// Only shows something on the screen.
    Screen, HaShow,
    Timer, Stopwatch, Pomodoro,
    /// Shows something from the internet.
    Weather, Calendar, WebValue, ScriptValue, Gauges,
    Volume, AppVolume, OtherVolume, Microphone, Brightness, MonitorVolume, ModuleBrightness, Scroll, Zoom, Timeline,
    /// Turning the knob does the next thing from its list.
    NextTurn,
    /// Two opposite actions, one for each direction.
    TurnTrack, TurnUndo, TurnDesktop, TurnKeys,
    /// Moves inside the song.
    Seek,
}

impl ActionType {
    /// A press starts and pauses it, a hold starts it over.
    fn is_timer(self) -> bool { matches!(self, Self::Timer | Self::Stopwatch | Self::Pomodoro) }

    /// Follows a continuous movement instead of starting once.
    pub fn is_continuous(self) -> bool {
        matches!(self, Self::Volume | Self::AppVolume | Self::OtherVolume | Self::Microphone | Self::Brightness | Self::MonitorVolume | Self::ModuleBrightness | Self::ObsVolume | Self::HaLevel | Self::SpotifyVolume | Self::Camera | Self::StreamlabsVolume | Self::SpotifyBrowse | Self::TabTurn | Self::PageTurn | Self::ClaudeBrowse | Self::AssistantPick | Self::Seek | Self::Scroll | Self::Zoom | Self::Timeline
            | Self::ObsScenes | Self::TurnTrack | Self::TurnUndo | Self::TurnDesktop | Self::TurnKeys)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Action {
    #[serde(rename = "type")]
    pub kind: ActionType,
    #[serde(default)]
    pub param: Option<String>,
    /// Quick turning does more.
    #[serde(default, skip_serializing_if = "is_off")]
    pub fast: bool,
    /// Turning works the other way round.
    #[serde(default, skip_serializing_if = "is_off")]
    pub reverse: bool,
    /// What every other press does instead.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub second: Option<Box<Action>>,
    /// A program that starts together with opening a page or a folder of keys.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<String>,
    /// Of a page that an empty key has kept: its title, by which the tab is found.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Shows the window of the program when it already runs, instead of starting it again.
    #[serde(default, skip_serializing_if = "is_off")]
    pub running: bool,
    /// Shortcuts go as the codes of a physical keyboard and are held for a moment, as games expect.
    #[serde(default, skip_serializing_if = "is_off")]
    pub game: bool,
    /// The keys of a shortcut stay down for as long as the control is held.
    #[serde(default, skip_serializing_if = "is_off")]
    pub held: bool,
    /// Percent for one step of a knob, instead of the usual change.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step: Option<u8>,
}

fn is_off(value: &bool) -> bool { !value }

/// Settings of the microphone action that last as long as the control is held. The same texts are in `src/model.ts`.
pub(crate) const TALK_WHILE_HELD: &str = "Mów, gdy trzymasz";
pub(crate) const MUTE_WHILE_HELD: &str = "Wycisz, gdy trzymasz";

impl Action {
    pub fn new(kind: ActionType, param: &str) -> Self { Self { kind, param: Some(param.into()), fast: false, reverse: false, second: None, start: None, name: None, running: false, game: false, held: false, step: None } }

    /// Works from the press to the release, instead of once.
    pub fn is_held(&self) -> bool { self.kind == ActionType::PeekWindow || (self.held && self.kind == ActionType::Keys) || (self.kind == ActionType::Mute && matches!(self.param.as_deref(), Some(TALK_WHILE_HELD | MUTE_WHILE_HELD))) }
}

/// Actions of one control. `turn` also covers moving a fader.
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
pub struct Bindings {
    pub press: Option<Action>,
    pub hold: Option<Action>,
    pub double: Option<Action>,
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
    /// A timer was held down.
    Reset,
    /// Pressed, and later released.
    Held(bool),
    Steps(i32),
    Level { value: u8, change: i32 },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Trigger {
    pub control: String,
    pub action: Action,
    pub motion: Motion,
}

/// A press that may still become a hold or a double click.
struct Pending {
    bindings: Bindings,
    /// The timer that the hold starts over, because it has no action of its own.
    resets: Option<Action>,
    stage: Stage,
}

enum Stage {
    /// Held down. Becomes a hold at this time, if there is a hold action.
    Down(Option<Instant>),
    /// Released once. Becomes a single press at this time.
    Released(Instant),
}

impl Pending {
    fn deadline(&self) -> Option<Instant> {
        match self.stage { Stage::Down(deadline) => deadline, Stage::Released(deadline) => Some(deadline) }
    }

    /// What starts when the deadline passes.
    fn late(self, control: String) -> Option<Trigger> {
        match self.stage {
            Stage::Down(_) => match self.resets {
                Some(action) => Some(Trigger { control, action, motion: Motion::Reset }),
                None => once(control, self.bindings.hold?),
            },
            Stage::Released(_) => once(control, self.bindings.press?),
        }
    }
}

/// Several functions on the dial. Turning chooses one, a press starts it.
#[derive(Default)]
struct Menu {
    functions: Vec<Action>,
    state: MenuState,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct MenuState {
    pub index: usize,
    /// Turning controls the chosen function. Another press goes back to choosing.
    pub active: bool,
}

/// The first one is `dial`, the next ones `dial-2` and so on.
fn is_dial(control: &str) -> bool { control == "dial" || control.starts_with("dial-") }

/// How much one step counts. The times are the ones that HubDeck uses (https://github.com/Przemotar/hubdeck, MIT license).
fn speed(since_last: Duration) -> i32 {
    match since_last.as_millis() { 0..50 => 3, 50..110 => 2, _ => 1 }
}

#[derive(Default)]
pub struct Engine {
    bindings: HashMap<String, Bindings>,
    pending: HashMap<String, Pending>,
    timing: Timing,
    /// By the dial.
    menus: HashMap<String, Menu>,
    /// The last step of each control, with its direction.
    turns: HashMap<String, (Instant, i32)>,
    /// Actions whose next press does the second thing.
    switched: Vec<Switched>,
    /// Actions that last until their control is released, also when another page is opened meanwhile.
    held: HashMap<String, Action>,
    /// A held key may lend its value to the dial.
    lending: bool,
    grip: Option<Grip>,
    /// Programs that free knobs have taken.
    caught: HashMap<String, String>,
    /// By the dial.
    guests: HashMap<String, Guest>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Switched { pub control: String, pub action: Action }

impl Engine {
    pub fn set_bindings(&mut self, bindings: HashMap<String, Bindings>) {
        // A press in progress keeps the actions it started with.
        self.bindings = bindings;
    }

    pub fn set_lending(&mut self, on: bool) {
        self.lending = on;
        if !on { self.grip = None; }
    }

    /// Programs by the free knobs that control them.
    pub fn set_caught(&mut self, caught: HashMap<String, String>) { self.caught = caught; }

    /// From now on the movements of the dial go to `take_guest_inputs`, or back to its own actions.
    pub fn set_guest(&mut self, dial: &str, here: bool) { self.guests.entry(dial.into()).or_default().here = here; }

    /// With their dials.
    pub fn take_guest_inputs(&mut self) -> Vec<(String, GuestInput)> {
        self.guests.iter_mut().flat_map(|(dial, guest)| std::mem::take(&mut guest.inputs).into_iter().map(|input| (dial.clone(), input))).collect()
    }

    /// The value that the dial changes for a held key.
    pub fn lent(&self, now: Instant) -> Option<&Action> { self.grip.as_ref().filter(|grip| grip.shows(now)).map(|grip| &grip.lends) }

    pub fn set_timing(&mut self, timing: Timing) { self.timing = timing; }

    /// Functions by the dial. A dial that is not here has no menu.
    pub fn set_menus(&mut self, mut functions: HashMap<String, Vec<Action>>) {
        self.menus.retain(|dial, _| functions.contains_key(dial));
        for (dial, functions) in functions.drain() { self.menus.entry(dial).or_default().set(functions); }
    }

    pub fn menu_states(&self) -> BTreeMap<String, MenuState> { self.menus.iter().map(|(dial, menu)| (dial.clone(), menu.state)).collect() }

    /// Forgets presses in progress, because their release may never come. Returns the ends of the held actions.
    pub fn cancel_presses(&mut self) -> Vec<Trigger> {
        self.pending.clear();
        self.grip = None;
        for guest in self.guests.values_mut() { if std::mem::take(&mut guest.down) { guest.inputs.push(GuestInput::Up); } }
        self.held.drain().map(|(control, action)| Trigger { control, action, motion: Motion::Held(false) }).collect()
    }

    pub fn handle(&mut self, input: Input, now: Instant) -> Option<Trigger> {
        if let Input::Up(control) = &input {
            if let Some(action) = self.held.remove(control) { return Some(Trigger { control: control.clone(), action, motion: Motion::Held(false) }); }
        }
        let down = matches!(input, Input::Down(_));
        if let Some(trigger) = self.lend(&input, now) { return trigger; }
        if self.receive(&input, now) { return None; }
        let mut trigger = self.read(input, now)?;
        if let Motion::Steps(steps) = &mut trigger.motion {
            let direction = steps.signum();
            let last = self.turns.insert(trigger.control.clone(), (now, direction));
            if let Some((at, _)) = last.filter(|(_, before)| trigger.action.fast && *before == direction) { *steps *= speed(now.saturating_duration_since(at)); }
            if trigger.action.reverse { *steps = -*steps; }
        }
        let trigger = self.alternate(trigger);
        self.hold(trigger, down)
    }

    /// While a key is held, the dial changes its value. `Some` means that the movement was for this.
    fn lend(&mut self, input: &Input, now: Instant) -> Option<Option<Trigger>> {
        let grip = self.grip.as_mut()?;
        match input {
            Input::Turn(control, steps) if is_dial(control) => {
                grip.turned = true;
                let action = grip.lends.clone();
                let last = self.turns.insert(control.clone(), (now, steps.signum()));
                let faster = last.filter(|(_, before)| *before == steps.signum()).map_or(1, |(at, _)| speed(now.saturating_duration_since(at)));
                Some(Some(Trigger { control: control.clone(), action, motion: Motion::Steps(steps * faster) }))
            }
            Input::Up(control) if *control == grip.control => {
                let used = grip.shows(now);
                self.grip = None;
                // The press was only for the value.
                if used { self.pending.remove(control); }
                used.then_some(None)
            }
            _ => None,
        }
    }

    /// Whether the movement of the dial belongs to its guest.
    fn receive(&mut self, input: &Input, now: Instant) -> bool {
        let (Input::Down(dial) | Input::Up(dial) | Input::Turn(dial, _) | Input::Level { control: dial, .. }) = input;
        if !is_dial(dial) { return false; }
        let guest = self.guests.entry(dial.clone()).or_default();
        match input {
            Input::Down(_) if guest.here => { guest.down = true; guest.inputs.push(GuestInput::Down); true }
            Input::Up(_) if guest.down => { guest.down = false; guest.inputs.push(GuestInput::Up); true }
            Input::Turn(_, steps) => {
                if guest.here && guest.own_turn.is_none_or(|at| now.saturating_duration_since(at) >= MEANT_BEFORE) { guest.inputs.push(GuestInput::Turn(*steps)); return true; }
                guest.own_turn = Some(now);
                false
            }
            _ => false,
        }
    }

    /// The actions of a control, also of a free knob.
    fn bindings_of(&self, control: &str) -> Option<Bindings> {
        let own = self.bindings.get(control);
        match self.caught.get(control) { Some(program) => Some(caught(own, program)), None => own.cloned() }
    }

    /// Remembers an action that lasts until the release. After the release there is nothing to hold.
    fn hold(&mut self, trigger: Trigger, down: bool) -> Option<Trigger> {
        if !trigger.action.is_held() { return Some(trigger); }
        if !down { return None; }
        self.held.insert(trigger.control.clone(), trigger.action.clone());
        Some(Trigger { motion: Motion::Held(true), ..trigger })
    }

    /// Every press takes the other one of two actions. The state stays when another page or profile is opened.
    fn alternate(&mut self, trigger: Trigger) -> Trigger {
        let Some(second) = trigger.action.second.clone().filter(|_| trigger.motion == Motion::Once && !trigger.action.is_held()) else { return trigger };
        let state = Switched { control: trigger.control, action: trigger.action };
        let action = if let Some(index) = self.switched.iter().position(|item| *item == state) {
            self.switched.swap_remove(index);
            *second
        } else {
            self.switched.push(state.clone());
            state.action
        };
        Trigger { control: state.control, action, motion: Motion::Once }
    }

    pub fn switched(&self) -> &[Switched] { &self.switched }

    fn read(&mut self, input: Input, now: Instant) -> Option<Trigger> {
        if let Input::Down(control) | Input::Turn(control, _) = &input {
            if let Some(menu) = self.menus.get_mut(control).filter(|menu| !menu.functions.is_empty()) {
                if let Input::Turn(_, steps) = &input { return menu.turn(control, *steps); }
                let Some(timer) = menu.chosen_timer() else { return menu.press(control) };
                return self.press(control.clone(), Bindings { press: Some(timer), ..Default::default() }, now);
            }
        }
        match input {
            Input::Down(control) => {
                if let Some(first) = self.pending.remove(&control) {
                    if let Stage::Released(_) = first.stage { return once(control, first.bindings.double?); }
                }
                let bindings = self.bindings_of(&control)?;
                self.press(control, bindings, now)
            }
            Input::Up(control) => {
                let mut pending = self.pending.remove(&control)?;
                let Stage::Down(deadline) = pending.stage else { return None };
                if deadline.is_some_and(|deadline| now >= deadline) { return pending.late(control); }
                if pending.bindings.double.is_none() { return once(control, pending.bindings.press?); }
                pending.stage = Stage::Released(now + self.timing.double());
                self.pending.insert(control, pending);
                None
            }
            Input::Turn(_, 0) => None,
            Input::Turn(control, steps) => self.turn(control, Motion::Steps(steps)),
            Input::Level { control, value, previous } => {
                let change = previous.map_or(0, |previous| i32::from(value) - i32::from(previous));
                self.turn(control, Motion::Level { value, change })
            }
        }
    }

    fn press(&mut self, control: String, bindings: Bindings, now: Instant) -> Option<Trigger> {
        // Speaking cannot wait until it is known whether this is a hold or a double click.
        if bindings.press.as_ref().is_some_and(Action::is_held) { return once(control, bindings.press?); }
        // The key may be meant to lend its value, so its action waits for the release.
        if self.lending && !is_dial(&control) && bindings.hold.is_none() {
            if let Some(lends) = bindings.press.as_ref().and_then(lends) {
                self.grip = Some(Grip { control: control.clone(), lends, since: now, turned: false, told: false });
                self.pending.insert(control, Pending { bindings, resets: None, stage: Stage::Down(None) });
                return None;
            }
        }
        let timer = [&bindings.press, &bindings.double].into_iter().flatten().find(|action| action.kind.is_timer());
        let resets = if bindings.hold.is_none() { timer.cloned() } else { None };
        let holds = resets.is_some() || bindings.hold.is_some();
        // Nothing to wait for, so the action starts at once.
        if !holds && bindings.double.is_none() { return once(control, bindings.press?); }
        // A key without any function has to be held longer, because nobody meant to change it by accident.
        let hold = if bindings.hold.as_ref().is_some_and(|action| action.kind == ActionType::KeepPlace) { self.timing.hold().max(KEEP_AFTER) } else { self.timing.hold() };
        let deadline = holds.then(|| now + hold);
        self.pending.insert(control, Pending { bindings, resets, stage: Stage::Down(deadline) });
        None
    }

    fn turn(&self, control: String, motion: Motion) -> Option<Trigger> {
        let action = self.bindings_of(&control)?.turn?;
        Some(Trigger { control, action, motion })
    }

    /// Holds, and single presses that did not become a double click. A later release does nothing.
    pub fn due(&mut self, now: Instant) -> Vec<Trigger> {
        if let Some(grip) = self.grip.as_mut().filter(|grip| grip.shows(now)) { grip.told = true; }
        let due: Vec<String> = self.pending.iter().filter(|(_, pending)| pending.deadline().is_some_and(|deadline| now >= deadline)).map(|(control, _)| control.clone()).collect();
        due.into_iter().filter_map(|control| {
            let pending = self.pending.remove(&control)?;
            let down = matches!(pending.stage, Stage::Down(_));
            let trigger = pending.late(control)?;
            let trigger = self.alternate(trigger);
            self.hold(trigger, down)
        }).collect()
    }

    /// When `due` has to be called next.
    pub fn next_deadline(&self) -> Option<Instant> {
        self.pending.values().filter_map(Pending::deadline).chain(self.grip.as_ref().filter(|grip| !grip.turned && !grip.told).map(Grip::shows_at)).min()
    }
}

impl Menu {
    /// The chosen function stays chosen as long as it is on the list. An empty list turns the menu off.
    fn set(&mut self, functions: Vec<Action>) {
        if functions == self.functions { return; }
        let chosen = self.functions.get(self.state.index);
        let kept = functions.iter().position(|function| Some(function) == chosen);
        self.state = match kept {
            Some(index) => MenuState { index, ..self.state },
            None => MenuState { index: self.state.index.min(functions.len().saturating_sub(1)), active: false },
        };
        self.functions = functions;
    }

    fn chosen_timer(&self) -> Option<Action> {
        self.functions.get(self.state.index).filter(|action| action.kind.is_timer()).cloned()
    }

    fn turn(&mut self, dial: &str, steps: i32) -> Option<Trigger> {
        let state = &mut self.state;
        if state.active {
            let action = self.functions.get(state.index)?.clone();
            return Some(Trigger { control: dial.into(), action, motion: Motion::Steps(steps) });
        }
        let count = i64::try_from(self.functions.len()).ok()?;
        state.index = usize::try_from((i64::try_from(state.index).ok()? + i64::from(steps)).rem_euclid(count)).ok()?;
        None
    }

    fn press(&mut self, dial: &str) -> Option<Trigger> {
        let action = self.functions.get(self.state.index)?;
        if self.state.active || action.kind.is_continuous() {
            self.state.active = !self.state.active;
            return None;
        }
        once(dial.into(), action.clone())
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
    fn a_held_key_lends_its_value_to_the_dial() {
        let (mut engine, start) = (Engine::default(), Instant::now());
        let bindings = r#"{"button-1": {"press": {"type": "app", "param": "C:\\x\\Spotify.exe"}}, "button-2": {"press": {"type": "app", "param": "a.exe"}, "hold": {"type": "play"}}, "dial": {"turn": {"type": "zoom"}}}"#;
        engine.set_bindings(serde_json::from_str(bindings).unwrap());
        assert_eq!(kind(engine.handle(down("button-1"), start)), Some(ActionType::App), "without lending nothing waits");
        engine.set_lending(true);
        assert_eq!(engine.handle(down("button-1"), start), None);
        assert_eq!(kind(engine.handle(up("button-1"), after(start, 100))), Some(ActionType::App), "a short press works on the release");

        engine.handle(down("button-1"), after(start, 1000));
        assert!(engine.lent(after(start, 1100)).is_none());
        let turned = engine.handle(Input::Turn("dial".into(), 1), after(start, 1100)).unwrap();
        assert_eq!((turned.control.as_str(), turned.action.kind, turned.motion), ("dial", ActionType::AppVolume, Motion::Steps(1)));
        assert!(engine.lent(after(start, 1100)).is_some());
        assert_eq!(engine.handle(up("button-1"), after(start, 1150)), None);
        assert_eq!(kind(engine.handle(Input::Turn("dial".into(), 1), after(start, 1200))), Some(ActionType::Zoom));

        engine.handle(down("button-1"), after(start, 2000));
        assert_eq!(engine.next_deadline(), Some(after(start, 2350)));
        assert!(engine.due(after(start, 2350)).is_empty() && engine.lent(after(start, 2350)).is_some());
        assert_eq!(engine.next_deadline(), None, "the same moment does not come again");
        assert_eq!(engine.handle(up("button-1"), after(start, 2400)), None, "looking at the value starts nothing");
        // A key with its own hold action does not lend.
        engine.handle(down("button-2"), after(start, 3000));
        assert_eq!(kind(engine.due(after(start, 3600)).pop()), Some(ActionType::Play));
    }

    #[test]
    fn a_guest_takes_the_dial_but_not_what_was_meant_before() {
        let (mut engine, start) = (engine(), Instant::now());
        let turn = || Input::Turn("dial".into(), 1);
        assert!(engine.handle(turn(), start).is_some());
        engine.set_guest("dial", true);
        assert!(engine.handle(turn(), after(start, 300)).is_some() && engine.handle(turn(), after(start, 800)).is_some());
        assert_eq!(engine.handle(turn(), after(start, 1500)), None);
        engine.handle(down("dial"), after(start, 1600));
        engine.set_guest("dial", false);
        engine.handle(up("dial"), after(start, 1700));
        assert_eq!(engine.take_guest_inputs().into_iter().map(|(_, input)| input).collect::<Vec<_>>(), [GuestInput::Turn(1), GuestInput::Down, GuestInput::Up]);
        assert!(engine.handle(turn(), after(start, 1800)).is_some() && engine.take_guest_inputs().is_empty());
    }

    #[test]
    fn a_free_knob_controls_the_program_it_has_taken() {
        let (mut engine, start) = (engine(), Instant::now());
        assert_eq!(engine.handle(Input::Turn("knob-1".into(), 1), start), None);
        engine.set_caught(HashMap::from([("knob-1".to_string(), "game.exe".to_string())]));
        let turned = engine.handle(Input::Turn("knob-1".into(), 1), start).unwrap();
        assert_eq!((turned.action.kind, turned.action.param.as_deref()), (ActionType::AppVolume, Some("game.exe")));
        assert_eq!(kind(engine.handle(down("knob-1"), start)), Some(ActionType::MuteProgram));
        engine.set_caught(HashMap::new());
        assert_eq!(engine.handle(Input::Turn("knob-1".into(), 1), start), None);
    }

    #[test]
    fn a_held_action_always_ends() {
        let (mut engine, start) = (Engine::default(), Instant::now());
        engine.set_bindings(serde_json::from_str(r#"{
            "button-1": {"press": {"type": "mute", "param": "Mów, gdy trzymasz"}, "double": {"type": "play"}},
            "button-2": {"press": {"type": "play"}, "hold": {"type": "mute", "param": "Wycisz, gdy trzymasz"}}
        }"#).unwrap());
        let motion = |trigger: Option<Trigger>| trigger.map(|trigger| trigger.motion);
        assert_eq!(motion(engine.handle(down("button-1"), start)), Some(Motion::Held(true)));
        // Another page is opened while the key is held.
        engine.set_bindings(HashMap::new());
        assert_eq!(motion(engine.handle(up("button-1"), after(start, 50))), Some(Motion::Held(false)));
        assert_eq!(engine.handle(up("button-1"), after(start, 60)), None);

        engine.set_bindings(serde_json::from_str(r#"{"button-2": {"press": {"type": "play"}, "hold": {"type": "mute", "param": "Wycisz, gdy trzymasz"}}}"#).unwrap());
        engine.handle(down("button-2"), start);
        assert_eq!(engine.due(after(start, 600)).into_iter().map(|trigger| trigger.motion).collect::<Vec<_>>(), [Motion::Held(true)]);
        assert_eq!(engine.cancel_presses().into_iter().map(|trigger| trigger.motion).collect::<Vec<_>>(), [Motion::Held(false)]);
        assert_eq!(engine.handle(up("button-2"), after(start, 700)), None);
        // The release came before the hold was noticed.
        engine.handle(down("button-2"), start);
        assert_eq!(engine.handle(up("button-2"), after(start, 900)), None);
        assert!(engine.cancel_presses().is_empty());
    }

    #[test]
    fn two_actions_take_turns_on_one_key() {
        let (mut engine, start) = (Engine::default(), Instant::now());
        let bindings = || serde_json::from_str(r#"{"button-1": {"press": {"type": "play", "second": {"type": "next"}}}, "button-2": {"hold": {"type": "mute", "second": {"type": "stop"}}}}"#).unwrap();
        engine.set_bindings(bindings());
        assert_eq!(kind(engine.handle(down("button-1"), start)), Some(ActionType::Play));
        assert_eq!(engine.switched().len(), 1);
        engine.set_bindings(bindings());
        assert_eq!(kind(engine.handle(down("button-1"), start)), Some(ActionType::Next));
        assert!(engine.switched().is_empty());
        assert_eq!(kind(engine.handle(down("button-1"), start)), Some(ActionType::Play));
        for wanted in [ActionType::Mute, ActionType::Stop, ActionType::Mute] {
            engine.handle(down("button-2"), start);
            assert_eq!(engine.due(after(start, 600))[0].action.kind, wanted);
        }
    }

    #[test]
    fn quick_turning_counts_more_only_when_it_is_wanted_and_in_one_direction() {
        let (mut engine, start) = (Engine::default(), Instant::now());
        engine.set_bindings(serde_json::from_str(r#"{"knob-1": {"turn": {"type": "volume", "fast": true}}, "knob-2": {"turn": {"type": "volume", "reverse": true}}, "knob-3": {"turn": {"type": "zoom", "fast": true, "reverse": true}}}"#).unwrap());
        let mut turn = |control: &str, steps, ms| engine.handle(Input::Turn(control.into(), steps), after(start, ms)).unwrap().motion;
        assert_eq!([turn("knob-1", 1, 0), turn("knob-1", 1, 30), turn("knob-1", 1, 120), turn("knob-1", 1, 400), turn("knob-1", -1, 410), turn("knob-1", -1, 420)], [1, 3, 2, 1, -1, -3].map(Motion::Steps));
        assert_eq!([turn("knob-2", 1, 0), turn("knob-2", 1, 10), turn("knob-2", -1, 20)], [-1, -1, 1].map(Motion::Steps));
        assert_eq!([turn("knob-3", 1, 0), turn("knob-3", 1, 10)], [-1, -3].map(Motion::Steps));
    }

    #[test]
    fn knobs_and_the_dial_also_have_a_double_click_and_a_hold() {
        let (mut engine, start) = (Engine::default(), Instant::now());
        engine.set_bindings(serde_json::from_str(r#"{"knob-1": {"press": {"type": "mute"}, "double": {"type": "next"}}, "dial": {"press": {"type": "play"}, "hold": {"type": "stop"}}}"#).unwrap());
        engine.handle(down("knob-1"), start);
        engine.handle(up("knob-1"), after(start, 50));
        assert_eq!(kind(engine.handle(down("knob-1"), after(start, 150))), Some(ActionType::Next));
        engine.handle(down("dial"), start);
        assert_eq!(engine.due(after(start, 500))[0].action.kind, ActionType::Stop);
    }

    #[test]
    fn short_press_waits_for_release_when_there_is_a_hold_action() {
        let (mut engine, start) = (engine(), Instant::now());
        assert_eq!(engine.handle(down("button-2"), start), None);
        assert_eq!(engine.next_deadline(), Some(after(start, 500)));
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
    fn an_empty_key_is_held_longer() {
        let mut engine = Engine::default();
        engine.set_bindings(HashMap::from([("button-1".into(), Bindings { hold: Some(Action::new(ActionType::KeepPlace, "")), ..Default::default() })]));
        let now = Instant::now();
        assert!(engine.handle(down("button-1"), now).is_none() && engine.due(after(now, 1100)).is_empty());
        assert_eq!(engine.due(after(now, 1200)).len(), 1);
        assert!(engine.handle(down("button-1"), after(now, 3000)).is_none() && engine.handle(up("button-1"), after(now, 3400)).is_none());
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

    fn clicks() -> Engine {
        let mut engine = Engine::default();
        engine.set_bindings(serde_json::from_str(r#"{
            "button-1": {"press": {"type": "play"}, "double": {"type": "next"}},
            "button-2": {"press": {"type": "play"}, "double": {"type": "next"}, "hold": {"type": "mute"}},
            "button-3": {"double": {"type": "next"}}
        }"#).unwrap());
        engine
    }

    #[test]
    fn a_second_press_in_time_is_a_double_click() {
        for control in ["button-1", "button-2", "button-3"] {
            let (mut engine, start) = (clicks(), Instant::now());
            assert_eq!(engine.handle(down(control), start), None);
            assert_eq!(engine.handle(up(control), after(start, 80)), None);
            assert_eq!(engine.next_deadline(), Some(after(start, 380)));
            assert_eq!(kind(engine.handle(down(control), after(start, 300))), Some(ActionType::Next));
            assert_eq!(engine.handle(up(control), after(start, 350)), None);
            assert!(engine.due(after(start, 2000)).is_empty());
        }
    }

    #[test]
    fn a_single_press_waits_for_the_double_click_time() {
        let (mut engine, start) = (clicks(), Instant::now());
        engine.handle(down("button-1"), start);
        // Without a hold action a long press is an ordinary one.
        assert!(engine.due(after(start, 900)).is_empty());
        engine.handle(up("button-1"), after(start, 1000));
        assert!(engine.due(after(start, 1299)).is_empty());
        assert_eq!(kind(engine.due(after(start, 1300)).pop()), Some(ActionType::Play));
        assert_eq!(engine.handle(down("button-1"), after(start, 1400)), None);
    }

    #[test]
    fn hold_works_next_to_a_double_click() {
        let (mut engine, start) = (clicks(), Instant::now());
        engine.handle(down("button-2"), start);
        assert_eq!(kind(engine.due(after(start, 500)).pop()), Some(ActionType::Mute));
        assert_eq!(engine.handle(up("button-2"), after(start, 700)), None);
        assert_eq!(engine.next_deadline(), None);
    }

    #[test]
    fn a_lone_press_of_a_double_click_key_does_nothing() {
        let (mut engine, start) = (clicks(), Instant::now());
        engine.handle(down("button-3"), start);
        engine.handle(up("button-3"), after(start, 50));
        assert!(engine.due(after(start, 900)).is_empty());
        assert_eq!(engine.next_deadline(), None);
    }

    #[test]
    fn both_times_can_be_changed() {
        let (mut engine, start) = (clicks(), Instant::now());
        engine.set_timing(Timing { hold_ms: 1200, double_ms: 150 });
        engine.handle(down("button-2"), start);
        assert_eq!(engine.next_deadline(), Some(after(start, 1200)));
        engine.handle(up("button-2"), after(start, 1000));
        assert_eq!(engine.next_deadline(), Some(after(start, 1150)));
        assert_eq!(engine.due(after(start, 1150)).len(), 1);
        engine.set_timing(Timing { hold_ms: 0, double_ms: 0 });
        engine.handle(down("button-1"), after(start, 2000));
        engine.handle(up("button-1"), after(start, 2010));
        assert_eq!(engine.next_deadline(), Some(after(start, 2060)));
    }

    fn with_menu() -> Engine {
        let mut engine = engine();
        engine.set_menus([("dial".to_string(), serde_json::from_str(r#"[{"type": "volume"}, {"type": "zoom"}, {"type": "play"}]"#).unwrap())].into());
        engine
    }
    fn turn(steps: i32) -> Input { Input::Turn("dial".into(), steps) }
    fn state(index: usize, active: bool) -> MenuState { MenuState { index, active } }

    #[test]
    fn turning_the_dial_chooses_a_function_and_a_press_takes_it() {
        let (mut engine, now) = (with_menu(), Instant::now());
        assert_eq!(engine.handle(turn(1), now), None);
        assert_eq!(engine.menu_states()["dial"], state(1, false));
        assert_eq!(engine.handle(down("dial"), now), None);
        assert_eq!(engine.handle(up("dial"), now), None);
        assert_eq!(engine.menu_states()["dial"], state(1, true));
        let trigger = engine.handle(turn(-1), now).unwrap();
        assert_eq!((trigger.action.kind, trigger.motion), (ActionType::Zoom, Motion::Steps(-1)));
        engine.handle(down("dial"), now);
        assert_eq!(engine.menu_states()["dial"], state(1, false));
    }

    #[test]
    fn a_one_time_function_starts_and_the_list_stays_and_wraps() {
        let (mut engine, now) = (with_menu(), Instant::now());
        engine.handle(turn(-1), now);
        assert_eq!(kind(engine.handle(down("dial"), now)), Some(ActionType::Play));
        assert_eq!(engine.menu_states()["dial"], state(2, false));
        engine.handle(turn(1), now);
        assert_eq!(engine.menu_states()["dial"], state(0, false));
    }

    #[test]
    fn holding_a_timer_starts_it_over() {
        let mut engine = Engine::default();
        engine.set_bindings(serde_json::from_str(r#"{"button-1": {"press": {"type": "timer", "param": "5"}}, "button-2": {"press": {"type": "timer", "param": "5"}, "hold": {"type": "mute"}}}"#).unwrap());
        engine.set_menus([("dial".to_string(), serde_json::from_str(r#"[{"type": "stopwatch"}]"#).unwrap())].into());
        for (control, timer) in [("button-1", ActionType::Timer), ("dial", ActionType::Stopwatch)] {
            let start = Instant::now();
            assert_eq!(engine.handle(down(control), start), None);
            let press = engine.handle(up(control), after(start, 100)).unwrap();
            assert_eq!((press.action.kind, press.motion), (timer, Motion::Once));
            engine.handle(down(control), after(start, 1000));
            let hold = engine.due(after(start, 1500)).pop().unwrap();
            assert_eq!((hold.action.kind, hold.motion), (timer, Motion::Reset));
            assert_eq!(engine.handle(up(control), after(start, 1600)), None);
        }
        let start = Instant::now();
        engine.handle(down("button-2"), start);
        assert_eq!(kind(engine.due(after(start, 500)).pop()), Some(ActionType::Mute));
    }

    #[test]
    fn a_timer_on_a_double_click_works_next_to_another_action() {
        let (mut engine, start) = (Engine::default(), Instant::now());
        engine.set_bindings(serde_json::from_str(r#"{"button-1": {"press": {"type": "macro", "param": "m"}, "double": {"type": "stopwatch"}}}"#).unwrap());
        engine.handle(down("button-1"), start);
        engine.handle(up("button-1"), after(start, 80));
        let double = engine.handle(down("button-1"), after(start, 160)).unwrap();
        assert_eq!((double.action.kind, double.motion), (ActionType::Stopwatch, Motion::Once));
        engine.handle(up("button-1"), after(start, 240));
        assert!(engine.due(after(start, 3000)).is_empty());
        engine.handle(down("button-1"), after(start, 4000));
        let hold = engine.due(after(start, 6000)).pop().unwrap();
        assert_eq!((hold.action.kind, hold.motion), (ActionType::Stopwatch, Motion::Reset));
        engine.handle(up("button-1"), after(start, 6100));
        engine.handle(down("button-1"), after(start, 7000));
        engine.handle(up("button-1"), after(start, 7080));
        assert_eq!(kind(engine.due(after(start, 9000)).pop()), Some(ActionType::Macro));
    }

    #[test]
    fn editing_the_list_keeps_the_chosen_function() {
        let (mut engine, now) = (with_menu(), Instant::now());
        engine.handle(turn(1), now);
        engine.handle(down("dial"), now);
        engine.set_menus([("dial".to_string(), serde_json::from_str(r#"[{"type": "zoom"}, {"type": "play"}]"#).unwrap())].into());
        assert_eq!(engine.menu_states()["dial"], state(0, true));
        engine.set_menus([("dial".to_string(), serde_json::from_str(r#"[{"type": "play"}]"#).unwrap())].into());
        assert_eq!(engine.menu_states()["dial"], state(0, false));
        engine.set_menus([("dial".to_string(), Vec::new())].into());
        assert_eq!(kind(engine.handle(turn(1), now)), Some(ActionType::Volume));
    }

    #[test]
    fn each_dial_has_its_own_list_and_its_own_guest() {
        let now = Instant::now();
        let mut engine = Engine::default();
        let list = || serde_json::from_str(r#"[{"type": "volume"}, {"type": "zoom"}, {"type": "play"}]"#).unwrap();
        engine.set_menus([("dial".to_string(), list()), ("dial-2".to_string(), list())].into());
        assert_eq!(engine.handle(Input::Turn("dial-2".into(), 1), now), None);
        assert_eq!(engine.menu_states().into_values().map(|state| state.index).collect::<Vec<_>>(), [0, 1]);
        engine.set_guest("dial-2", true);
        engine.handle(Input::Turn("dial-2".into(), 1), after(now, 900));
        engine.handle(Input::Turn("dial".into(), 1), after(now, 900));
        assert_eq!(engine.take_guest_inputs(), [("dial-2".to_string(), GuestInput::Turn(1))]);
        assert_eq!(engine.menu_states().into_values().map(|state| state.index).collect::<Vec<_>>(), [1, 1]);
    }
}
