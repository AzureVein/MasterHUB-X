//! Which sessions of Claude Code there are and what each of them does.

use serde::{Deserialize, Serialize};
use crate::others::Provider;
use serde_json::Value;
use std::collections::BTreeMap;

/// A session that says nothing for so long has ended without telling.
const FORGET_AFTER: u64 = 6 * 60 * 60 * 1000;

/// What a hook tells about its session. Prompts, answers and the contents of files are never a part of it.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Report {
    pub provider: Provider,
    pub session: String,
    pub event: String,
    /// The folder of the project.
    pub folder: String,
    /// The type of a notification.
    pub notice: Option<String>,
    pub tool: Option<String>,
    /// It comes from an agent that the session has started.
    pub agent: bool,
    /// The user has interrupted the tool.
    pub interrupted: bool,
    /// The process of Claude Code and when it started.
    pub process: Option<(u32, u64)>,
    /// It runs in a terminal, so a text can be written into it.
    pub terminal: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum State {
    /// Opened, and nothing asked yet.
    Ready,
    Working,
    /// It cannot go on without an answer.
    Asks,
    /// It has finished, so it is the turn of the user.
    Done,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Session {
    pub id: String,
    pub provider: Provider,
    /// Place on the list, from 0. It stays the same as long as the session lives.
    pub slot: usize,
    /// The name of the session, or of its project.
    pub project: String,
    /// The last part of the path of its folder. Titles of windows have it.
    #[serde(skip)]
    pub folder: String,
    pub state: State,
    /// What it asks about.
    pub tool: Option<String>,
    /// When the state began, in milliseconds.
    pub since: u64,
    /// The last event, in milliseconds. Zero when only the list of Claude Code has told about it.
    #[serde(skip)]
    heard: u64,
    /// The last sign that it is there.
    #[serde(skip)]
    seen: u64,
    #[serde(skip)]
    pub process: Option<(u32, u64)>,
    /// It runs in a terminal, so a prompt can be sent and the work can be interrupted.
    pub terminal: bool,
}

/// A session as Claude Code lists it in its own folder, one file for every process. The format is not documented, so anything may be missing.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Running {
    pub id: String,
    pub folder: String,
    /// Given by the user or by Claude.
    pub name: Option<String>,
    pub process: (u32, u64),
    pub terminal: bool,
    /// When the process started, in milliseconds.
    pub started: u64,
    /// Nothing when the file says something unknown.
    working: Option<bool>,
    since: u64,
    /// The user has already asked it for something.
    used: bool,
}

impl Running {
    pub fn read(file: &Value) -> Option<Self> {
        let text = |name: &str| file[name].as_str().filter(|text| !text.trim().is_empty());
        let started = file["startedAt"].as_u64().unwrap_or_default();
        Some(Self {
            id: text("sessionId")?.into(), folder: text("cwd")?.into(),
            // A derived name is only the folder with a number.
            name: text("name").filter(|_| file["nameSource"] != "derived").map(|name| name.trim().into()),
            process: (u32::try_from(file["pid"].as_u64()?).ok()?, text("procStart")?.parse().ok()?),
            terminal: file["entrypoint"] == "cli", started,
            working: match text("status") { Some("busy") => Some(true), Some("idle") => Some(false), _ => None },
            since: file["statusUpdatedAt"].as_u64().unwrap_or(started), used: file["promptedAt"].is_u64(),
        })
    }

    fn state(&self) -> State { match self.working { Some(true) => State::Working, Some(false) if self.used => State::Done, _ => State::Ready } }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum QuestionKind {
    /// To read files or to search.
    Permission,
    Choice,
    /// To run a command. All of it has to be read first.
    Command,
}

/// A question that can be answered on the modules.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Question {
    pub id: u64,
    pub provider: Provider,
    pub session: String,
    pub project: String,
    pub kind: QuestionKind,
    pub text: String,
    /// Empty for a permission, because its two answers are known.
    pub options: Vec<String>,
    /// When it came, in milliseconds.
    pub came: u64,
    /// When it goes back to the window of Claude, in milliseconds.
    pub until: u64,
}

#[derive(Debug, Default)]
pub struct Sessions(BTreeMap<String, Session>);

/// `C:\work\shop` -> `shop`
pub fn project_name(folder: &str) -> String {
    folder.trim_end_matches(['\\', '/']).rsplit(['\\', '/']).next().filter(|name| !name.is_empty()).unwrap_or("Claude").to_string()
}

/// A worktree of Claude has a made-up name, so the project above it is told.
fn shown_name(folder: &str) -> String {
    let path = folder.replace('/', "\\");
    project_name(path.split_once(r"\.claude\worktrees\").map_or(folder, |(project, _)| project))
}

impl Sessions {
    fn free_slot(&self) -> usize { (0..).find(|slot| self.0.values().all(|session| session.slot != *slot)).unwrap_or_default() }

    /// Learns about all sessions that run now, also those that have said nothing since this application started. True when the screens have to change.
    /// The events know more, so they decide about a session that has sent any. Only the end of the work is taken from here, because an interruption sends nothing.
    pub fn list_running(&mut self, mut running: Vec<Running>, now: u64) -> bool {
        running.sort_by_key(|session| session.started);
        let shown = |sessions: &Self| sessions.0.values().map(|session| (session.slot, session.id.clone(), session.project.clone(), session.state, session.tool.clone(), session.since, session.terminal)).collect::<Vec<_>>();
        let before = shown(self);
        // A conversation that starts anew stays in the same process.
        self.0.retain(|id, session| session.process.is_none_or(|process| running.iter().all(|one| one.process != process) || running.iter().any(|one| one.id == *id)));
        for one in running {
            let (slot, state) = (self.free_slot(), one.state());
            let name = one.name.clone().unwrap_or_else(|| shown_name(&one.folder));
            let session = self.0.entry(one.id.clone()).or_insert_with(|| Session { id: one.id.clone(), provider: Provider::Claude, slot, project: String::new(), folder: project_name(&one.folder), state, tool: None, since: one.since, heard: 0, seen: now, process: None, terminal: one.terminal });
            session.seen = now;
            session.project = name;
            // A hook only guesses its process from the ones that started it.
            (session.process, session.terminal) = (Some(one.process), one.terminal);
            let follows = session.heard == 0 && one.working.is_some();
            let ended = session.state == State::Working && one.working == Some(false) && one.since > session.heard;
            if (follows || ended) && session.state != state { (session.state, session.since, session.tool) = (state, one.since, None); }
        }
        before != shown(self)
    }

    /// True when something that the screens show has changed.
    pub fn report(&mut self, report: &Report, now: u64) -> bool {
        if report.session.is_empty() { return false; }
        let known = self.0.get(&report.session).map(|session| session.state);
        let state = match (report.event.as_str(), report.notice.as_deref()) {
            ("SessionEnd", _) => return self.0.remove(&report.session).is_some(),
            // It also comes after the conversation is compacted, in the middle of the work.
            ("SessionStart", _) => known.unwrap_or(State::Ready),
            ("PermissionRequest" | "PreToolUse", _) | ("Notification", Some("permission_prompt" | "agent_needs_input" | "elicitation_dialog")) => State::Asks,
            // Agents may work on after the session has finished. They only show that the question has been answered.
            ("PostToolUse" | "PostToolUseFailure", _) if report.agent && known != Some(State::Asks) => return self.hear(report, now),
            ("PostToolUseFailure", _) if report.interrupted => State::Ready,
            // Codex tells it by itself.
            ("Interrupt", _) => State::Ready,
            ("UserPromptSubmit" | "PostToolUse" | "PostToolUseFailure", _) => State::Working,
            // An error of the server or a limit ends the work too.
            ("Stop" | "StopFailure", _) | ("Notification", Some("idle_prompt")) => State::Done,
            _ => return self.hear(report, now),
        };
        let tool = report.tool.clone().filter(|_| state == State::Asks).or_else(|| self.0.get(&report.session).filter(|_| state == State::Asks).and_then(|session| session.tool.clone()));
        let slot = self.free_slot();
        let session = self.0.entry(report.session.clone()).or_insert_with(|| Session { id: report.session.clone(), provider: report.provider, slot, project: String::new(), folder: String::new(), state, tool: None, since: now, heard: now, seen: now, process: None, terminal: false });
        let project = if report.folder.is_empty() || !session.project.is_empty() { session.project.clone() } else { shown_name(&report.folder) };
        if session.folder.is_empty() && !report.folder.is_empty() { session.folder = project_name(&report.folder); }
        let changed = known != Some(state) || session.tool != tool || session.project != project;
        if known != Some(state) { session.since = now; }
        (session.state, session.tool, session.project, session.heard, session.seen) = (state, tool, project, now, now);
        if report.process.is_some() { (session.process, session.terminal) = (report.process, report.terminal); }
        changed
    }

    fn hear(&mut self, report: &Report, now: u64) -> bool {
        if let Some(session) = self.0.get_mut(&report.session) { (session.heard, session.seen) = (now, now); }
        false
    }

    /// The question was answered on the modules.
    pub fn answered(&mut self, id: &str, now: u64) {
        if let Some(session) = self.0.get_mut(id) { (session.state, session.tool, session.since, session.heard, session.seen) = (State::Working, None, now, now, now); }
    }

    /// Claude Code does not tell that the user has interrupted it.
    pub fn interrupted(&mut self, id: &str, now: u64) {
        if let Some(session) = self.0.get_mut(id).filter(|session| session.state == State::Working) { (session.state, session.since, session.heard, session.seen) = (State::Ready, now, now, now); }
    }

    /// The session in a terminal that has started working last.
    pub fn working(&self) -> Option<&Session> { self.0.values().filter(|session| session.terminal && session.state == State::Working).max_by_key(|session| session.since) }

    /// A closed terminal does not tell that the session has ended.
    pub fn tidy(&mut self, now: u64, runs: impl Fn(u32, u64) -> bool) -> bool {
        let before = self.0.len();
        self.0.retain(|_, session| now.saturating_sub(session.seen) < FORGET_AFTER && session.process.is_none_or(|(id, from)| runs(id, from)));
        before != self.0.len()
    }

    pub fn is_empty(&self) -> bool { self.0.is_empty() }
    /// Forgets the sessions of one provider.
    pub fn clear(&mut self, provider: Provider) { self.0.retain(|_, session| session.provider != provider); }

    /// By their places.
    pub fn list(&self) -> Vec<Session> {
        let mut all: Vec<Session> = self.0.values().cloned().collect();
        all.sort_by_key(|session| session.slot);
        all
    }

    /// The one that needs the user the most: a question first, then the one that waits the longest.
    pub fn urgent(&self) -> Option<&Session> {
        let rank = |state| match state { State::Asks => 0, State::Done => 1, State::Working => 2, State::Ready => 3 };
        self.0.values().min_by_key(|session| (rank(session.state), session.since))
    }

    pub fn at(&self, slot: usize) -> Option<&Session> { self.0.values().find(|session| session.slot == slot) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_last_working_terminal_is_interrupted() {
        let mut sessions = Sessions::default();
        for (id, terminal, now) in [("a", true, 1), ("b", true, 2), ("app", false, 3)] { sessions.report(&Report { process: Some((1, 1)), terminal, ..report(id, "UserPromptSubmit") }, now); }
        assert_eq!(sessions.working().unwrap().id, "b");
        sessions.interrupted("b", 4);
        assert_eq!((sessions.working().unwrap().id.as_str(), sessions.0["b"].state), ("a", State::Ready));
        // A tool that was running tells it as well, and later. Another failure means that Claude goes on.
        sessions.report(&Report { interrupted: true, ..report("b", "PostToolUseFailure") }, 5);
        assert_eq!(sessions.0["b"].state, State::Ready);
        sessions.report(&report("b", "PostToolUseFailure"), 6);
        assert_eq!(sessions.0["b"].state, State::Working);
    }

    fn report(session: &str, event: &str) -> Report { Report { session: session.into(), event: event.into(), folder: format!(r"C:\work\{session}"), ..Report::default() } }

    #[test]
    fn states_follow_the_events() {
        let mut sessions = Sessions::default();
        let state = |sessions: &Sessions| (sessions.list()[0].state, sessions.list()[0].since);
        assert!(sessions.report(&report("shop", "SessionStart"), 1));
        assert_eq!((state(&sessions), sessions.list()[0].project.as_str()), ((State::Ready, 1), "shop"));
        assert!(sessions.report(&report("shop", "UserPromptSubmit"), 2));
        assert!(!sessions.report(&report("shop", "PostToolUse"), 3), "nothing new to draw");
        assert_eq!(state(&sessions), (State::Working, 2));
        assert!(!sessions.report(&report("shop", "SessionStart"), 4), "compacting does not end the work");
        assert!(sessions.report(&Report { tool: Some("Bash".into()), ..report("shop", "PermissionRequest") }, 5));
        assert!(!sessions.report(&Report { notice: Some("permission_prompt".into()), ..report("shop", "Notification") }, 6), "the same question again");
        assert_eq!((state(&sessions), sessions.list()[0].tool.as_deref()), ((State::Asks, 5), Some("Bash")));
        assert!(sessions.report(&report("shop", "PostToolUse"), 7));
        assert!(sessions.report(&report("shop", "Stop"), 8));
        assert_eq!((state(&sessions), sessions.list()[0].tool.clone()), ((State::Done, 8), None));
        assert!(!sessions.report(&Report { notice: Some("auth_success".into()), ..report("shop", "Notification") }, 9));
        assert!(sessions.report(&report("shop", "SessionEnd"), 10) && sessions.is_empty());
        assert!(!sessions.report(&Report::default(), 11));
    }

    #[test]
    fn sessions_of_other_providers_stay_next_to_those_of_claude() {
        let mut sessions = Sessions::default();
        let codex = |event| Report { provider: Provider::Codex, process: Some((9, 9)), ..report("cart", event) };
        sessions.report(&codex("UserPromptSubmit"), 1);
        assert!(sessions.list_running(all(&[file("shop", 1, "busy", 2)]), 3), "the list of Claude does not take them away");
        assert_eq!(sessions.list().iter().map(|session| session.provider).collect::<Vec<_>>(), [Provider::Codex, Provider::Claude]);
        assert!(sessions.report(&codex("Interrupt"), 4) && sessions.list()[0].state == State::Ready);
        sessions.clear(Provider::Claude);
        assert_eq!(sessions.list().len(), 1);
    }

    #[test]
    fn agents_do_not_wake_a_finished_session() {
        let mut sessions = Sessions::default();
        let agent = |event| Report { agent: true, ..report("shop", event) };
        sessions.report(&report("shop", "Stop"), 1);
        assert!(!sessions.report(&agent("PostToolUse"), 2));
        assert_eq!(sessions.list()[0].state, State::Done);
        assert!(sessions.report(&agent("PermissionRequest"), 3) && sessions.report(&agent("PostToolUse"), 4));
        assert_eq!(sessions.list()[0].state, State::Working);
    }

    fn file(id: &str, process: u32, status: &str, since: u64) -> Value {
        serde_json::json!({ "pid": process, "sessionId": id, "cwd": format!(r"C:\work\{id}"), "startedAt": u64::from(process), "procStart": "7", "entrypoint": "claude-desktop", "status": status, "statusUpdatedAt": since, "promptedAt": 1 })
    }
    fn all(files: &[Value]) -> Vec<Running> { files.iter().filter_map(Running::read).collect() }

    #[test]
    fn sessions_that_say_nothing_are_known_from_the_list() {
        let mut sessions = Sessions::default();
        assert!(sessions.list_running(all(&[file("b", 2, "idle", 5), file("a", 1, "busy", 6), serde_json::json!({ "pid": 3 })]), 100));
        let told: Vec<_> = sessions.list().into_iter().map(|session| (session.slot, session.id, session.state, session.since)).collect();
        assert_eq!(told, [(0, "a".into(), State::Working, 6), (1, "b".into(), State::Done, 5)], "the oldest process has the first place");
        assert!(!sessions.list_running(all(&[file("b", 2, "idle", 5), file("a", 1, "busy", 6)]), 101), "nothing new to draw");
        assert!(sessions.list_running(all(&[file("b", 2, "busy", 7), file("a", 1, "busy", 6)]), 102) && sessions.0["b"].state == State::Working);
        // They are there as long as they are on the list, also after many hours.
        assert!(!sessions.tidy(102 + FORGET_AFTER - 1, |_, _| true));
        assert!(sessions.tidy(200, |id, from| (id, from) == (1, 7)) && sessions.list().len() == 1);
    }

    #[test]
    fn events_know_more_than_the_list() {
        let mut sessions = Sessions::default();
        sessions.report(&report("a", "PermissionRequest"), 50);
        assert!(!sessions.list_running(all(&[file("a", 1, "busy", 60)]), 70));
        assert_eq!((sessions.0["a"].state, sessions.0["a"].process), (State::Asks, Some((1, 7))));
        sessions.report(&report("a", "UserPromptSubmit"), 80);
        assert!(!sessions.list_running(all(&[file("a", 1, "idle", 60)]), 90), "the file has not been written yet");
        assert!(sessions.list_running(all(&[file("a", 1, "idle", 95)]), 96), "the user has interrupted it");
        assert_eq!((sessions.0["a"].state, sessions.0["a"].since), (State::Done, 95));
        // The same process with a new conversation.
        assert!(sessions.list_running(all(&[file("n", 1, "idle", 97)]), 98));
        assert_eq!(sessions.list().iter().map(|session| session.id.as_str()).collect::<Vec<_>>(), ["n"]);
    }

    #[test]
    fn names_say_which_session_it_is() {
        let name = |change: Value| { let mut one = file("shop", 1, "idle", 1); one.as_object_mut().unwrap().extend(change.as_object().unwrap().clone()); let mut sessions = Sessions::default(); sessions.list_running(all(&[one]), 2); (sessions.list()[0].project.clone(), sessions.list()[0].folder.clone()) };
        assert_eq!(name(serde_json::json!({})), ("shop".into(), "shop".into()));
        assert_eq!(name(serde_json::json!({ "name": "New design", "nameSource": "user" })), ("New design".into(), "shop".into()));
        assert_eq!(name(serde_json::json!({ "name": "shop-1", "nameSource": "derived" })), ("shop".into(), "shop".into()));
        assert_eq!(name(serde_json::json!({ "cwd": r"C:\work\shop\.claude\worktrees\calm-river-1" })), ("shop".into(), "calm-river-1".into()));
        assert_eq!(Running::read(&file("a", 1, "resting", 1)).unwrap().state(), State::Ready);
    }

    #[test]
    fn places_stay_and_are_used_again() {
        let mut sessions = Sessions::default();
        for (at, id) in ["a", "b", "c"].into_iter().enumerate() { sessions.report(&report(id, "UserPromptSubmit"), at as u64); }
        sessions.report(&report("b", "SessionEnd"), 5);
        assert_eq!(sessions.at(2).unwrap().project, "c");
        assert!(sessions.at(1).is_none());
        sessions.report(&report("d", "SessionStart"), 6);
        assert_eq!(sessions.at(1).unwrap().project, "d");
    }

    #[test]
    fn the_most_urgent_one_asks_or_has_waited_the_longest() {
        let mut sessions = Sessions::default();
        assert!(sessions.urgent().is_none());
        sessions.report(&report("a", "UserPromptSubmit"), 1);
        sessions.report(&report("b", "Stop"), 3);
        sessions.report(&report("c", "Stop"), 2);
        assert_eq!(sessions.urgent().unwrap().id, "c");
        sessions.report(&report("a", "PermissionRequest"), 9);
        assert_eq!(sessions.urgent().unwrap().id, "a");
        sessions.answered("a", 10);
        assert_eq!((sessions.urgent().unwrap().id.as_str(), sessions.at(0).unwrap().state), ("c", State::Working));
    }

    #[test]
    fn closed_and_silent_sessions_go_away() {
        let mut sessions = Sessions::default();
        sessions.report(&Report { process: Some((7, 70)), ..report("a", "SessionStart") }, 0);
        sessions.report(&report("b", "SessionStart"), 0);
        assert!(!sessions.tidy(1, |id, from| (id, from) == (7, 70)));
        assert!(sessions.tidy(1, |_, _| false));
        assert_eq!(sessions.list().len(), 1);
        assert!(sessions.tidy(FORGET_AFTER, |_, _| true) && sessions.is_empty());
        assert_eq!([project_name(r"C:\"), project_name(""), project_name("/home/a/b/")], ["C:", "Claude", "b"]);
    }
}
