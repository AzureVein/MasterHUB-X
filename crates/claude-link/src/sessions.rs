//! Which sessions of Claude Code there are and what each of them does.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// A session that says nothing for so long has ended without telling.
const FORGET_AFTER: u64 = 6 * 60 * 60 * 1000;

/// What a hook tells about its session. Prompts, answers and the contents of files are never a part of it.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Report {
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
    /// Place on the list, from 0. It stays the same as long as the session lives.
    pub slot: usize,
    pub project: String,
    pub state: State,
    /// What it asks about.
    pub tool: Option<String>,
    /// When the state began, in milliseconds.
    pub since: u64,
    #[serde(skip)]
    heard: u64,
    #[serde(skip)]
    pub process: Option<(u32, u64)>,
    /// It runs in a terminal, so a prompt can be sent and the work can be interrupted.
    pub terminal: bool,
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

impl Sessions {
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
            ("UserPromptSubmit" | "PostToolUse" | "PostToolUseFailure", _) => State::Working,
            ("Stop", _) | ("Notification", Some("idle_prompt")) => State::Done,
            _ => return self.hear(report, now),
        };
        let tool = report.tool.clone().filter(|_| state == State::Asks).or_else(|| self.0.get(&report.session).filter(|_| state == State::Asks).and_then(|session| session.tool.clone()));
        let slot = (0..).find(|slot| self.0.values().all(|session| session.slot != *slot)).unwrap_or_default();
        let session = self.0.entry(report.session.clone()).or_insert_with(|| Session { id: report.session.clone(), slot, project: String::new(), state, tool: None, since: now, heard: now, process: None, terminal: false });
        let project = if report.folder.is_empty() || !session.project.is_empty() { session.project.clone() } else { project_name(&report.folder) };
        let changed = known != Some(state) || session.tool != tool || session.project != project;
        if known != Some(state) { session.since = now; }
        (session.state, session.tool, session.project, session.heard) = (state, tool, project, now);
        if report.process.is_some() { (session.process, session.terminal) = (report.process, report.terminal); }
        changed
    }

    fn hear(&mut self, report: &Report, now: u64) -> bool {
        if let Some(session) = self.0.get_mut(&report.session) { session.heard = now; }
        false
    }

    /// The question was answered on the modules.
    pub fn answered(&mut self, id: &str, now: u64) {
        if let Some(session) = self.0.get_mut(id) { (session.state, session.tool, session.since, session.heard) = (State::Working, None, now, now); }
    }

    /// Claude Code does not tell that the user has interrupted it.
    pub fn interrupted(&mut self, id: &str, now: u64) {
        if let Some(session) = self.0.get_mut(id).filter(|session| session.state == State::Working) { (session.state, session.since, session.heard) = (State::Ready, now, now); }
    }

    /// The session in a terminal that has started working last.
    pub fn working(&self) -> Option<&Session> { self.0.values().filter(|session| session.terminal && session.state == State::Working).max_by_key(|session| session.since) }

    /// A closed terminal does not tell that the session has ended.
    pub fn tidy(&mut self, now: u64, runs: impl Fn(u32, u64) -> bool) -> bool {
        let before = self.0.len();
        self.0.retain(|_, session| now.saturating_sub(session.heard) < FORGET_AFTER && session.process.is_none_or(|(id, from)| runs(id, from)));
        before != self.0.len()
    }

    pub fn is_empty(&self) -> bool { self.0.is_empty() }
    pub fn clear(&mut self) { self.0.clear(); }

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
    fn agents_do_not_wake_a_finished_session() {
        let mut sessions = Sessions::default();
        let agent = |event| Report { agent: true, ..report("shop", event) };
        sessions.report(&report("shop", "Stop"), 1);
        assert!(!sessions.report(&agent("PostToolUse"), 2));
        assert_eq!(sessions.list()[0].state, State::Done);
        assert!(sessions.report(&agent("PermissionRequest"), 3) && sessions.report(&agent("PostToolUse"), 4));
        assert_eq!(sessions.list()[0].state, State::Working);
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
