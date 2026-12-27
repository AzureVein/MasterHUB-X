//! Repeats with the dial what was typed once. The keys stay in memory until the end.
//!
//! Based on `crank.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::actions::ActionRunner;
use action_engine::InputEvent;
use action_executor_windows as executor;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

/// The dial gets its own functions back this long after the last step.
const IDLE: Duration = Duration::from_secs(120);
/// A fast turn must not type long after it has ended.
const WAITING: i32 = 3;

#[derive(Default)]
enum Stage {
    #[default]
    Off,
    Recording { window: isize, recording: executor::Recording },
    Ready { steps: Sender<i32>, stopped: Arc<AtomicBool> },
}

#[derive(Clone, Copy, Default, PartialEq, Serialize)]
struct Shown { ready: bool, /** Rounds without the undone ones. */ done: i32, /** Another window is in front. */ elsewhere: bool }

#[derive(Default)]
struct Current { stage: Stage, /** Tells an old thread from the present one. */ run: u64, shown: Option<Shown> }

#[derive(Default)]
pub struct Crank(Mutex<Current>);

impl Crank {
    fn lock(&self) -> MutexGuard<'_, Current> { self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

    pub fn show(&self, app: &AppHandle) { let shown = self.lock().shown; let _ = app.emit("crank", shown); }

    /// Starts recording, ends it, or puts the crank away.
    pub fn press(&self, app: &AppHandle) -> Result<(), String> {
        let mut current = self.lock();
        match &current.stage {
            Stage::Off => {
                let window = executor::front_window().ok_or("Najpierw kliknij okno programu, w którym chcesz coś powtarzać.")?;
                current.run += 1;
                let (run, handle) = (current.run, app.clone());
                let recording = executor::Recording::start(|_| {}, move |events| handle.state::<Self>().recorded(&handle, run, &events))?;
                current.stage = Stage::Recording { window, recording };
                current.shown = Some(Shown::default());
            }
            Stage::Recording { recording, .. } => { recording.stop(); return Ok(()); }
            Stage::Ready { .. } => end(&mut current),
        }
        let _ = app.emit("crank", current.shown);
        Ok(())
    }

    fn recorded(&self, app: &AppHandle, run: u64, events: &[InputEvent]) {
        let mut current = self.lock();
        let Stage::Recording { window, .. } = &current.stage else { return };
        if current.run != run { return; }
        let window = *window;
        let round = executor::short_round(events);
        if round.is_empty() {
            end(&mut current);
            app.state::<ActionRunner>().failed("Nic nie zostało nagrane. Korba powtarza klawisze, a nie ruchy i kliknięcia myszy.".into());
        } else {
            let (steps, receiver) = mpsc::channel();
            let stopped = Arc::new(AtomicBool::new(false));
            current.stage = Stage::Ready { steps, stopped: stopped.clone() };
            current.shown = Some(Shown { ready: true, ..Shown::default() });
            let handle = app.clone();
            thread::spawn(move || turn(&handle, run, window, &round, &receiver, &stopped));
        }
        let _ = app.emit("crank", current.shown);
    }

    fn update(&self, app: &AppHandle, run: u64, change: impl FnOnce(&mut Shown)) {
        let mut current = self.lock();
        if current.run != run { return; }
        let before = current.shown;
        if let Some(shown) = &mut current.shown { change(shown); }
        if current.shown != before { let _ = app.emit("crank", current.shown); }
    }

    fn stop_run(&self, app: &AppHandle, run: Option<u64>) {
        let mut current = self.lock();
        if current.shown.is_none() || run.is_some_and(|run| run != current.run) { return; }
        end(&mut current);
        let _ = app.emit("crank", current.shown);
    }

    /// From any stage.
    pub fn stop(&self, app: &AppHandle) { self.stop_run(app, None); }
}

fn end(current: &mut Current) {
    current.run += 1;
    current.shown = None;
    match std::mem::take(&mut current.stage) {
        Stage::Off => {}
        Stage::Recording { recording, .. } => recording.stop(),
        Stage::Ready { stopped, .. } => stopped.store(true, Ordering::Relaxed),
    }
}

/// Steps that come during a round wait for its end. A turn back first takes away the waiting ones.
fn added(waiting: i32, step: i32) -> i32 { (waiting + step).clamp(-WAITING, WAITING) }

fn turn(app: &AppHandle, run: u64, window: isize, round: &[InputEvent], steps: &Receiver<i32>, stopped: &AtomicBool) {
    let crank = app.state::<Crank>();
    let mut waiting = 0;
    loop {
        if waiting == 0 {
            match steps.recv_timeout(IDLE) {
                Ok(step) => waiting = added(waiting, step),
                Err(RecvTimeoutError::Timeout) => { crank.stop_run(app, Some(run)); return; }
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
        while let Ok(step) = steps.try_recv() { waiting = added(waiting, step); }
        if stopped.load(Ordering::Relaxed) { return; }
        let step = waiting.signum();
        if step == 0 { continue; }
        let result = if step > 0 { executor::repeat_in(window, round, || stopped.load(Ordering::Relaxed)) } else { executor::undo_in(window) };
        match result {
            Ok(true) => { waiting -= step; crank.update(app, run, |shown| { shown.done += step; shown.elsewhere = false; }); }
            other => {
                waiting = 0;
                if let Err(message) = other { app.state::<ActionRunner>().failed(message); }
                crank.update(app, run, |shown| shown.elsewhere = true);
            }
        }
    }
}

#[tauri::command]
pub fn turn_crank(crank: State<'_, Crank>, steps: i32) { if let Stage::Ready { steps: sender, .. } = &crank.lock().stage { let _ = sender.send(steps); } }

#[tauri::command]
pub fn stop_crank(app: AppHandle, crank: State<'_, Crank>) { crank.stop(&app); }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_fast_turn_does_not_type_for_long() {
        assert_eq!((0..9).fold(0, |waiting, _| added(waiting, 1)), 3);
        assert_eq!([added(2, -1), added(0, -1), added(-3, -5)], [1, -1, -3]);
    }
}
