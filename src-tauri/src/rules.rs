//! Watches what the rules of the user wait for. It works also when the window is hidden, and without any rule the thread sleeps.

use crate::actions::ActionRunner;
use crate::obs::Obs;
use action_engine::{Facts, ObsFacts, Outcome, Rule, RuleEngine};
use action_executor_windows::{self as executor, Front};
use obs_client::{Phase, Snapshot};
use serde::Serialize;
use std::collections::BTreeSet;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::time::{Duration, Instant};
use system_readings_windows::{local_time, Metric, Reader};
use tauri::{AppHandle, Emitter, Manager, State};

const FRONT_PAUSE: Duration = Duration::from_millis(200);
/// For the clock, the readings and the list of programs.
const PAUSE: Duration = Duration::from_secs(1);

enum Message { Setup(Vec<Rule>), Obs(ObsFacts) }

pub struct RuleWatcher { sender: Sender<Message> }

#[derive(Clone, Serialize)]
struct RuleProblem { id: String, message: String }

impl RuleWatcher {
    pub fn start(app: AppHandle) -> Self {
        let (sender, receiver) = mpsc::channel();
        crate::guard::vital(&app.clone(), "rules", move || run(&app, &receiver));
        Self { sender }
    }

    pub fn obs_changed(&self, state: &Snapshot) { self.send(Message::Obs(obs_facts(state))); }

    fn send(&self, message: Message) {
        if self.sender.send(message).is_err() { eprintln!("[RULE-THREAD-GONE]"); }
    }
}

fn obs_facts(state: &Snapshot) -> ObsFacts {
    ObsFacts {
        connected: (state.phase != Phase::Off).then_some(state.phase == Phase::Connected),
        recording: state.record.map(|output| output.active),
        paused: state.record.map(|output| output.active && output.paused),
        streaming: state.stream.map(|output| output.active),
        camera: state.virtual_camera,
        scene: state.scene.clone(),
        losing: (state.phase == Phase::Connected).then_some(state.losing),
    }
}

/// The names are shared with the UI. One that this version does not know is never read.
fn metric(name: &str) -> Option<Metric> { serde_json::from_value(name.into()).ok() }

fn run(app: &AppHandle, receiver: &Receiver<Message>) {
    let mut engine = RuleEngine::default();
    let mut facts = Facts::default();
    let mut reader = Reader::default();
    let mut needs = engine.needs();
    let mut metrics = BTreeSet::new();
    let mut next = Instant::now();
    loop {
        let slow = needs.running || needs.time || !metrics.is_empty();
        let wait = match (needs.front, slow) {
            (true, false) => Some(FRONT_PAUSE),
            (true, true) => Some(FRONT_PAUSE.min(next.saturating_duration_since(Instant::now()))),
            (false, true) => Some(next.saturating_duration_since(Instant::now())),
            // OBS tells about its changes by itself.
            (false, false) => None,
        };
        let message = match wait {
            Some(wait) => receiver.recv_timeout(wait),
            None => receiver.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        match message {
            Ok(Message::Setup(rules)) => {
                engine.set_rules(rules);
                needs = engine.needs();
                metrics = needs.metrics.iter().filter_map(|name| metric(name)).collect();
                // Anything that was not watched until now may be out of date.
                facts = Facts { obs: facts.obs, ..Facts::default() };
                next = Instant::now();
            }
            Ok(Message::Obs(obs)) => facts.obs = obs,
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        if engine.is_empty() { continue; }
        if needs.front {
            facts.front = match executor::front() {
                Front::Program(program) => Some(program),
                Front::Own => Some(String::new()),
                Front::Other => facts.front,
            };
        }
        let now = Instant::now();
        if slow && now >= next {
            next = now + PAUSE;
            if needs.time { facts.time = Some(local_time()); }
            if needs.running { facts.running = executor::running_programs(); }
            if !metrics.is_empty() {
                let readings = reader.read(&metrics, now);
                facts.readings = needs.metrics.iter().filter_map(|name| {
                    let reading = readings.get(&metric(name)?).copied().flatten()?;
                    Some((name.clone(), (reading.value, reading.of)))
                }).collect();
                let _ = app.emit("rule-readings", readings);
            }
        }
        for outcome in engine.check(&facts, Instant::now()) {
            match outcome {
                Outcome::Start { id, action, level } => {
                    println!("[RULE] {id} starts {:?}", action.kind);
                    app.state::<ActionRunner>().rule(id, action, level);
                }
                Outcome::Rests { id } => report(app, id, "Uruchamiała się zbyt często, więc odpoczywa przez minutę.".into()),
            }
        }
    }
}

pub fn report(app: &AppHandle, id: String, message: String) {
    eprintln!("[RULE-ERROR] {id}: {message}");
    let _ = app.emit("rule-problem", RuleProblem { id, message });
}

/// Only rules that are turned on and complete.
#[tauri::command]
pub fn set_rules(watcher: State<'_, RuleWatcher>, obs: State<'_, Obs>, rules: Vec<Rule>) {
    watcher.obs_changed(&obs.snapshot());
    watcher.send(Message::Setup(rules));
}

/// Performs the action of a rule now, without waiting for its event.
#[tauri::command]
pub fn try_rule(runner: State<'_, ActionRunner>, id: String, action: action_engine::Action, level: Option<u8>) { runner.rule(id, action, level); }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn metrics_have_the_names_of_the_ui() {
        assert_eq!(metric("cpuTemp"), Some(Metric::CpuTemp));
        assert_eq!(metric("diskFree"), Some(Metric::DiskFree));
        assert_eq!(metric("nothing"), None);
    }

    #[test]
    fn a_connection_that_is_turned_off_says_nothing() {
        assert_eq!(obs_facts(&Snapshot::default()), ObsFacts::default());
        let waiting = obs_facts(&Snapshot { phase: Phase::Waiting, ..Snapshot::default() });
        assert_eq!(waiting, ObsFacts { connected: Some(false), ..ObsFacts::default() });
    }
}
