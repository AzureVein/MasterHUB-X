//! Drives the gauges, clocks and timers on the screens. The time comes from here and not from the window,
//! because Windows slows down the timers of a minimized window.

use action_executor_windows as executor;
use serde::Deserialize;
use std::collections::BTreeSet;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::thread;
use std::time::{Duration, Instant};
use system_readings_windows::{Metric, Reader, Readings};
use tauri::{AppHandle, Emitter, State};

const READING_PAUSE: Duration = Duration::from_secs(1);
/// Short enough for the seconds to change evenly.
const TICK: Duration = Duration::from_millis(250);

/// What the screens show now.
#[derive(Default, Deserialize)]
pub struct Watched {
    metrics: BTreeSet<Metric>,
    /// A clock or a running timer.
    ticks: bool,
}

pub struct DisplayClock {
    sender: Sender<Watched>,
}

impl DisplayClock {
    pub fn start(app: AppHandle) -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || run(&app, &receiver));
        Self { sender }
    }
}

fn run(app: &AppHandle, receiver: &Receiver<Watched>) {
    let mut watched = Watched::default();
    let mut reader = Reader::default();
    let mut next_reading = Instant::now();
    loop {
        let now = Instant::now();
        let wait = match (watched.metrics.is_empty(), watched.ticks) {
            (true, false) => None,
            (true, true) => Some(TICK),
            (false, false) => Some(next_reading.saturating_duration_since(now)),
            (false, true) => Some(TICK.min(next_reading.saturating_duration_since(now))),
        };
        let message = match wait {
            Some(wait) => receiver.recv_timeout(wait),
            // Nothing on the screens changes with time.
            None => receiver.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        match message {
            Ok(new) => {
                // The first reading of a new gauge should not wait.
                if new.metrics != watched.metrics { next_reading = Instant::now(); }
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
        if readings.is_some() || watched.ticks { let _ = app.emit("display-tick", readings); }
    }
}

#[tauri::command]
pub fn watch_displays(clock: State<'_, DisplayClock>, watched: Watched) {
    if clock.sender.send(watched).is_err() { eprintln!("[DISPLAY-THREAD-GONE]"); }
}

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
