//! Drives the gauges, clocks and timers on the screens. The time comes from here and not from the window,
//! because Windows slows down the timers of a minimized window.

use action_executor_windows as executor;
use serde::Deserialize;
use std::collections::BTreeSet;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::time::{Duration, Instant};
use system_readings_windows::{Metric, Reader, Readings};
use tauri::{AppHandle, Emitter, State};

const READING_PAUSE: Duration = Duration::from_secs(1);
/// Short enough for the seconds to change evenly.
const TICK: Duration = Duration::from_millis(250);
/// For what changes with minutes.
const SLOW_TICK: Duration = Duration::from_secs(10);
const PROGRAMS_PAUSE: Duration = Duration::from_secs(2);
const FEED_LIMIT: usize = 8 * 1024 * 1024;

/// What the screens show now.
#[derive(Default, Deserialize)]
pub struct Watched {
    metrics: BTreeSet<Metric>,
    /// A clock or a running timer.
    ticks: bool,
    /// Something from the internet, for example a calendar.
    #[serde(default)]
    slow: bool,
    /// Commands of the programs whose keys tell whether they run.
    #[serde(default)]
    programs: BTreeSet<String>,
}

pub struct DisplayClock {
    sender: Sender<Watched>,
}

impl DisplayClock {
    pub fn start(app: AppHandle) -> Self {
        let (sender, receiver) = mpsc::channel();
        crate::guard::vital(&app.clone(), "displays", move || run(&app, &receiver));
        Self { sender }
    }
}

fn run(app: &AppHandle, receiver: &Receiver<Watched>) {
    let mut watched = Watched::default();
    let mut reader = Reader::default();
    let mut next_reading = Instant::now();
    let mut next_look = Instant::now();
    let mut next_slow = Instant::now();
    // Links are followed only once.
    let mut files: Vec<(String, String)> = Vec::new();
    let mut running: Option<Vec<String>> = None;
    loop {
        let now = Instant::now();
        let next = [
            watched.ticks.then_some(TICK), watched.slow.then_some(SLOW_TICK),
            (!watched.metrics.is_empty()).then(|| next_reading.saturating_duration_since(now)), (!files.is_empty()).then(|| next_look.saturating_duration_since(now)),
        ];
        let wait = next.into_iter().flatten().min();
        let message = match wait {
            Some(wait) => receiver.recv_timeout(wait),
            // Nothing on the screens changes with time.
            None => receiver.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        match message {
            Ok(new) => {
                // The first reading of a new gauge should not wait.
                if new.metrics != watched.metrics { next_reading = Instant::now(); }
                if new.programs != watched.programs {
                    files = new.programs.iter().filter_map(|command| Some((command.clone(), executor::command_file(command)?))).collect();
                    next_look = Instant::now();
                    running = None;
                }
                watched = new;
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        let now = Instant::now();
        let mut readings: Option<Readings> = None;
        if !watched.metrics.is_empty() && now >= next_reading {
            readings = Some(reader.read(&watched.metrics, now));
            next_reading = now + READING_PAUSE;
        }
        if !files.is_empty() && now >= next_look {
            next_look = now + PROGRAMS_PAUSE;
            if let Some(names) = executor::running_programs() {
                let new: Vec<String> = files.iter().filter(|(_, file)| names.contains(file)).map(|(command, _)| command.clone()).collect();
                if running.as_ref() != Some(&new) { let _ = app.emit("programs-running", &new); }
                running = Some(new);
            }
        }
        let slow = watched.slow && now >= next_slow;
        if slow { next_slow = now + SLOW_TICK; }
        if readings.is_some() || watched.ticks || slow { let _ = app.emit("display-tick", readings); }
    }
}

#[tauri::command]
pub fn watch_displays(clock: State<'_, DisplayClock>, watched: Watched) {
    if clock.sender.send(watched).is_err() { eprintln!("[DISPLAY-THREAD-GONE]"); }
}

/// The text at an address that the user has given, or from the weather service.
#[tauri::command(async)]
pub fn read_feed(address: String) -> Result<String, String> { executor::read_text(&address, FEED_LIMIT) }

/// What a command of the user writes. The window asks only for commands that the user has accepted on this computer.
#[tauri::command(async)]
pub fn read_command(command: String) -> Result<String, String> { executor::read_command(&command) }

/// The sound at the end of a timer.
#[tauri::command]
pub fn set_alarm(on: bool) {
    executor::set_alarm(on);
}

/// Fonts that the screens can use.
#[tauri::command(async)]
pub fn list_fonts() -> Vec<String> {
    system_readings_windows::fonts()
}
