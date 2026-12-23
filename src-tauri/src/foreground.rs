//! Tells the UI which program the user works with, so that it can choose a profile.

use action_executor_windows::{self as executor, Front};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

/// A program has to stay in front for two checks, so a window that only flashes changes nothing.
const CHECK_PAUSE: Duration = Duration::from_millis(200);

pub struct ProgramWatcher { sender: Sender<bool> }

impl ProgramWatcher {
    pub fn start(app: AppHandle) -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || run(&receiver, executor::front, |program| { let _ = app.emit("active-program", program); }));
        Self { sender }
    }
}

fn run(receiver: &Receiver<bool>, front: impl Fn() -> Front, tell: impl Fn(&str)) {
    let mut watching = false;
    let mut known = None;
    let mut candidate = None;
    loop {
        let message = if watching { receiver.recv_timeout(CHECK_PAUSE) } else { receiver.recv().map_err(|_| RecvTimeoutError::Disconnected) };
        match message {
            // The UI may have new rules, so it hears again about the program that is in front.
            Ok(on) => { watching = on; known = None; candidate = None; }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        if !watching { continue; }
        let program = match front() {
            Front::Program(program) => program,
            // The user may choose another profile here, so the way back to the same program counts again.
            Front::Own => { known = None; candidate = None; continue; }
            Front::Other => { candidate = None; continue; }
        };
        if known.as_ref() == Some(&program) { candidate = None; continue; }
        if candidate.as_ref() == Some(&program) { tell(&program); known = candidate.take(); } else { candidate = Some(program); }
    }
}

/// `active-program` comes with the file name each time another program is in front. Without any profile that needs it nothing is checked.
#[tauri::command]
pub fn watch_programs(watcher: State<'_, ProgramWatcher>, on: bool) {
    if watcher.sender.send(on).is_err() { eprintln!("[PROGRAM-THREAD-GONE]"); }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    fn told(seen: &[&str]) -> Vec<String> {
        let (sender, receiver) = mpsc::channel();
        sender.send(true).unwrap();
        let sender = RefCell::new(Some(sender));
        let mut left = seen.iter();
        let next = RefCell::new(move || left.next().copied());
        let told = RefCell::new(Vec::new());
        run(&receiver, || match next.borrow_mut()() {
            Some("own") => Front::Own,
            Some("") => Front::Other,
            Some(name) => Front::Program(name.into()),
            None => { sender.borrow_mut().take(); Front::Other }
        }, |program| told.borrow_mut().push(program.to_string()));
        told.into_inner()
    }

    #[test]
    fn only_a_program_that_stays_in_front_is_told() {
        assert_eq!(told(&["a", "a", "a", "b", "a", "", "a", "a", "b", "b"]), ["a", "b"]);
    }

    #[test]
    fn the_same_program_is_told_again_after_this_application() {
        assert_eq!(told(&["a", "a", "own", "own", "a", "a"]), ["a", "a"]);
    }
}
