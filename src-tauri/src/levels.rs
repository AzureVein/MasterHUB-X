//! Follows the volume that each knob controls, also when it is changed outside of the app.

use crate::actions::{own_programs, ActionRunner};
use crate::catch::{Catch, LISTEN_PAUSE};
use crate::home::Home;
use crate::obs::Obs;
use crate::outputs::Outputs;
use crate::spotify::Spotify;
use crate::streamlabs::Streamlabs;
use action_engine::{plan, Action, Adjust, ActionType, Bindings, HomeTask, Motion, ObsTask, SpotifyTask, StreamlabsTask, Task};
use action_executor_windows as executor;
use std::collections::{BTreeMap, HashMap};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

/// Short enough for the light to follow a turning knob.
const CHECK_PAUSE: Duration = Duration::from_millis(120);

/// On one module.
const KNOBS: usize = 3;

/// Percent of each control. `None` means that there is nothing to read, for example the program is closed.
type Levels = BTreeMap<String, Option<u8>>;

/// The level of what a held key lends to the dial.
const LENT: &str = "dial-lent";

enum Message {
    Setup {
        sources: BTreeMap<String, Task>,
        /// Knobs that may take a program, and programs that have their own control.
        free: Vec<String>,
        taken: Vec<String>,
        modules: u8,
    },
    Lent(Option<Task>),
}

pub struct LevelWatcher {
    sender: Sender<Message>,
    levels: Mutex<Levels>,
}

impl LevelWatcher {
    pub fn start(app: AppHandle) -> Self {
        let (sender, receiver) = mpsc::channel();
        crate::guard::vital(&app.clone(), "levels", move || run(&app, &receiver));
        Self { sender, levels: Mutex::default() }
    }

    pub fn watch(&self, bindings: &HashMap<String, Bindings>, dial_menus: &HashMap<String, Vec<Action>>, free_knobs: bool, modules: u8) {
        let free = if free_knobs { free(bindings, modules) } else { Vec::new() };
        let mut taken = own_programs(bindings, dial_menus);
        // Sounds played by the actions are not a program to control.
        taken.extend(std::env::current_exe().ok().and_then(|file| Some(file.file_name()?.to_string_lossy().to_lowercase())));
        self.send(Message::Setup { sources: sources(bindings), free, taken, modules });
    }

    pub fn lent(&self, action: Option<&Action>) { self.send(Message::Lent(action.and_then(|action| plan(action, Motion::Level { value: 0, change: 0 }).ok()?))); }

    fn send(&self, message: Message) { if self.sender.send(message).is_err() { eprintln!("[LEVEL-THREAD-GONE]"); } }
}

/// Knobs that do nothing when they are turned.
fn free(bindings: &HashMap<String, Bindings>, modules: u8) -> Vec<String> {
    (1..=usize::from(modules) * KNOBS).map(|knob| format!("knob-{knob}")).filter(|knob| bindings.get(knob).is_none_or(|own| own.turn.is_none())).collect()
}

/// Knobs whose level is shown by their light: volumes, also of other programs, and levels in Home Assistant.
fn sources(bindings: &HashMap<String, Bindings>) -> BTreeMap<String, Task> {
    let own = own_programs(bindings, &HashMap::new());
    bindings.iter().filter(|(control, _)| control.starts_with("knob-")).filter_map(|(knob, actions)| {
        let mut task = plan(actions.turn.as_ref()?, Motion::Level { value: 0, change: 0 }).ok()??;
        if let Task::OtherPrograms { except, .. } = &mut task { except.clone_from(&own); }
        matches!(task, Task::Volume(..) | Task::ProgramVolume(..) | Task::OtherPrograms { .. } | Task::Obs(ObsTask::Volume { .. }) | Task::Home(HomeTask::Level { .. }) | Task::Spotify(SpotifyTask::Volume(_)) | Task::Streamlabs(StreamlabsTask::Volume { .. })).then(|| (knob.to_string(), task))
    }).collect()
}

fn level(app: &AppHandle, task: &Task) -> Option<u8> {
    match task {
        Task::Obs(ObsTask::Volume { input, .. }) => app.state::<Obs>().level(input),
        Task::Home(HomeTask::Level { entity, .. }) => app.state::<Home>().level(entity),
        Task::Spotify(SpotifyTask::Volume(_)) => app.state::<Spotify>().level(),
        Task::Streamlabs(StreamlabsTask::Volume { source, .. }) => app.state::<Streamlabs>().level(source),
        _ => executor::level(task),
    }
}

fn run(app: &AppHandle, receiver: &Receiver<Message>) {
    executor::init_thread();
    let (mut own, mut free, mut taken): (BTreeMap<String, Task>, Vec<String>, Vec<String>) = Default::default();
    let mut modules = 1;
    let mut lent = None;
    let mut catch = Catch::default();
    let mut next_listening = Instant::now();
    let mut known: Option<Levels> = None;
    loop {
        let caught = catch.caught();
        // Without volume knobs there is nothing to check.
        let message = if !own.is_empty() || !caught.is_empty() || lent.is_some() { receiver.recv_timeout(CHECK_PAUSE) }
            else if free.is_empty() { receiver.recv().map_err(|_| RecvTimeoutError::Disconnected) } else { receiver.recv_timeout(LISTEN_PAUSE) };
        match message {
            // A new window does not know the levels yet.
            Ok(Message::Setup { sources, free: knobs, taken: programs, modules: count }) => { (own, free, taken) = (sources, knobs, programs); modules = count; known = None; next_listening = Instant::now(); let _ = app.emit("knobs-caught", &caught); }
            Ok(Message::Lent(task)) => lent = task,
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        let now = Instant::now();
        if now >= next_listening && !(free.is_empty() && caught.is_empty()) {
            next_listening = now + LISTEN_PAUSE;
            let sounds = if free.is_empty() { Vec::new() } else { executor::heard() };
            if catch.hear(&sounds, &free, &taken, now) {
                app.state::<ActionRunner>().caught(catch.caught());
                let _ = app.emit("knobs-caught", catch.caught());
            }
        }
        let caught = catch.caught().into_iter().filter_map(|(knob, program)| Some((knob, plan(&Action::new(ActionType::AppVolume, &program), Motion::Level { value: 0, change: 0 }).ok()??)));
        let sources = own.iter().map(|(control, task)| (control.clone(), task.clone())).chain(caught).chain(lent.clone().map(|task| (LENT.to_string(), task)));
        let levels: Levels = sources.map(|(control, task)| (control, level(app, &task))).collect();
        if known.as_ref() == Some(&levels) { continue; }
        for module in 0..modules {
            app.state::<Outputs>().set_knob_levels(module, std::array::from_fn::<_, KNOBS, _>(|knob| levels.get(&format!("knob-{}", usize::from(module) * KNOBS + knob + 1)).copied().flatten()));
        }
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

/// Percent. Nothing when the program is closed.
#[tauri::command(async)]
pub fn read_program_level(program: String) -> Option<u8> {
    executor::init_thread();
    executor::level(&Task::ProgramVolume(program, Adjust::By(0)))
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
        assert!(free(&bindings, 1).is_empty());
        let others = serde_json::from_str(r#"{"knob-1": {"turn": {"type": "otherVolume"}}, "fader-2": {"turn": {"type": "appVolume", "param": "Discord.exe"}}}"#).unwrap();
        assert_eq!(free(&others, 1), ["knob-2", "knob-3"]);
        assert_eq!(free(&others, 2).len(), 5);
        assert!(matches!(&super::sources(&others)["knob-1"], Task::OtherPrograms { except, .. } if *except == ["discord.exe"]));
    }
}
