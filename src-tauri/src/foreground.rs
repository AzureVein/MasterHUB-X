//! Tells the UI which program the user works with, so that it can choose a profile.

use action_executor_windows::{self as executor, Front};
use serde::Serialize;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

/// A program has to stay in front for two checks, so a window that only flashes changes nothing.
const CHECK_PAUSE: Duration = Duration::from_millis(200);

/// What to watch. The titles matter only to profiles that wait for one.
#[derive(Clone, Copy, Default)]
struct Watched { on: bool, titles: bool }

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
struct Shown {
    program: String,
    title: String,
    /// The program was in front already and only its title has changed.
    retitled: bool,
}

pub struct ProgramWatcher { sender: Sender<Watched> }

impl ProgramWatcher {
    pub fn start(app: AppHandle) -> Self {
        let (sender, receiver) = mpsc::channel();
        crate::guard::vital(&app.clone(), "foreground", move || run(&receiver, executor::front_and_title, |shown| { let _ = app.emit("active-program", shown); }));
        Self { sender }
    }
}

fn run(receiver: &Receiver<Watched>, front: impl Fn() -> (Front, String), tell: impl Fn(&Shown)) {
    let mut watching = Watched::default();
    let mut known: Option<(String, String)> = None;
    let mut candidate: Option<(String, String)> = None;
    loop {
        let message = if watching.on { receiver.recv_timeout(CHECK_PAUSE) } else { receiver.recv().map_err(|_| RecvTimeoutError::Disconnected) };
        match message {
            // The UI may have new rules, so it hears again about the program that is in front.
            Ok(new) => { watching = new; known = None; candidate = None; }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        if !watching.on { continue; }
        let (front, title) = front();
        let program = match front {
            Front::Program(program) => program,
            // The user may choose another profile here, so the way back to the same program counts again.
            Front::Own => { known = None; candidate = None; continue; }
            Front::Other => { candidate = None; continue; }
        };
        let now = (program, if watching.titles { title } else { String::new() });
        if known.as_ref() == Some(&now) { candidate = None; continue; }
        let retitled = known.as_ref().is_some_and(|(program, _)| *program == now.0);
        // A new program counts also when its title still changes. A title has to stay the same.
        if candidate.as_ref().is_some_and(|before| before.0 == now.0 && (!retitled || before.1 == now.1)) {
            tell(&Shown { program: now.0.clone(), title: now.1.clone(), retitled });
            known = Some(now);
            candidate = None;
        } else { candidate = Some(now); }
    }
}

/// `active-program` comes each time another program is in front, and with `titles` also when its title changes. Without any profile that needs it nothing is checked.
#[tauri::command]
pub fn watch_programs(watcher: State<'_, ProgramWatcher>, on: bool, titles: bool) {
    if watcher.sender.send(Watched { on, titles }).is_err() { eprintln!("[PROGRAM-THREAD-GONE]"); }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    fn told(seen: &[&str]) -> Vec<String> { shown(seen, false).into_iter().map(|shown| shown.program).collect() }

    /// `program|title`
    fn shown(seen: &[&str], titles: bool) -> Vec<Shown> {
        let (sender, receiver) = mpsc::channel();
        sender.send(Watched { on: true, titles }).unwrap();
        let sender = RefCell::new(Some(sender));
        let mut left = seen.iter();
        let next = RefCell::new(move || left.next().copied());
        let told = RefCell::new(Vec::new());
        run(&receiver, || match next.borrow_mut()() {
            Some("own") => (Front::Own, String::new()),
            Some("") => (Front::Other, String::new()),
            Some(name) => { let (program, title) = name.split_once('|').unwrap_or((name, "")); (Front::Program(program.into()), title.into()) }
            None => { sender.borrow_mut().take(); (Front::Other, String::new()) }
        }, |shown| told.borrow_mut().push(shown.clone()));
        told.into_inner()
    }

    #[test]
    fn only_a_program_that_stays_in_front_is_told() {
        assert_eq!(told(&["a", "a", "a", "b", "a", "", "a", "a", "b", "b"]), ["a", "b"]);
    }

    #[test]
    fn a_title_is_told_only_when_something_waits_for_it() {
        let seen = ["web|Mail", "web|Mail", "web|YouTube", "web|YouTube", "web|YouTube", "web|1", "web|2", "web|3", "game|1", "game|2"];
        let told: Vec<_> = shown(&seen, true).into_iter().map(|shown| (shown.program, shown.title, shown.retitled)).collect();
        assert_eq!(told, [("web".into(), "Mail".into(), false), ("web".into(), "YouTube".into(), true), ("game".into(), "2".into(), false)]);
        assert_eq!(super::tests::told(&seen), ["web", "game"]);
    }

    #[test]
    fn the_same_program_is_told_again_after_this_application() {
        assert_eq!(told(&["a", "a", "own", "own", "a", "a"]), ["a", "a"]);
    }
}
