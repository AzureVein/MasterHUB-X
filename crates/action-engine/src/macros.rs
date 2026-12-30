//! Macros: several actions started one after another. Only decides what starts when; the caller performs the steps.

use crate::{plan, Action, Condition, ActionType, InputEvent, Motion, Task};
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Between two steps. Programs miss keys that come without any pause, and the UI needs a moment to change the profile.
const STEP_GAP: Duration = Duration::from_millis(50);
const LONGEST_WAIT_MS: u64 = 600_000;
/// Between two rounds of a macro that opens something. Without it a mistake could open hundreds of windows at once.
const OPENING_GAP: Duration = Duration::from_secs(1);
const GAP_RANGE_MS: (u64, u64) = (1, 60_000);

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(untagged)]
pub enum Step {
    /// Milliseconds.
    Wait { wait: u64, #[serde(default)] when: Option<Condition> },
    /// `level` is the percent that a volume or the brightness is set to.
    Action { action: Action, #[serde(default)] level: Option<u8>, #[serde(default)] when: Option<Condition> },
    /// Keys and mouse clicks. `gap` in milliseconds replaces the recorded times.
    Recording { recording: Vec<InputEvent>, gap: Option<u64>, #[serde(default)] when: Option<Condition> },
}

impl Step {
    fn when(&self) -> Option<&Condition> {
        match self { Self::Wait { when, .. } | Self::Action { when, .. } | Self::Recording { when, .. } => when.as_ref() }
    }

    /// What is wrong with the step. Starts nothing.
    pub fn problem(&self) -> Option<String> {
        if let Some(problem) = self.when().and_then(Condition::problem) { return Some(problem); }
        match self {
            Self::Wait { .. } => None,
            Self::Action { action, level, .. } => plan_step(action, *level).err(),
            Self::Recording { recording, .. } => recording.is_empty().then(|| "To nagranie jest puste.".into()),
        }
    }

    /// Another round would lock the computer or put it to sleep again before the user can stop the macro.
    fn ends_rounds(&self) -> bool {
        matches!(self, Self::Action { action, .. } if matches!(action.kind, ActionType::Lock | ActionType::Sleep | ActionType::Shutdown))
    }

    fn opens(&self) -> bool {
        matches!(self, Self::Action { action, .. } if matches!(action.kind, ActionType::App | ActionType::Game | ActionType::Folder | ActionType::Web | ActionType::Script))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OnError { Stop, Continue }

/// What another press does while the macro runs. It never starts for the second time.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Repeat { Ignore, Stop }

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Macro {
    pub name: String,
    pub steps: Vec<Step>,
    pub on_error: OnError,
    pub repeat: Repeat,
    /// How many times the steps run. Zero means until it is stopped.
    #[serde(default = "once")]
    pub times: u32,
    /// Keys go as the codes of a physical keyboard, in every step.
    #[serde(default)]
    pub game: bool,
}

fn once() -> u32 { 1 }

/// A step to perform now. The caller has to answer with `MacroRunner::done`.
#[derive(Clone, Debug)]
pub struct DueStep {
    pub run: u64,
    pub control: Option<String>,
    pub work: Work,
}

#[derive(Clone, Debug)]
pub enum Work {
    Action { action: Action, level: Option<u8> },
    /// Takes long. Has to end soon after `cancelled` becomes true.
    Play { events: Vec<InputEvent>, gap: Option<u64>, times: u32, game: bool, cancelled: Arc<AtomicBool> },
}

struct Run {
    number: u64,
    id: String,
    /// A copy, so that editing does not change a macro in progress.
    steps: Macro,
    control: Option<String>,
    next: usize,
    /// Rounds after the current one. `None` means without an end.
    left: Option<u32>,
    cancelled: Arc<AtomicBool>,
    /// `None` while a step is being performed.
    at: Option<Instant>,
}

impl Run {
    fn is_last(&self) -> bool { self.next >= self.steps.steps.len() && self.left == Some(0) }
}

/// Every way to end a run also ends the recording that it plays.
impl Drop for Run {
    fn drop(&mut self) { self.cancelled.store(true, Ordering::Relaxed); }
}

#[derive(Default)]
pub struct MacroRunner {
    macros: HashMap<String, Macro>,
    runs: Vec<Run>,
    started: u64,
}

impl MacroRunner {
    /// Running macros go on, except for those that were removed.
    pub fn set_macros(&mut self, macros: HashMap<String, Macro>) {
        self.runs.retain(|run| macros.contains_key(&run.id));
        self.macros = macros;
    }

    pub fn start(&mut self, id: &str, control: Option<String>, now: Instant) -> Result<(), String> {
        let found = self.macros.get(id).ok_or("Nie ma już makra wybranego w tej akcji.")?;
        if self.runs.iter().any(|run| run.id == id) {
            // A macro without an end has to have one.
            if found.repeat == Repeat::Stop || self.runs.iter().any(|run| run.id == id && run.steps.times == 0) { self.stop(id); }
            return Ok(());
        }
        if found.steps.is_empty() { return Err("To makro nie ma jeszcze żadnego kroku.".into()); }
        self.started += 1;
        self.runs.push(Run { number: self.started, id: id.into(), steps: found.clone(), control, next: 0, left: if found.steps.iter().any(Step::ends_rounds) { Some(0) } else { found.times.checked_sub(1) }, cancelled: Arc::default(), at: Some(now) });
        Ok(())
    }

    pub fn stop(&mut self, id: &str) { self.runs.retain(|run| run.id != id); }

    pub fn stop_all(&mut self) { self.runs.clear(); }

    pub fn running(&self) -> Vec<String> { self.runs.iter().map(|run| run.id.clone()).collect() }

    /// Steps whose time has come, at most one for each running macro. `holds` checks the condition of a step.
    pub fn due(&mut self, now: Instant, holds: impl Fn(&Condition) -> bool) -> Vec<DueStep> {
        let mut due = Vec::new();
        for run in &mut self.runs {
            while run.at.is_some_and(|at| now >= at) {
                match run.steps.steps.get(run.next) {
                    // The pause lets a macro without an end be stopped, also when it skips everything.
                    Some(step) if step.when().is_some_and(|condition| !holds(condition)) => run.at = Some(now + STEP_GAP),
                    Some(Step::Wait { wait, .. }) => run.at = Some(now + Duration::from_millis((*wait).clamp(1, LONGEST_WAIT_MS))),
                    Some(Step::Action { action, level, .. }) => {
                        run.at = None;
                        due.push(DueStep { run: run.number, control: run.control.clone(), work: Work::Action { action: Action { game: action.game || run.steps.game, ..action.clone() }, level: *level } });
                    }
                    Some(Step::Recording { recording, gap, .. }) => {
                        run.at = None;
                        // A recording alone repeats by itself, because this thread is not exact enough for short times.
                        let times = if run.steps.steps.len() == 1 { run.left.replace(0).map_or(0, |left| left.saturating_add(1)) } else { 1 };
                        let gap = gap.map(|gap| gap.clamp(GAP_RANGE_MS.0, GAP_RANGE_MS.1));
                        due.push(DueStep { run: run.number, control: run.control.clone(), work: Work::Play { events: recording.clone(), gap, times, game: run.steps.game, cancelled: run.cancelled.clone() } });
                    }
                    None if run.left == Some(0) => break,
                    None => {
                        run.left = run.left.map(|left| left - 1);
                        run.next = 0;
                        run.at = Some(if run.steps.steps.iter().any(Step::opens) { now + OPENING_GAP } else { now });
                        continue;
                    }
                }
                run.next += 1;
            }
        }
        self.runs.retain(|run| run.at.is_none_or(|at| now < at || !run.is_last()));
        due
    }

    /// Takes the result of a step. Returns the problem to show, with the name of the macro and the number of the step.
    pub fn done(&mut self, number: u64, result: Result<(), String>, now: Instant) -> Option<String> {
        // Stopped in the meantime.
        let index = self.runs.iter().position(|run| run.number == number)?;
        let run = &mut self.runs[index];
        let problem = result.err().map(|message| format!("Makro „{}”, krok {}: {}", run.steps.name, run.next, message));
        if run.is_last() || (problem.is_some() && run.steps.on_error == OnError::Stop) { self.runs.remove(index); }
        else { run.at = Some(now + STEP_GAP); }
        problem
    }

    /// When `due` has to be called next.
    pub fn next_deadline(&self) -> Option<Instant> { self.runs.iter().filter_map(|run| run.at).min() }
}

/// Like `plan`, for an action inside a macro.
pub fn plan_step(action: &Action, level: Option<u8>) -> Result<Option<Task>, String> {
    let motion = match action.kind {
        ActionType::Volume | ActionType::AppVolume | ActionType::OtherVolume | ActionType::Microphone | ActionType::Brightness | ActionType::MonitorVolume | ActionType::ModuleBrightness | ActionType::ObsVolume | ActionType::HaLevel | ActionType::SpotifyVolume | ActionType::Camera | ActionType::StreamlabsVolume => Motion::Level { value: level.ok_or("Ustaw poziom.")?, change: 0 },
        // A macro inside a macro could run forever. The others belong to a control.
        ActionType::Macro | ActionType::Timer | ActionType::Stopwatch | ActionType::Pomodoro | ActionType::Weather | ActionType::Calendar | ActionType::WebValue | ActionType::ScriptValue | ActionType::Gauges | ActionType::Screen | ActionType::KeyFolder
            | ActionType::Windows | ActionType::PeekWindow | ActionType::ScreenPart | ActionType::Clips | ActionType::Crank | ActionType::Tabs | ActionType::TabTurn | ActionType::OtherSide | ActionType::KeepPlace => return Err("Ta akcja nie działa w makrze.".into()),
        kind if kind.is_continuous() => return Err("Ta akcja nie działa w makrze.".into()),
        _ => Motion::Once,
    };
    Ok(match plan(action, motion)? {
        // The next steps count on the window being there.
        Some(Task::Show { target, arguments, .. }) => Some(Task::Show { target, arguments, again: false }),
        task => task,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Adjust, VolumeTarget};

    const MS: Duration = Duration::from_millis(1);

    fn runner(options: &str) -> MacroRunner {
        let json = format!(r#"{{"m": {{"name": "Start", {options}, "steps": [
            {{"action": {{"type": "play"}}}}, {{"wait": 3000}}, {{"action": {{"type": "next"}}}}]}}}}"#);
        let mut runner = MacroRunner::default();
        runner.set_macros(serde_json::from_str(&json).unwrap());
        runner
    }
    const STRICT: &str = r#""onError": "stop", "repeat": "ignore""#;
    const LOOSE: &str = r#""onError": "continue", "repeat": "stop""#;

    struct Computer { muted: Option<bool> }
    impl crate::World for Computer {
        fn microphone_muted(&self) -> Option<bool> { self.muted }
        fn recording(&self) -> bool { false }
        fn streaming(&self) -> bool { true }
        fn running(&self, program: &str) -> Option<bool> { Some(program == "obs64.exe") }
        fn front(&self, _: &str) -> bool { false }
    }

    #[test]
    fn a_step_runs_only_when_its_condition_holds() {
        let json = r#"{"m": {"name": "W", "onError": "stop", "repeat": "stop", "times": 0, "steps": [
            {"action": {"type": "mute"}, "when": {"type": "microphoneMuted"}}, {"wait": 5000, "when": {"type": "recording"}}, {"action": {"type": "stop"}, "when": {"type": "running", "program": "obs64.exe"}}]}}"#;
        let run = |muted| {
            let mut runner = MacroRunner::default();
            runner.set_macros(serde_json::from_str(json).unwrap());
            let start = Instant::now();
            runner.start("m", None, start).unwrap();
            let mut found = Vec::new();
            for step in 0..8 {
                let now = start + MS * 60 * step;
                for due in runner.due(now, |condition| condition.holds(&Computer { muted })) {
                    found.extend(kinds(&[due.clone()]));
                    runner.done(due.run, Ok(()), now);
                }
            }
            found
        };
        assert_eq!(run(Some(true))[..3], [ActionType::Mute, ActionType::Stop, ActionType::Mute]);
        assert!(!run(Some(false)).contains(&ActionType::Mute) && run(None).contains(&ActionType::Stop));
        let step: Step = serde_json::from_str(r#"{"wait": 100, "when": {"type": "front"}}"#).unwrap();
        assert_eq!(step.problem().as_deref(), Some("Wybierz program w warunku."));
    }

    fn kinds(steps: &[DueStep]) -> Vec<ActionType> { steps.iter().map(|step| match &step.work { Work::Action { action, .. } => action.kind, Work::Play { .. } => panic!("not an action") }).collect() }

    #[test]
    fn steps_run_in_order_with_the_wait_between_them() {
        let (mut runner, start) = (runner(STRICT), Instant::now());
        runner.start("m", Some("button-1".into()), start).unwrap();
        let first = runner.due(start, |_| true);
        assert_eq!(kinds(&first), [ActionType::Play]);
        assert_eq!(first[0].control.as_deref(), Some("button-1"));
        // The next step waits for the result of a slow one.
        assert_eq!(runner.next_deadline(), None);
        assert!(runner.due(start + 9000 * MS, |_| true).is_empty());
        let end = start + 9000 * MS;
        assert_eq!(runner.done(first[0].run, Ok(()), end), None);
        let wait = end + STEP_GAP;
        assert!(runner.due(wait, |_| true).is_empty());
        assert_eq!(runner.next_deadline(), Some(wait + 3000 * MS));
        assert!(runner.due(wait + 2999 * MS, |_| true).is_empty());
        let last = runner.due(wait + 3000 * MS, |_| true);
        assert_eq!(kinds(&last), [ActionType::Next]);
        assert_eq!(runner.running(), ["m"]);
        runner.done(last[0].run, Ok(()), wait + 3000 * MS);
        assert!(runner.running().is_empty());
        assert_eq!(runner.next_deadline(), None);
    }

    #[test]
    fn a_failed_step_stops_the_macro_or_not() {
        for (options, goes_on) in [(STRICT, false), (LOOSE, true)] {
            let (mut runner, start) = (runner(options), Instant::now());
            runner.start("m", None, start).unwrap();
            let step = runner.due(start, |_| true).remove(0);
            assert_eq!(runner.done(step.run, Err("Brak pliku.".into()), start).as_deref(), Some("Makro „Start”, krok 1: Brak pliku."));
            assert_eq!(!runner.running().is_empty(), goes_on);
        }
    }

    #[test]
    fn another_press_never_starts_it_twice() {
        for (options, still_running) in [(STRICT, true), (LOOSE, false)] {
            let (mut runner, start) = (runner(options), Instant::now());
            runner.start("m", None, start).unwrap();
            let step = runner.due(start, |_| true).remove(0);
            runner.start("m", None, start).unwrap();
            assert_eq!(runner.running().len(), usize::from(still_running));
            assert!(runner.due(start, |_| true).is_empty());
            // A late result of a stopped macro must not reach a new run.
            if !still_running {
                runner.start("m", None, start).unwrap();
                assert_eq!(runner.done(step.run, Err("x".into()), start), None);
                assert_eq!(runner.due(start, |_| true).len(), 1);
            }
        }
    }

    #[test]
    fn a_macro_repeats_the_given_number_of_times_or_until_stopped() {
        for (times, expected) in [(1, 1), (3, 3), (0, 20)] {
            let mut runner = MacroRunner::default();
            let json = format!(r#"{{"m": {{"name": "x", "onError": "stop", "repeat": "ignore", "times": {times}, "steps": [{{"action": {{"type": "play"}}}}, {{"wait": 100}}]}}}}"#);
            runner.set_macros(serde_json::from_str(&json).unwrap());
            let mut now = Instant::now();
            runner.start("m", None, now).unwrap();
            let mut played = 0;
            while let Some(at) = runner.next_deadline().filter(|_| played < 20) {
                now = at;
                for step in runner.due(now, |_| true) { played += 1; runner.done(step.run, Ok(()), now); }
            }
            assert_eq!(played, expected);
            // Another press stops the endless one, although it is set to do nothing.
            if times == 0 { runner.start("m", None, now).unwrap(); }
            assert!(runner.running().is_empty());
        }
    }

    #[test]
    fn programs_are_not_opened_faster_than_once_a_second() {
        let (mut runner, start) = (MacroRunner::default(), Instant::now());
        runner.set_macros(serde_json::from_str(r#"{"m": {"name": "x", "onError": "stop", "repeat": "stop", "times": 0, "steps": [{"action": {"type": "app", "param": "a.exe"}}]}}"#).unwrap());
        runner.start("m", None, start).unwrap();
        let step = runner.due(start, |_| true).remove(0);
        runner.done(step.run, Ok(()), start);
        assert!(runner.due(start + STEP_GAP, |_| true).is_empty());
        assert_eq!(runner.next_deadline(), Some(start + STEP_GAP + OPENING_GAP));
    }

    #[test]
    fn a_recording_repeats_itself_and_ends_with_its_macro() {
        for (steps, given) in [(r#"[{"recording": [{"after": 0, "key": 65, "scan": 30}], "gap": 10}]"#, 4), (r#"[{"recording": [], "gap": null}, {"wait": 5}]"#, 1)] {
            let (mut runner, start) = (MacroRunner::default(), Instant::now());
            runner.set_macros(serde_json::from_str(&format!(r#"{{"m": {{"name": "x", "onError": "stop", "repeat": "stop", "times": 4, "steps": {steps}}}}}"#)).unwrap());
            runner.start("m", None, start).unwrap();
            let step = runner.due(start, |_| true).remove(0);
            let Work::Play { times, cancelled, .. } = step.work else { panic!("a recording was expected") };
            assert_eq!(times, given);
            assert!(!cancelled.load(Ordering::Relaxed));
            runner.start("m", None, start).unwrap();
            assert!(cancelled.load(Ordering::Relaxed));
        }
    }

    #[test]
    fn a_wait_at_the_end_finishes_and_a_removed_macro_stops() {
        let start = Instant::now();
        let mut runner = MacroRunner::default();
        let macros: HashMap<String, Macro> = serde_json::from_str(r#"{"m": {"name": "x", "onError": "stop", "repeat": "ignore", "steps": [{"wait": 10}]},
            "empty": {"name": "y", "onError": "stop", "repeat": "ignore", "steps": []}}"#).unwrap();
        runner.set_macros(macros.clone());
        runner.start("m", None, start).unwrap();
        assert!(runner.due(start, |_| true).is_empty());
        assert_eq!(runner.running(), ["m"]);
        assert!(runner.due(start + 10 * MS, |_| true).is_empty());
        assert!(runner.running().is_empty());
        assert!(runner.start("empty", None, start).is_err());
        assert!(runner.start("gone", None, start).is_err());

        runner.start("m", None, start).unwrap();
        runner.set_macros(macros);
        assert_eq!(runner.running(), ["m"]);
        runner.set_macros(HashMap::new());
        assert!(runner.running().is_empty());
    }

    #[test]
    fn a_step_sets_a_level_and_cannot_start_a_macro() {
        let action = |kind, param: &str| Action::new(kind, param);
        assert_eq!(plan_step(&action(ActionType::Volume, "Cały system"), Some(30)), Ok(Some(Task::Volume(VolumeTarget::System, Adjust::To(30)))));
        assert!(plan_step(&action(ActionType::Volume, "Cały system"), None).is_err());
        assert_eq!(plan_step(&action(ActionType::Play, ""), None), Ok(Some(Task::PlayPause)));
        assert_eq!(plan_step(&action(ActionType::Song, ""), None), Ok(Some(Task::PlayPause)));
        for kind in [ActionType::Macro, ActionType::Timer, ActionType::KeyFolder, ActionType::Scroll] { assert!(plan_step(&action(kind, "5"), Some(1)).is_err()); }
    }

    #[test]
    fn a_macro_that_puts_the_computer_to_sleep_has_one_round() {
        for kind in ["lock", "sleep"] {
            let mut runner = MacroRunner::default();
            runner.set_macros(serde_json::from_str(&format!(r#"{{"m": {{"name": "Noc", "onError": "stop", "repeat": "ignore", "times": 0, "steps": [{{"action": {{"type": "{kind}"}}}}]}}}}"#)).unwrap());
            let now = Instant::now();
            runner.start("m", None, now).unwrap();
            let run = runner.due(now, |_| true)[0].run;
            runner.done(run, Ok(()), now);
            assert!(runner.due(now + Duration::from_secs(60), |_| true).is_empty());
        }
    }

    #[test]
    fn brightness_in_a_macro_needs_a_level() {
        let action: Action = serde_json::from_str(r#"{"type": "brightness"}"#).unwrap();
        assert_eq!(plan_step(&action, Some(30)), Ok(Some(Task::Brightness(crate::Screens::All, Adjust::To(30)))));
        // The window lets the user choose a level for these as well.
        for (kind, param) in [(ActionType::HaLevel, "light.desk"), (ActionType::SpotifyVolume, ""), (ActionType::StreamlabsVolume, "Mic")] { assert!(matches!(plan_step(&Action::new(kind, param), Some(30)), Ok(Some(_)))); }
        assert!(plan_step(&action, None).is_err());
    }

    #[test]
    fn game_mode_of_a_macro_covers_every_step() {
        let steps = r#"[{"action":{"type":"keys","param":"W"}},{"recording":[{"after":0,"key":87,"scan":17}],"gap":null}]"#;
        for game in [false, true] {
            let text = format!(r#"{{"name":"M","steps":{steps},"onError":"stop","repeat":"ignore","game":{game}}}"#);
            let mut runner = MacroRunner::default();
            let mut now = Instant::now();
            runner.set_macros(HashMap::from([("m".into(), serde_json::from_str(&text).unwrap())]));
            runner.start("m", None, now).unwrap();
            let step = runner.due(now, |_| true).remove(0);
            let Work::Action { action, level } = step.work else { panic!("an action was expected") };
            let expected = if game { Task::GameShortcut(vec![0x57]) } else { Task::Shortcut(vec![0x57]) };
            assert_eq!(plan_step(&action, level), Ok(Some(expected)));
            runner.done(step.run, Ok(()), now);
            now += Duration::from_secs(1);
            let Work::Play { game: played, .. } = runner.due(now, |_| true).remove(0).work else { panic!("a recording was expected") };
            assert_eq!(played, game);
        }
    }
}
