//! Rules: an action started by something that happens in the computer. Only decides what starts; the caller watches the computer and performs the actions.

use crate::macros::plan_step;
use crate::{plan, Action, ActionType, Motion, Task};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::time::{Duration, Instant};

/// A window that only flashes is not a change of the program.
const FRONT_HOLD: Duration = Duration::from_millis(150);
/// A reading that jumps around the limit starts the action once and not again and again.
const READING_CALM: Duration = Duration::from_secs(10);
/// Two rules may start each other without an end, so a rule that starts this many times in a short time has to rest.
const MOST_STARTS: usize = 5;
const STARTS_WITHIN: Duration = Duration::from_secs(10);
const REST: Duration = Duration::from_secs(60);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProgramState { Front, NotFront, Started, Closed }

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ObsEvent { Connected, Disconnected, RecordStarted, RecordPaused, RecordStopped, StreamStarted, StreamStopped, CameraStarted, CameraStopped, Scene, Losing }

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum When {
    /// A file name in lower case.
    Program { program: String, state: ProgramState },
    /// Minutes from midnight. Monday is 1.
    Time { minute: u16, days: Vec<u8> },
    /// `share` compares the percent of the whole. The value has to stay over the limit for `seconds`.
    Reading { metric: String, #[serde(default)] share: bool, above: bool, limit: f64, seconds: u32 },
    Obs { event: ObsEvent, #[serde(default)] scene: Option<String> },
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Rule {
    pub id: String,
    pub when: When,
    pub action: Action,
    /// Percent for a volume or the brightness.
    #[serde(default)]
    pub level: Option<u8>,
}

/// `None` stands for everything that OBS has not said.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ObsFacts {
    pub connected: Option<bool>,
    pub recording: Option<bool>,
    pub paused: Option<bool>,
    pub streaming: Option<bool>,
    pub camera: Option<bool>,
    pub scene: Option<String>,
    /// Frames are being lost.
    pub losing: Option<bool>,
}

/// What is known about the computer now.
#[derive(Clone, Debug, Default)]
pub struct Facts {
    /// The program in front, in lower case. Empty for this application.
    pub front: Option<String>,
    /// File names of all programs, in lower case.
    pub running: Option<BTreeSet<String>>,
    /// Day of the week from Monday as 1, and minutes from midnight.
    pub time: Option<(u8, u16)>,
    /// The value and the whole that it is a part of.
    pub readings: BTreeMap<String, (f64, Option<f64>)>,
    pub obs: ObsFacts,
}

/// What has to be watched. Anything else would only use the processor.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Needs {
    pub front: bool,
    pub running: bool,
    pub time: bool,
    pub metrics: BTreeSet<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Outcome {
    Start { id: String, action: Action, level: Option<u8> },
    /// The rule starts too often and rests for a while.
    Rests { id: String },
}

impl When {
    /// Whether it is so now. `None` when it is not known.
    fn holds(&self, facts: &Facts) -> Option<bool> {
        match self {
            Self::Program { program, state } => match state {
                ProgramState::Front => facts.front.as_ref().map(|front| front == program),
                ProgramState::NotFront => facts.front.as_ref().map(|front| front != program),
                ProgramState::Started => facts.running.as_ref().map(|running| running.contains(program)),
                ProgramState::Closed => facts.running.as_ref().map(|running| !running.contains(program)),
            },
            Self::Time { minute, days } => facts.time.map(|(day, now)| now == *minute && days.contains(&day)),
            Self::Reading { metric, share, above, limit, .. } => {
                let (value, of) = facts.readings.get(metric).copied()?;
                let value = if *share { value / of.filter(|of| *of > 0.0)? * 100.0 } else { value };
                Some(if *above { value > *limit } else { value < *limit })
            }
            Self::Obs { event, scene } => {
                let obs = &facts.obs;
                let not = |value: Option<bool>| value.map(|value| !value);
                match event {
                    ObsEvent::Connected => obs.connected,
                    ObsEvent::Disconnected => not(obs.connected),
                    ObsEvent::RecordStarted => obs.recording,
                    ObsEvent::RecordPaused => obs.paused,
                    ObsEvent::RecordStopped => not(obs.recording),
                    ObsEvent::StreamStarted => obs.streaming,
                    ObsEvent::StreamStopped => not(obs.streaming),
                    ObsEvent::CameraStarted => obs.camera,
                    ObsEvent::CameraStopped => not(obs.camera),
                    ObsEvent::Losing => obs.losing,
                    ObsEvent::Scene => obs.scene.as_ref().map(|now| Some(now) == scene.as_ref()),
                }
            }
        }
    }

    /// How long it has to last before it counts, and how long it has to be over before it can count again.
    fn times(&self) -> (Duration, Duration) {
        match self {
            Self::Program { state: ProgramState::Front | ProgramState::NotFront, .. } => (FRONT_HOLD, FRONT_HOLD),
            Self::Reading { seconds, .. } => {
                let hold = Duration::from_secs(u64::from(*seconds));
                (hold, hold.max(READING_CALM))
            }
            _ => (Duration::ZERO, Duration::ZERO),
        }
    }
}

#[derive(Default)]
struct Watch {
    /// The last state that counts. `None` until something is known, because what was there before is not an event.
    known: Option<bool>,
    /// Since when it has been the other way round.
    since: Option<Instant>,
    starts: VecDeque<Instant>,
    rests_until: Option<Instant>,
}

impl Watch {
    /// Whether it has just begun to be so.
    fn begins(&mut self, holds: Option<bool>, (hold, calm): (Duration, Duration), now: Instant) -> bool {
        let Some(holds) = holds else { return false };
        let Some(known) = self.known else { self.known = Some(holds); return false };
        if holds == known { self.since = None; return false; }
        let since = *self.since.get_or_insert(now);
        if now.saturating_duration_since(since) < if holds { hold } else { calm } { return false; }
        self.known = Some(holds);
        self.since = None;
        holds
    }

    fn start(&mut self, rule: &Rule, now: Instant) -> Option<Outcome> {
        if self.rests_until.is_some_and(|until| now < until) { return None; }
        self.rests_until = None;
        self.starts.retain(|at| now.saturating_duration_since(*at) < STARTS_WITHIN);
        if self.starts.len() >= MOST_STARTS {
            self.starts.clear();
            self.rests_until = Some(now + REST);
            return Some(Outcome::Rests { id: rule.id.clone() });
        }
        self.starts.push_back(now);
        Some(Outcome::Start { id: rule.id.clone(), action: rule.action.clone(), level: rule.level })
    }
}

#[derive(Default)]
pub struct RuleEngine { rules: Vec<(Rule, Watch)> }

impl RuleEngine {
    /// A rule waits for the same thing as before, also when its action is different now.
    pub fn set_rules(&mut self, rules: Vec<Rule>) {
        let mut old: HashMap<String, (Rule, Watch)> = std::mem::take(&mut self.rules).into_iter().map(|item| (item.0.id.clone(), item)).collect();
        self.rules = rules.into_iter().map(|rule| {
            let watch = old.remove(&rule.id).filter(|(known, _)| known.when == rule.when).map(|(_, watch)| watch).unwrap_or_default();
            (rule, watch)
        }).collect();
    }

    pub fn is_empty(&self) -> bool { self.rules.is_empty() }

    pub fn needs(&self) -> Needs {
        let mut needs = Needs::default();
        for (rule, _) in &self.rules {
            match &rule.when {
                When::Program { state: ProgramState::Front | ProgramState::NotFront, .. } => needs.front = true,
                When::Program { .. } => needs.running = true,
                When::Time { .. } => needs.time = true,
                When::Reading { metric, .. } => { needs.metrics.insert(metric.clone()); }
                When::Obs { .. } => {}
            }
        }
        needs
    }

    /// Rules whose moment has just come.
    pub fn check(&mut self, facts: &Facts, now: Instant) -> Vec<Outcome> {
        self.rules.iter_mut().filter_map(|(rule, watch)| {
            if watch.begins(rule.when.holds(facts), rule.when.times(), now) { watch.start(rule, now) } else { None }
        }).collect()
    }
}

/// Like `plan`, for an action of a rule. A rule can also start a macro.
pub fn plan_rule(action: &Action, level: Option<u8>) -> Result<Option<Task>, String> {
    if action.kind == ActionType::Macro { plan(action, Motion::Once) } else { plan_step(action, level) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(id: &str, when: &str) -> Rule {
        serde_json::from_str(&format!(r#"{{"id":"{id}","when":{when},"action":{{"type":"play"}}}}"#)).unwrap()
    }

    /// One rule and a clock moved by hand.
    struct Bench { engine: RuleEngine, facts: Facts, now: Instant }

    impl Bench {
        fn new(when: &str) -> Self {
            let mut engine = RuleEngine::default();
            engine.set_rules(vec![rule("a", when)]);
            Self { engine, facts: Facts::default(), now: Instant::now() }
        }
        fn after(&mut self, ms: u64) -> usize {
            self.now += Duration::from_millis(ms);
            self.engine.check(&self.facts, self.now).len()
        }
        fn front(&mut self, program: &str) -> usize {
            self.facts.front = Some(program.into());
            self.after(200) + self.after(200)
        }
        fn reads(&mut self, value: f64) -> usize {
            self.facts.readings.insert("cpu".into(), (value, None));
            self.after(1000)
        }
    }

    #[test]
    fn a_program_counts_when_it_comes_to_the_front_and_not_when_it_was_there() {
        let mut bench = Bench::new(r#"{"type":"program","program":"obs64.exe","state":"front"}"#);
        assert_eq!(bench.after(0), 0, "nothing is known yet");
        assert_eq!(bench.front("obs64.exe"), 0, "it was there before the rule");
        assert_eq!(bench.front(""), 0);
        assert_eq!(bench.front("obs64.exe"), 1);
        assert_eq!(bench.front("obs64.exe"), 0);
        bench.facts.front = None;
        assert_eq!(bench.after(200) + bench.front("obs64.exe"), 0, "the taskbar changes nothing");
    }

    #[test]
    fn a_window_that_flashes_is_left_out() {
        let mut bench = Bench::new(r#"{"type":"program","program":"obs64.exe","state":"notFront"}"#);
        bench.front("obs64.exe");
        bench.facts.front = Some("other.exe".into());
        assert_eq!(bench.after(200), 0);
        assert_eq!(bench.front("obs64.exe"), 0);
        assert_eq!(bench.front("other.exe"), 1);
    }

    #[test]
    fn a_program_starts_and_closes() {
        let mut bench = Bench::new(r#"{"type":"program","program":"obs64.exe","state":"started"}"#);
        bench.engine.set_rules(vec![rule("a", r#"{"type":"program","program":"obs64.exe","state":"started"}"#), rule("b", r#"{"type":"program","program":"obs64.exe","state":"closed"}"#)]);
        bench.facts.running = Some(BTreeSet::new());
        assert_eq!(bench.after(1000), 0);
        bench.facts.running = Some(["obs64.exe".to_string()].into());
        assert!(matches!(&bench.engine.check(&bench.facts, bench.now)[..], [Outcome::Start { id, .. }] if id == "a"));
        bench.facts.running = Some(BTreeSet::new());
        assert!(matches!(&bench.engine.check(&bench.facts, bench.now)[..], [Outcome::Start { id, .. }] if id == "b"));
    }

    #[test]
    fn an_hour_comes_once_on_the_chosen_days() {
        let mut bench = Bench::new(r#"{"type":"time","minute":480,"days":[1,2]}"#);
        let mut at = |day, minute| { bench.facts.time = Some((day, minute)); bench.after(1000) };
        assert_eq!(at(1, 480), 0, "the application started in this minute");
        assert_eq!(at(1, 481) + at(2, 479), 0);
        assert_eq!(at(2, 480), 1);
        assert_eq!(at(2, 480), 0);
        assert_eq!(at(2, 481) + at(3, 479) + at(3, 480), 0, "not on Wednesday");
        assert_eq!(at(1, 479) + at(1, 500), 0, "the computer was asleep");
    }

    #[test]
    fn a_reading_has_to_last_and_starts_once() {
        let mut bench = Bench::new(r#"{"type":"reading","metric":"cpu","above":true,"limit":90,"seconds":3}"#);
        assert_eq!(bench.reads(50.0) + bench.reads(95.0) + bench.reads(95.0), 0);
        assert_eq!(bench.reads(50.0) + bench.reads(95.0) + bench.reads(96.0) + bench.reads(97.0), 0, "a short jump starts the count again");
        assert_eq!(bench.reads(95.0), 1);
        assert_eq!((0..8).map(|step| bench.reads(if step % 2 == 0 { 89.0 } else { 91.0 })).sum::<usize>(), 0, "it jumps around the limit");
        assert_eq!((0..11).map(|_| bench.reads(40.0)).sum::<usize>(), 0);
        assert_eq!((0..4).map(|_| bench.reads(95.0)).sum::<usize>(), 1);
    }

    #[test]
    fn an_unknown_reading_starts_nothing_and_is_not_an_end() {
        let mut bench = Bench::new(r#"{"type":"reading","metric":"cpu","above":false,"limit":20,"seconds":0}"#);
        assert_eq!(bench.after(1000) + bench.reads(50.0), 0);
        bench.facts.readings.clear();
        assert_eq!((0..20).map(|_| bench.after(1000)).sum::<usize>(), 0);
        assert_eq!(bench.reads(10.0), 1);
    }

    #[test]
    fn a_share_is_counted_from_the_whole() {
        let mut bench = Bench::new(r#"{"type":"reading","metric":"cpu","share":true,"above":true,"limit":90,"seconds":0}"#);
        let mut of = |value, of| { bench.facts.readings.insert("cpu".into(), (value, of)); bench.after(1000) };
        assert_eq!(of(8.0, Some(16.0)), 0);
        assert_eq!(of(95.0, None) + of(95.0, Some(0.0)), 0, "without the whole there is no percent");
        assert_eq!(of(15.0, Some(16.0)), 1);
    }

    #[test]
    fn obs_counts_only_when_it_changes() {
        let mut engine = RuleEngine::default();
        let events = [("start", "recordStarted"), ("stop", "recordStopped"), ("pause", "recordPaused"), ("on", "connected"), ("off", "disconnected")];
        let mut rules: Vec<_> = events.iter().map(|(id, event)| rule(id, &format!(r#"{{"type":"obs","event":"{event}"}}"#))).collect();
        rules.push(rule("scene", r#"{"type":"obs","event":"scene","scene":"Gra"}"#));
        engine.set_rules(rules);
        let now = Instant::now();
        let mut told = |connected, recording, paused, scene: Option<&str>| {
            let facts = Facts { obs: ObsFacts { connected: Some(connected), recording, paused, scene: scene.map(Into::into), ..ObsFacts::default() }, ..Facts::default() };
            engine.check(&facts, now).into_iter().map(|outcome| match outcome { Outcome::Start { id, .. } | Outcome::Rests { id } => id }).collect::<Vec<_>>()
        };
        assert!(told(false, None, None, None).is_empty());
        assert_eq!(told(true, None, None, None), ["on"]);
        assert!(told(true, Some(true), Some(false), Some("Gra")).is_empty(), "it was so before");
        assert_eq!(told(true, Some(true), Some(true), Some("Pulpit")), ["pause"]);
        assert_eq!(told(true, Some(false), Some(false), Some("Gra")), ["stop", "scene"]);
        assert_eq!(told(false, None, None, None), ["off"]);
        assert_eq!(told(true, Some(true), Some(false), Some("Gra")), ["start", "on"]);
    }

    #[test]
    fn rules_that_start_each_other_have_to_rest() {
        let mut bench = Bench::new(r#"{"type":"obs","event":"scene","scene":"A"}"#);
        let mut starts = 0;
        let mut rests = 0;
        for step in 0..400 {
            bench.facts.obs.scene = Some(if step % 2 == 0 { "B" } else { "A" }.into());
            bench.now += Duration::from_millis(100);
            for outcome in bench.engine.check(&bench.facts, bench.now) { if matches!(outcome, Outcome::Start { .. }) { starts += 1 } else { rests += 1 } }
        }
        assert_eq!((starts, rests), (5, 1));
        bench.now += REST;
        bench.facts.obs.scene = Some("B".into());
        assert_eq!(bench.after(0), 0);
        bench.facts.obs.scene = Some("A".into());
        assert_eq!(bench.after(0), 1);
    }

    #[test]
    fn another_action_keeps_the_state_and_another_event_starts_from_the_beginning() {
        let when = r#"{"type":"obs","event":"streamStarted"}"#;
        let mut bench = Bench::new(when);
        bench.facts.obs.streaming = Some(false);
        bench.after(0);
        bench.engine.set_rules(vec![Rule { level: Some(5), ..rule("a", when) }]);
        bench.facts.obs = ObsFacts { streaming: Some(true), camera: Some(true), ..ObsFacts::default() };
        assert_eq!(bench.after(0), 1);
        bench.engine.set_rules(vec![rule("a", r#"{"type":"obs","event":"cameraStarted"}"#)]);
        assert_eq!(bench.after(0), 0);
    }

    #[test]
    fn only_what_is_needed_is_watched() {
        let mut engine = RuleEngine::default();
        assert!(engine.is_empty() && engine.needs() == Needs::default());
        engine.set_rules(vec![rule("a", r#"{"type":"reading","metric":"ram","above":true,"limit":90,"seconds":0}"#), rule("b", r#"{"type":"time","minute":1,"days":[]}"#)]);
        assert_eq!(engine.needs(), Needs { time: true, metrics: ["ram".to_string()].into(), ..Needs::default() });
    }

    #[test]
    fn a_rule_can_start_a_macro_and_set_a_level() {
        let action = |json: &str| serde_json::from_str::<Action>(json).unwrap();
        assert_eq!(plan_rule(&action(r#"{"type":"macro","param":"m"}"#), None), Ok(Some(Task::RunMacro("m".into()))));
        assert!(plan_rule(&action(r#"{"type":"volume"}"#), Some(30)).unwrap().is_some());
        assert!(plan_rule(&action(r#"{"type":"volume"}"#), None).is_err());
        assert!(plan_rule(&action(r#"{"type":"timer","param":"5"}"#), None).is_err());
    }
}
