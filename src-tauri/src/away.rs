//! The action for when somebody comes in. What it has hidden and stopped is kept in a file, so that it can come back also after a restart.

use action_executor_windows::{self as executor, Away};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread;
use tauri::{AppHandle, Emitter, Manager, State};

pub struct AwaySwitch {
    sender: Sender<bool>,
    on: AtomicBool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AwayState { on: bool, microphone_muted: bool }

impl AwaySwitch {
    pub fn start(app: AppHandle) -> Self {
        let file = app.path().app_data_dir().map(|folder| folder.join("away.json")).ok();
        let left = file.as_deref().and_then(read);
        let on = left.is_some();
        let (sender, receiver) = mpsc::channel();
        // Its own thread, because players and windows need time.
        thread::spawn(move || run(&app, &receiver, file, left));
        Self { sender, on: AtomicBool::new(on) }
    }

    pub fn switch(&self) -> Result<(), String> {
        let on = !self.on.fetch_xor(true, Ordering::Relaxed);
        self.sender.send(on).map_err(|_| "Nie udało się ukryć okien.".into())
    }
}

fn read(file: &Path) -> Option<Away> { serde_json::from_slice::<Away>(&std::fs::read(file).ok()?).ok().filter(Away::is_going_on) }

fn run(app: &AppHandle, receiver: &Receiver<bool>, file: Option<PathBuf>, left: Option<Away>) {
    executor::init_thread();
    let mut away = left.unwrap_or_default();
    let keep = |away: &Away| {
        let Some(file) = &file else { return };
        let written = file.parent().map_or(Ok(()), std::fs::create_dir_all).and_then(|()| std::fs::write(file, serde_json::to_vec(away).unwrap_or_default()));
        if let Err(error) = written { eprintln!("[AWAY] {error}"); }
    };
    for on in receiver {
        // The key shows it at once.
        let _ = app.emit("away", AwayState { on, microphone_muted: false });
        if on { away = executor::go_away(keep); continue; }
        let microphone_muted = executor::come_back(&std::mem::take(&mut away));
        if let Some(file) = &file { let _ = std::fs::remove_file(file); }
        let _ = app.emit("away", AwayState { on, microphone_muted });
    }
}

#[tauri::command]
pub fn is_away(away: State<'_, AwaySwitch>) -> bool { away.on.load(Ordering::Relaxed) }
