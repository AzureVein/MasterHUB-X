//! Follows the volume that each knob controls, also when it is changed outside of the app.

use crate::actions::own_programs;
use crate::obs::Obs;
use crate::outputs::Outputs;
use action_engine::{plan, Bindings, Motion, ObsTask, Task};
use action_executor_windows as executor;
use std::collections::{BTreeMap, HashMap};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

/// Short enough for the light to follow a turning knob.
const CHECK_PAUSE: Duration = Duration::from_millis(120);

pub const KNOBS: [&str; 3] = ["knob-1", "knob-2", "knob-3"];

/// Percent of each control. `None` means that there is nothing to read, for example the program is closed.
type Levels = BTreeMap<String, Option<u8>>;

pub struct LevelWatcher {
    sender: Sender<BTreeMap<String, Task>>,
    levels: Mutex<Levels>,
}

impl LevelWatcher {
    pub fn start(app: AppHandle) -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || run(&app, &receiver));
        Self { sender, levels: Mutex::default() }
    }

    pub fn watch(&self, bindings: &HashMap<String, Bindings>) {
        if self.sender.send(sources(bindings)).is_err() { eprintln!("[LEVEL-THREAD-GONE]"); }
    }
}

/// Knobs that change a volume.
fn sources(bindings: &HashMap<String, Bindings>) -> BTreeMap<String, Task> {
    let own = own_programs(bindings, &[]);
    KNOBS.into_iter().filter_map(|knob| {
        let mut task = plan(bindings.get(knob)?.turn.as_ref()?, Motion::Level { value: 0, change: 0 }).ok()??;
        if let Task::OtherPrograms { except, .. } = &mut task { except.clone_from(&own); }
        matches!(task, Task::Volume(..) | Task::ProgramVolume(..) | Task::OtherPrograms { .. } | Task::Obs(ObsTask::Volume { .. })).then(|| (knob.to_string(), task))
    }).collect()
}

fn level(app: &AppHandle, task: &Task) -> Option<u8> {
    match task {
        Task::Obs(ObsTask::Volume { input, .. }) => app.state::<Obs>().level(input),
        _ => executor::level(task),
    }
}

fn run(app: &AppHandle, receiver: &Receiver<BTreeMap<String, Task>>) {
    executor::init_thread();
    let mut sources = BTreeMap::new();
    let mut known: Option<Levels> = None;
    loop {
        // Without volume knobs there is nothing to check.
        let message = if sources.is_empty() { receiver.recv().map_err(|_| RecvTimeoutError::Disconnected) } else { receiver.recv_timeout(CHECK_PAUSE) };
        match message {
            Ok(new) => sources = new,
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        let levels: Levels = sources.iter().map(|(control, task)| (control.clone(), level(app, task))).collect();
        if known.as_ref() == Some(&levels) { continue; }
        app.state::<Outputs>().set_knob_levels(KNOBS.map(|knob| levels.get(knob).copied().flatten()));
        *app.state::<LevelWatcher>().levels.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = levels.clone();
        let _ = app.emit("control-levels", &levels);
        known = Some(levels);
    }
}

/// For a window that opened after the last change.
#[tauri::command]
pub fn get_control_levels(watcher: State<'_, LevelWatcher>) -> Levels {
    watcher.levels.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_knobs_that_change_a_volume_are_watched() {
        let bindings = serde_json::from_str(r#"{
            "knob-1": {"turn": {"type": "volume", "param": "Cały system"}, "press": {"type": "play"}},
            "knob-2": {"turn": {"type": "obsVolume", "param": "Mikrofon"}},
            "knob-3": {"turn": {"type": "appVolume", "param": "C:\\Music\\Spotify.exe"}},
            "fader-1": {"turn": {"type": "volume"}},
            "dial": {"turn": {"type": "volume"}}
        }"#).unwrap();
        let sources = sources(&bindings);
        assert_eq!(sources.keys().collect::<Vec<_>>(), ["knob-1", "knob-2", "knob-3"]);
        assert!(matches!(&sources["knob-3"], Task::ProgramVolume(program, _) if program == "Spotify.exe"));
        let others = serde_json::from_str(r#"{"knob-1": {"turn": {"type": "otherVolume"}}, "fader-2": {"turn": {"type": "appVolume", "param": "Discord.exe"}}}"#).unwrap();
        assert!(matches!(&super::sources(&others)["knob-1"], Task::OtherPrograms { except, .. } if *except == ["discord.exe"]));
    }
}
