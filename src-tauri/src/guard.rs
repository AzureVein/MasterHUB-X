//! Brings the application back after a failure.
//!
//! - A second small process (`--guard`) waits for the end of the application and starts it again when the end was a failure. Closing the
//!   application, ending it in Task Manager and the end of the session are not failures, and their exit codes tell them apart.
//! - Threads that nothing works without are `vital`: when one breaks, the whole application ends with a code of failure.
//! - The page in the window is loaded again when its process breaks. A page that has stopped answering ends the application in the same way.
//!
//! After three starts within ten minutes the last one is careful: it goes on with what still works, and is not started again.
//! The idea comes from `guard.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::journal;
use crate::report::CRASH;
use action_executor_windows as executor;
use executor::PageTrouble;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

const GUARD: &str = "--guard";
const CAREFUL: &str = "--careful";
/// Our own codes of failure: with the window open and without it.
const BROKEN_SEEN: i32 = 71;
const BROKEN: i32 = 70;
/// What Rust gives when the main thread breaks.
const PANIC: u32 = 101;
/// Ctrl + C, and programs that could not start because the session was ending.
const NO_FAILURE: [u32; 3] = [0xC000_013A, 0xC000_0142, 0xC000_026B];
const PAUSE: Duration = Duration::from_secs(2);
const LIMIT: usize = 3;
const WINDOW: Duration = Duration::from_secs(600);

/// Windows ends a program that has failed with a code from this range. Task Manager and installers choose other ones.
fn is_failure(code: u32) -> bool { [BROKEN as u32, BROKEN_SEEN as u32, PANIC].contains(&code) || (0xC000_0000..0xF000_0000).contains(&code) && !NO_FAILURE.contains(&code) }

/// Which start after a failure it is, from 1.
fn count(starts: &mut Vec<Instant>, now: Instant) -> usize {
    starts.retain(|start| now.duration_since(*start) < WINDOW);
    starts.push(now);
    starts.len()
}

fn argument_after(name: &str, place: usize) -> Option<String> { std::env::args().skip_while(|argument| argument != name).nth(place) }

/// The guard itself. Tells whether this process was started as one.
pub fn run() -> bool {
    let (Some(process), Some(folder)) = (argument_after(GUARD, 1), argument_after(GUARD, 2)) else { return false };
    let (Ok(mut process), Ok(program)) = (process.parse(), std::env::current_exe()) else { return true };
    let mut starts = Vec::new();
    while let Some(code) = executor::exit_code(process).filter(|code| is_failure(*code)) {
        journal::note(Path::new(&folder), &format!("{CRASH} exit={code:08x}"));
        thread::sleep(PAUSE);
        if executor::session_ends() { break; }
        let start = count(&mut starts, Instant::now());
        // After the careful one there is nothing more to try.
        if start > LIMIT { journal::note(Path::new(&folder), "[GUARD-GAVE-UP]"); break; }
        let mut again = Command::new(&program);
        again.arg(GUARDED).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        if code != BROKEN_SEEN as u32 { again.arg(crate::background::BACKGROUND_ARGUMENT); }
        if start == LIMIT { again.arg(CAREFUL); }
        match again.spawn() {
            Ok(child) => { process = child.id(); journal::note(Path::new(&folder), &format!("[GUARD-RESTART] {start} of {LIMIT}")); }
            Err(error) => { journal::note(Path::new(&folder), &format!("[GUARD-ERROR] {error}")); break; }
        }
    }
    true
}

/// Given to an application that already has a guard.
const GUARDED: &str = "--guarded";
fn has(argument: &str) -> bool { std::env::args().any(|own| own == argument) }

/// The guard works and is going to start the application again.
static WATCHED: AtomicBool = AtomicBool::new(false);

/// Starts the guard of this process. A build for development ends with its terminal, so it has none.
pub fn start(app: &AppHandle) {
    if cfg!(debug_assertions) { return; }
    if has(GUARDED) { return WATCHED.store(!has(CAREFUL), Ordering::Relaxed); }
    let started = std::env::current_exe().map_err(|error| error.to_string()).and_then(|program| {
        let folder = journal::log_folder(app.clone())?;
        Command::new(program).arg(GUARD).arg(std::process::id().to_string()).arg(folder).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|error| error.to_string())
    });
    match started { Ok(_) => WATCHED.store(true, Ordering::Relaxed), Err(error) => journal::write(app, &format!("[GUARD-ERROR] {error}")) }
}

/// Ends the application, so that the guard starts it again. Without a guard it goes on as it is.
fn give_up(app: &AppHandle, why: &str) {
    journal::write(app, &format!("{CRASH} {why}"));
    if !WATCHED.load(Ordering::Relaxed) { return; }
    // The question goes through the thread of the window, which may be the one that hangs.
    let (sender, answer) = std::sync::mpsc::channel();
    let asked = app.clone();
    thread::spawn(move || { let _ = sender.send(asked.get_webview_window("main").is_some_and(|window| window.is_visible().unwrap_or(false))); });
    std::process::exit(if answer.recv_timeout(Duration::from_secs(1)).unwrap_or(false) { BROKEN_SEEN } else { BROKEN });
}

/// For the thread of the window, which has to stay free to answer.
fn give_up_later(app: &AppHandle, why: &'static str) { let app = app.clone(); thread::spawn(move || give_up(&app, why)); }

/// A thread without which the keys, the screens or the automations would silently stop.
pub fn vital(app: &AppHandle, name: &'static str, work: impl FnOnce() + Send + 'static) {
    let app = app.clone();
    // The state behind a broken thread is not used again, because the application ends.
    thread::spawn(move || if catch_unwind(AssertUnwindSafe(work)).is_err() { give_up(&app, &format!("thread={name}")); });
}

/// How often the page is asked, and how many silent times in a row mean that it hangs.
const ASK_EVERY: Duration = Duration::from_secs(20);
const SILENT_LIMIT: u32 = 4;
/// The computer has slept meanwhile.
const LONG_PAUSE: Duration = Duration::from_secs(30);
static SILENT: AtomicU32 = AtomicU32::new(0);
/// A page that has not started yet is not asked, because the first start after signing in may take long.
static STARTED: AtomicBool = AtomicBool::new(false);

/// The answer of the page.
#[tauri::command]
pub fn page_works() { STARTED.store(true, Ordering::Relaxed); SILENT.store(0, Ordering::Relaxed); }

/// Whether the page hangs, after a pause of this length.
fn hangs(silent: u32, pause: Duration) -> bool { pause < LONG_PAUSE && silent >= SILENT_LIMIT }

pub fn watch_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    let handle = app.clone();
    let reloads = Mutex::new(Vec::new());
    let page = window.clone();
    let watched = window.with_webview(move |webview| {
        let (told, page) = (handle.clone(), page.clone());
        if let Err(error) = executor::watch_page(&webview.controller(), move |trouble| on_trouble(&told, &page, trouble, &reloads)) { journal::write(&handle, &format!("[GUARD-ERROR] {error}")); }
    });
    if let Err(error) = watched { journal::write(app, &format!("[GUARD-ERROR] {error}")); }
    let app = app.clone();
    thread::spawn(move || loop {
        let start = Instant::now();
        thread::sleep(ASK_EVERY);
        let pause = start.elapsed();
        if pause >= LONG_PAUSE { SILENT.store(0, Ordering::Relaxed); }
        if hangs(SILENT.load(Ordering::Relaxed), pause) {
            SILENT.store(0, Ordering::Relaxed);
            give_up(&app, "page=silent");
        }
        if STARTED.load(Ordering::Relaxed) { SILENT.fetch_add(1, Ordering::Relaxed); }
        let _ = app.emit("page-works", ());
    });
}

fn on_trouble(app: &AppHandle, page: &WebviewWindow, trouble: PageTrouble, reloads: &Mutex<Vec<Instant>>) {
    match trouble {
        PageTrouble::Helper => journal::write(app, "[WINDOW] A helper of the page has ended and comes back."),
        PageTrouble::Browser => give_up_later(app, "page=browser"),
        PageTrouble::Page => {
            if count(&mut reloads.lock().unwrap_or_else(|poisoned| poisoned.into_inner()), Instant::now()) > LIMIT { return give_up_later(app, "page=again"); }
            journal::write(app, &format!("{CRASH} page=ended"));
            STARTED.store(false, Ordering::Relaxed);
            SILENT.store(0, Ordering::Relaxed);
            if let Err(error) = page.reload() { journal::write(app, &format!("[GUARD-ERROR] {error}")); }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_failures_bring_the_application_back() {
        for code in [0xC000_0005, 0xC000_0409, 0xC000_00FD, 0xE06D_7363, 101, 70, 71] { assert!(is_failure(code), "{code:x}"); }
        // Closed, ended in Task Manager, ended by a script, Ctrl + C and signing out.
        for code in [0, 1, 0xFFFF_FFFF, 0xC000_013A, 0xC000_0142, 0x4001_0004] { assert!(!is_failure(code), "{code:x}"); }
    }

    #[test]
    fn old_failures_are_forgotten() {
        let (mut starts, now) = (Vec::new(), Instant::now());
        assert_eq!([0, 10, 20].map(|second| count(&mut starts, now + Duration::from_secs(second))), [1, 2, 3]);
        assert_eq!(count(&mut starts, now + Duration::from_secs(605)), 3);
        assert_eq!(count(&mut starts, now + Duration::from_secs(5000)), 1);
    }

    #[test]
    fn sleep_is_not_a_page_that_hangs() {
        assert!(!hangs(SILENT_LIMIT - 1, ASK_EVERY));
        assert!(hangs(SILENT_LIMIT, ASK_EVERY));
        assert!(!hangs(SILENT_LIMIT, Duration::from_secs(3600)));
    }
}
