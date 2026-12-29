//! Tells the lights how the music beats, for as long as one of them follows it.

use crate::outputs::Outputs;
use action_executor_windows as executor;
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::time::Duration;
use tauri::{AppHandle, Manager};

/// The knobs take 30 colors a second, and the faders 20.
const PAUSE: Duration = Duration::from_millis(33);

static WANTED: AtomicBool = AtomicBool::new(false);
static RUNNING: AtomicBool = AtomicBool::new(false);

pub fn follow(app: &AppHandle, on: bool) {
    WANTED.store(on, SeqCst);
    executor::hear_music(executor::Listener::Lights, on);
    if !on || RUNNING.swap(true, SeqCst) { return; }
    let app = app.clone();
    std::thread::spawn(move || loop {
        let mut told = None;
        while WANTED.load(SeqCst) {
            let pulse = (executor::music_pulse() * 100.0).round() as u8;
            if told != Some(pulse) { app.state::<Outputs>().send_once(&format!(r#"{{"kind":"sound","data":{{"pulse":{pulse}}}}}"#)); }
            told = Some(pulse);
            std::thread::sleep(PAUSE);
        }
        RUNNING.store(false, SeqCst);
        // Somebody may have asked again just now.
        if !WANTED.load(SeqCst) || RUNNING.swap(true, SeqCst) { return; }
    });
}

/// For the preview of the lights, from 0 to 1.
#[tauri::command]
pub fn get_music_pulse() -> f32 { executor::music_pulse() }
