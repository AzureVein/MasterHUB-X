//! Macros: several actions started one after another. Only decides what starts when; the caller performs the steps.

use crate::{plan, Action, ActionType, Motion, Task};
use serde::Deserialize;
use std::collections::HashMap;
use std::time::{Duration, Instant};

/// Between two steps. Programs miss keys that come without any pause, and the UI needs a moment to change the profile.
const STEP_GAP: Duration = Duration::from_millis(50);
const LONGEST_WAIT_MS: u64 = 600_000;

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(untagged)]
pub enum Step {
    /// Milliseconds.
    Wait { wait: u64 },
    /// `level` is the percent that a volume is set to.
    Action { action: Action, #[serde(default)] level: Option<u8> },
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
}

/// A step to perform now. The caller has to answer with `MacroRunner::done`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DueStep {
    pub run: u64,
    pub control: Option<String>,
    pub action: Action,
    pub level: Option<u8>,
}

struct Run {
    number: u64,
    id: String,
    /// A copy, so that editing does not change a macro in progress.
    steps: Macro,
    control: Option<String>,
    next: usize,
    /// `None` while a step is being performed.
    at: Option<Instant>,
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
            if found.repeat == Repeat::Stop { self.stop(id); }
            return Ok(());
        }
        if found.steps.is_empty() { return Err("To makro nie ma jeszcze żadnego kroku.".into()); }
        self.started += 1;
        self.runs.push(Run { number: self.started, id: id.into(), steps: found.clone(), control, next: 0, at: Some(now) });
        Ok(())
    }

    pub fn stop(&mut self, id: &str) { self.runs.retain(|run| run.id != id); }

    pub fn running(&self) -> Vec<String> { self.runs.iter().map(|run| run.id.clone()).collect() }

    /// Steps whose time has come, at most one for each running macro.
    pub fn due(&mut self, now: Instant) -> Vec<DueStep> {
        let mut due = Vec::new();
        for run in &mut self.runs {
            while run.at.is_some_and(|at| now >= at) {
                match run.steps.steps.get(run.next) {
                    Some(Step::Wait { wait }) => run.at = Some(now + Duration::from_millis((*wait).min(LONGEST_WAIT_MS))),
                    Some(Step::Action { action, level }) => {
                        run.at = None;
                        due.push(DueStep { run: run.number, control: run.control.clone(), action: action.clone(), level: *level });
                    }
                    None => break,
                }
                run.next += 1;
            }
        }
        self.runs.retain(|run| run.at.is_none_or(|at| now < at || run.next < run.steps.steps.len()));
        due
    }

    /// Takes the result of a step. Returns the problem to show, with the name of the macro and the number of the step.
    pub fn done(&mut self, number: u64, result: Result<(), String>, now: Instant) -> Option<String> {
        // Stopped in the meantime.
        let index = self.runs.iter().position(|run| run.number == number)?;
        let run = &mut self.runs[index];
        let problem = result.err().map(|message| format!("Makro „{}”, krok {}: {}", run.steps.name, run.next, message));
        if run.next >= run.steps.steps.len() || (problem.is_some() && run.steps.on_error == OnError::Stop) { self.runs.remove(index); }
        else { run.at = Some(now + STEP_GAP); }
        problem
    }

    /// When `due` has to be called next.
    pub fn next_deadline(&self) -> Option<Instant> { self.runs.iter().filter_map(|run| run.at).min() }
}

/// Like `plan`, for an action inside a macro.
pub fn plan_step(action: &Action, level: Option<u8>) -> Result<Option<Task>, String> {
    let motion = match action.kind {
        ActionType::Volume | ActionType::AppVolume | ActionType::Microphone => Motion::Level { value: level.ok_or("Ustaw poziom głośności.")?, change: 0 },
        // A macro inside a macro could run forever. The others belong to a control.
        ActionType::Macro | ActionType::Timer | ActionType::Stopwatch | ActionType::Screen | ActionType::KeyFolder => return Err("Ta akcja nie działa w makrze.".into()),
        kind if kind.is_continuous() => return Err("Ta akcja nie działa w makrze.".into()),
        _ => Motion::Once,
    };
    plan(action, motion)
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

    fn kinds(steps: &[DueStep]) -> Vec<ActionType> { steps.iter().map(|step| step.action.kind).collect() }

    #[test]
    fn steps_run_in_order_with_the_wait_between_them() {
        let (mut runner, start) = (runner(STRICT), Instant::now());
        runner.start("m", Some("button-1".into()), start).unwrap();
        let first = runner.due(start);
        assert_eq!(kinds(&first), [ActionType::Play]);
        assert_eq!(first[0].control.as_deref(), Some("button-1"));
        // The next step waits for the result of a slow one.
        assert_eq!(runner.next_deadline(), None);
        assert!(runner.due(start + 9000 * MS).is_empty());
        let end = start + 9000 * MS;
        assert_eq!(runner.done(first[0].run, Ok(()), end), None);
        let wait = end + STEP_GAP;
        assert!(runner.due(wait).is_empty());
        assert_eq!(runner.next_deadline(), Some(wait + 3000 * MS));
        assert!(runner.due(wait + 2999 * MS).is_empty());
        let last = runner.due(wait + 3000 * MS);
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
            let step = runner.due(start).remove(0);
            assert_eq!(runner.done(step.run, Err("Brak pliku.".into()), start).as_deref(), Some("Makro „Start”, krok 1: Brak pliku."));
            assert_eq!(!runner.running().is_empty(), goes_on);
        }
    }

    #[test]
    fn another_press_never_starts_it_twice() {
        for (options, still_running) in [(STRICT, true), (LOOSE, false)] {
            let (mut runner, start) = (runner(options), Instant::now());
            runner.start("m", None, start).unwrap();
            let step = runner.due(start).remove(0);
            runner.start("m", None, start).unwrap();
            assert_eq!(runner.running().len(), usize::from(still_running));
            assert!(runner.due(start).is_empty());
            // A late result of a stopped macro must not reach a new run.
            if !still_running {
                runner.start("m", None, start).unwrap();
                assert_eq!(runner.done(step.run, Err("x".into()), start), None);
                assert_eq!(runner.due(start).len(), 1);
            }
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
        assert!(runner.due(start).is_empty());
        assert_eq!(runner.running(), ["m"]);
        assert!(runner.due(start + 10 * MS).is_empty());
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
        let action = |kind, param: &str| Action { kind, param: Some(param.into()) };
        assert_eq!(plan_step(&action(ActionType::Volume, "Cały system"), Some(30)), Ok(Some(Task::Volume(VolumeTarget::System, Adjust::To(30)))));
        assert!(plan_step(&action(ActionType::Volume, "Cały system"), None).is_err());
        assert_eq!(plan_step(&action(ActionType::Play, ""), None), Ok(Some(Task::PlayPause)));
        for kind in [ActionType::Macro, ActionType::Timer, ActionType::KeyFolder, ActionType::Scroll] { assert!(plan_step(&action(kind, "5"), Some(1)).is_err()); }
    }
}
