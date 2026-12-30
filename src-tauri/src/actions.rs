//! Connects hardware events with the action engine. Works also when the window is minimized.

use crate::api::LocalApi;
use crate::away::AwaySwitch;
use crate::background::Labels;
use crate::levels::LevelWatcher;
use crate::masterhub_file;
use crate::home::Home;
use crate::obs::Obs;
use crate::claude::Claude;
use crate::crank::Crank;
use crate::desk::SHEET;
use crate::spotify::Spotify;
use crate::streamlabs::Streamlabs;
use crate::twitch::Twitch;
use crate::surroundings::Surroundings;
use crate::rules;
use crate::HardwareEventPayload;
use action_engine::{plan, plan_rule, plan_step, InputEvent, Action, Adjust, ActionType, Bindings, Engine, Input, Leave, Macro, MacroRunner, ObsTask, MenuState, Motion, Step, StreamlabsTask, Task, Timing, Trigger, TwitchTask, VolumeTarget, WindowRef, Work, World};
use action_executor_windows as executor;
use local_api::StartError;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

/// A moved fader repeats the same problem many times a second.
const SAME_ERROR_PAUSE: Duration = Duration::from_secs(5);

/// How often to look for a program whose fader was moved while it was closed.
const CLOSED_PROGRAM_CHECK: Duration = Duration::from_secs(2);

/// How long another program waits to hear whether its macro has started.
const MACRO_ANSWER: Duration = Duration::from_secs(2);

/// Time to change one's mind.
const LEAVING: Duration = Duration::from_secs(10);
/// With this variable the end of the countdown does nothing, so that it can be tested.
const NO_POWER: &str = "MASTERHUB_X_NO_POWER";

enum Message {
    Setup { bindings: HashMap<String, Bindings>, dial_menus: HashMap<String, Vec<Action>>, timing: Timing, macros: HashMap<String, Macro>, volume_popup: bool, lending: bool },
    Input(Input),
    /// Programs by the free knobs that have taken them.
    Caught(HashMap<String, String>),
    /// The dial shows something else than its own screen, for example a call.
    Guest(String, bool),
    CancelPresses,
    /// The computer stays on after all.
    Stay,
    Try(Action, Motion),
    Rule { id: String, action: Action, level: Option<u8> },
    /// For another program. Answers whether it has started, or `false` when it was already running.
    StartMacro { id: String, answer: Sender<Result<bool, String>> },
    StopMacro(String),
    StopMacros,
    /// The application is about to end.
    Quit,
    /// A slow action has not worked.
    Failed { control: Option<String>, message: String },
    /// A slow step of a macro has ended.
    StepDone { run: u64, control: Option<String>, result: Result<(), String> },
}

/// Hands work to the action thread. Sending never waits, so hardware reading is not slowed down.
pub struct ActionRunner {
    sender: Sender<Message>,
}

#[derive(Clone, Serialize)]
struct ActionError {
    /// Missing when the action was started from the app.
    control: Option<String>,
    message: String,
}

#[derive(Clone, Serialize)]
struct TimerPress {
    control: Option<String>,
    /// A control can have a timer on more than one gesture.
    action: Action,
    reset: bool,
}

impl ActionRunner {
    pub fn start(app: AppHandle) -> Self {
        let (sender, receiver) = mpsc::channel();
        crate::guard::vital(&app.clone(), "actions", move || run(&app, &receiver));
        Self { sender }
    }

    pub fn hardware_event(&self, event: &HardwareEventPayload) {
        if let Some(input) = to_input(event) { self.send(Message::Input(input)); }
    }

    /// Ends all macros and held actions, so that none leaves a key held down or the microphone open when the application quits.
    pub fn shut_down(&self) {
        self.send(Message::Quit);
        thread::sleep(Duration::from_millis(80));
    }

    /// Starts an action without a control.
    pub fn rule(&self, id: String, action: Action, level: Option<u8>) { self.send(Message::Rule { id, action, level }); }

    pub fn start_macro(&self, id: String) -> Result<bool, StartError> {
        let (answer, answered) = mpsc::channel();
        self.send(Message::StartMacro { id, answer });
        answered.recv_timeout(MACRO_ANSWER).map_err(|_| StartError::Unavailable)?.map_err(|_| StartError::NotReady)
    }

    pub fn stop_macro(&self, id: String) { self.send(Message::StopMacro(id)); }

    pub fn caught(&self, programs: HashMap<String, String>) { self.send(Message::Caught(programs)); }

    pub fn cancel_presses(&self) { self.send(Message::CancelPresses); }

    /// For a problem that comes on another thread.
    pub fn failed(&self, message: String) { self.send(Message::Failed { control: None, message }); }

    fn send(&self, message: Message) {
        if self.sender.send(message).is_err() { eprintln!("[ACTION-THREAD-GONE]"); }
    }
}

#[derive(Default)]
struct Session {
    macros: MacroRunner,
    stop_shortcut: Option<executor::StopShortcut>,
    last_error: Option<(String, Instant)>,
    /// Fader levels for programs that are closed now. They are set once the program plays again.
    closed_programs: HashMap<String, u8>,
    next_check: Option<Instant>,
    /// Started with the first change of the brightness.
    brightness: Option<executor::BrightnessControl>,
    seek: Option<executor::SeekControl>,
    camera: Option<executor::CameraControl>,
    /// The volume window of Windows is shown for the system volume.
    volume_popup: bool,
    popup: Option<executor::VolumePopup>,
    /// How and when the work with the computer ends.
    leaving: Option<(Leave, Instant)>,
    /// Programs with their own fader or knob, in lower case.
    own_programs: Vec<String>,
}

/// Programs whose volume has its own control.
pub fn own_programs(bindings: &HashMap<String, Bindings>, dial_menus: &HashMap<String, Vec<Action>>) -> Vec<String> {
    let mut programs: Vec<String> = bindings.values().filter_map(|own| own.turn.as_ref()).chain(dial_menus.values().flatten())
        .filter_map(|action| match plan(action, Motion::Level { value: 0, change: 0 }) { Ok(Some(Task::ProgramVolume(program, _))) => Some(program.to_lowercase()), _ => None }).collect();
    programs.sort();
    programs.dedup();
    programs
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Leaving { way: &'static str, left_ms: u64 }

impl Session {
    fn show_leaving(&self, app: &AppHandle) {
        let leaving = self.leaving.map(|(way, at)| Leaving {
            way: match way { Leave::TurnOff => "turnOff", Leave::Restart => "restart", Leave::SignOut => "signOut" },
            left_ms: at.saturating_duration_since(Instant::now()).as_millis() as u64,
        });
        let _ = app.emit("computer-leaves", leaving);
    }

    /// Any press of such a control stops a countdown that is going on.
    fn switch_leaving(&mut self, app: &AppHandle, way: Leave) {
        self.leaving = if self.leaving.is_some() { None } else { Some((way, Instant::now() + LEAVING)) };
        self.show_leaving(app);
    }

    fn check_leaving(&mut self, app: &AppHandle, now: Instant) {
        let Some((way, _)) = self.leaving.filter(|(_, at)| now >= *at) else { return };
        self.leaving = None;
        self.show_leaving(app);
        if std::env::var_os(NO_POWER).is_some() { println!("[LEAVE] {way:?} skipped"); return; }
        let app = app.clone();
        thread::spawn(move || if let Err(message) = executor::perform(&Task::Leave(way)) { app.state::<ActionRunner>().send(Message::Failed { control: None, message }); });
    }

    fn check_closed_programs(&mut self, now: Instant) {
        if self.next_check.is_none_or(|at| now < at) { return; }
        self.closed_programs.retain(|program, level| !matches!(executor::set_program_volume(program, Adjust::To(*level)), Ok(true)));
        self.next_check = (!self.closed_programs.is_empty()).then(|| now + CLOSED_PROGRAM_CHECK);
    }

    fn set_program_volume(&mut self, program: String, adjust: Adjust) -> Result<(), String> {
        let running = executor::set_program_volume(&program, adjust)?;
        match adjust {
            _ if running => { self.closed_programs.remove(&program); }
            Adjust::To(level) => {
                self.closed_programs.insert(program, level);
                self.next_check.get_or_insert_with(|| Instant::now() + CLOSED_PROGRAM_CHECK);
            }
            // The level of a closed program is unknown, so there is nothing to add to.
            Adjust::By(_) => {}
        }
        Ok(())
    }
}

fn run(app: &AppHandle, receiver: &Receiver<Message>) {
    executor::init_thread();
    let mut engine = Engine::default();
    let mut session = Session::default();
    let mut shown = BTreeMap::<String, MenuState>::new();
    let mut running = Vec::new();
    let mut switched = Vec::new();
    let mut lent = None;
    loop {
        let message = match engine.next_deadline().into_iter().chain(session.next_check).chain(session.leaving.map(|(_, at)| at)).chain(session.macros.next_deadline()).min() {
            Some(deadline) => receiver.recv_timeout(deadline.saturating_duration_since(Instant::now())),
            None => receiver.recv().map_err(|_| RecvTimeoutError::Disconnected),
        };
        let now = Instant::now();
        // A new window does not know the state yet.
        let mut refresh = false;
        // Holds first: a hold that is already due must not turn into a short press.
        let mut triggers = engine.due(now);
        session.check_closed_programs(now);
        match message {
            Ok(Message::Setup { bindings, dial_menus, timing, macros, volume_popup, lending }) => {
                session.own_programs = own_programs(&bindings, &dial_menus);
                session.volume_popup = volume_popup;
                engine.set_bindings(bindings);
                engine.set_menus(dial_menus);
                engine.set_timing(timing);
                engine.set_lending(lending);
                session.macros.set_macros(macros);
                refresh = true;
            }
            Ok(Message::Input(input)) => triggers.extend(engine.handle(input, now)),
            Ok(Message::Caught(programs)) => engine.set_caught(programs),
            Ok(Message::Guest(dial, here)) => engine.set_guest(&dial, here),
            Ok(Message::CancelPresses) => triggers.extend(engine.cancel_presses()),
            Ok(Message::Stay) => if session.leaving.take().is_some() { session.show_leaving(app); },
            Ok(Message::Try(action, motion)) => start(app, None, &action, motion, &mut session),
            Ok(Message::Rule { id, action, level }) => start_rule(app, id, &action, level, &mut session),
            Ok(Message::StartMacro { id, answer }) => {
                // Another press may stop a running macro, but a program has a separate command for it.
                let started = if session.macros.running().contains(&id) { Ok(false) } else { session.macros.start(&id, None, now).map(|()| true) };
                let _ = answer.send(started);
            }
            Ok(Message::StopMacro(id)) => session.macros.stop(&id),
            Ok(Message::StopMacros) => session.macros.stop_all(),
            Ok(Message::Quit) => { session.leaving = None; app.state::<Crank>().stop(app); session.macros.stop_all(); triggers.extend(engine.cancel_presses()); }
            Ok(Message::Failed { control, message }) => report_once(app, control, message, &mut session),
            Ok(Message::StepDone { run, control, result }) => finish_step(app, run, control, result, &mut session),
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        // After the message, so that a press in the last moment still counts.
        session.check_leaving(app, Instant::now());
        if refresh { session.show_leaving(app); app.state::<Crank>().show(app); }
        if refresh || engine.menu_states() != shown {
            shown = engine.menu_states();
            let _ = app.emit("dial-menus", &shown);
        }
        for guest in engine.take_guest_inputs() { let _ = app.emit("dial-guest", guest); }
        if refresh || engine.lent(now) != lent.as_ref() {
            lent = engine.lent(now).cloned();
            app.state::<LevelWatcher>().lent(lent.as_ref());
            let _ = app.emit("dial-lends", &lent);
        }
        for Trigger { control, action, motion } in triggers {
            start(app, Some(control), &action, motion, &mut session);
        }
        if refresh || engine.switched() != switched {
            switched = engine.switched().to_vec();
            let _ = app.emit("actions-switched", &switched);
        }
        for step in session.macros.due(Instant::now(), |condition| condition.holds(&Computer(app))) {
            let (action, level) = match step.work {
                Work::Action { action, level } => (action, level),
                Work::Play { events, gap, times, game, cancelled } => {
                    let app = app.clone();
                    thread::spawn(move || {
                        let result = executor::play(&events, gap, times, game, &cancelled);
                        app.state::<ActionRunner>().send(Message::StepDone { run: step.run, control: step.control, result });
                    });
                    continue;
                }
            };
            let result = plan_step(&action, level).map(|task| task.map_or(Some(Ok(())), |task| {
                let (run, control) = (step.run, step.control.clone());
                perform(app, &step.control, &action, task, &mut session, move |app, result| app.state::<ActionRunner>().send(Message::StepDone { run, control, result }))
            }));
            match result {
                Ok(None) => {}
                Ok(Some(result)) => finish_step(app, step.run, step.control, result, &mut session),
                Err(message) => finish_step(app, step.run, step.control, Err(message), &mut session),
            }
        }
        if refresh || session.macros.running() != running {
            running = session.macros.running();
            // Taken from other programs only as long as it is needed.
            if running.is_empty() { session.stop_shortcut = None; } else if session.stop_shortcut.is_none() {
                let app = app.clone();
                session.stop_shortcut = executor::StopShortcut::listen(move || app.state::<ActionRunner>().send(Message::StopMacros))
                    .map_err(|error| eprintln!("[STOP-SHORTCUT] {error}")).ok();
            }
            app.state::<LocalApi>().set_running(&running);
            let _ = app.emit("macros-running", &running);
        }
    }
}

/// What conditions of macros ask about.
struct Computer<'a>(&'a AppHandle);

impl World for Computer<'_> {
    fn microphone_muted(&self) -> Option<bool> { executor::microphone_muted() }
    fn recording(&self) -> bool { self.0.state::<Obs>().snapshot().record.is_some_and(|output| output.active) }
    fn streaming(&self) -> bool { self.0.state::<Obs>().snapshot().stream.is_some_and(|output| output.active) }
    fn running(&self, program: &str) -> Option<bool> { executor::running_programs().map(|programs| programs.contains(&program.to_lowercase())) }
    fn front(&self, program: &str) -> bool { matches!(executor::front(), executor::Front::Program(front) if front.eq_ignore_ascii_case(program)) }
}

/// Turning a knob clockwise scrolls down, but moving a roller up has to scroll up.
fn natural_motion(control: Option<&str>, action: &Action, motion: Motion) -> Motion {
    match motion {
        Motion::Steps(steps) if action.kind == ActionType::Scroll && control.is_some_and(|name| name.starts_with("roller-")) => Motion::Steps(-steps),
        other => other,
    }
}

/// What the window should do with a switch. Null means the other way than now.
fn wanted(on: action_engine::Switch) -> Option<bool> {
    match on { action_engine::Switch::On => Some(true), action_engine::Switch::Off => Some(false), action_engine::Switch::Toggle => None }
}

fn tell_clip(app: &AppHandle, control: &Option<String>, state: &str) { let _ = app.emit("action-clip", (control, state)); }

/// Returns nothing when the task takes long. Its result then goes to `later`, on another thread.
fn perform(app: &AppHandle, control: &Option<String>, action: &Action, task: Task, session: &mut Session, later: impl FnOnce(&AppHandle, Result<(), String>) + Send + 'static) -> Option<Result<(), String>> {
    Some(match task {
        Task::RunMacro(id) => session.macros.start(&id, control.clone(), Instant::now()),
        Task::SwitchProfile(id) => {
            println!("[ACTION] control={control:?} switch profile");
            app.emit("action-switch-profile", (id, control)).map_err(|error| error.to_string())
        }
        Task::Timer { reset } => app.emit("action-timer", TimerPress { control: control.clone(), action: action.clone(), reset }).map_err(|error| error.to_string()),
        Task::ModuleBrightness { screens, lights, adjust } => {
            let (by, to) = match adjust { Adjust::By(points) => (Some(points), None), Adjust::To(level) => (None, Some(level)) };
            app.emit("action-module-brightness", serde_json::json!({ "screens": screens, "lights": lights, "by": by, "to": to })).map_err(|error| error.to_string())
        }
        Task::AutoProfiles(on) => app.emit("action-auto-profiles", wanted(on)).map_err(|error| error.to_string()),
        Task::NightMode(on) => app.emit("action-night-mode", wanted(on)).map_err(|error| error.to_string()),
        Task::ModuleLight(change) => app.emit("action-module-light", change).map_err(|error| error.to_string()),
        Task::Leave(way) => { session.switch_leaving(app, way); Ok(()) }
        Task::Assistant { provider, adjust } => {
            let (by, to) = match adjust { Some(Adjust::By(steps)) => (Some(steps), None), Some(Adjust::To(level)) => (None, Some(level)), None => (None, None) };
            if adjust.is_none() { crate::background::show(app); }
            app.emit("action-assistant", serde_json::json!({ "provider": provider, "by": by, "to": to })).map_err(|error| error.to_string())
        }
        Task::OpenSheet(sheet) => app.emit(SHEET, (Some(sheet), control)).map_err(|error| error.to_string()),
        Task::Feed => app.emit("action-feed", action).map_err(|error| error.to_string()),
        Task::PinClip(_) => { let result = executor::perform(&task); crate::desk::publish_clips(app); result }
        Task::BrowseTabs(adjust) => {
            let (by, to) = match adjust { Adjust::By(steps) => (Some(steps), None), Adjust::To(level) => (None, Some(level)) };
            app.emit("action-tabs", serde_json::json!({ "by": by, "to": to })).map_err(|error| error.to_string())
        }
        Task::OtherSide => match control {
            Some(control) => app.emit("action-other-side", control).map_err(|error| error.to_string()),
            None => Err("Ta funkcja działa tylko na przycisku.".into()),
        },
        Task::KeepPlace => {
            let (app, control) = (app.clone(), control.clone());
            // The browser may need a moment to answer.
            thread::spawn(move || {
                executor::init_thread();
                let result = executor::place_in_front().and_then(|place| app.emit("action-keep-place", (control, place)).map_err(|error| error.to_string()));
                later(&app, result);
            });
            return None;
        }
        Task::SaveClip { .. } => {
            let (app, control) = (app.clone(), control.clone());
            thread::spawn(move || {
                tell_clip(&app, &control, "saving");
                let result = executor::perform(&task);
                tell_clip(&app, &control, if result.is_ok() { "saved" } else { "failed" });
                later(&app, result);
            });
            return None;
        }
        Task::Obs(ObsTask::SaveReplay) => {
            let (app, control) = (app.clone(), control.clone());
            tell_clip(&app, &control, "saving");
            app.clone().state::<Obs>().save_replay(move |result| {
                tell_clip(&app, &control, if result.is_ok() { "saved" } else { "failed" });
                later(&app, result);
            });
            return None;
        }
        Task::Crank => app.state::<Crank>().press(app),
        Task::Away => app.state::<AwaySwitch>().switch(),
        Task::Playlists(adjust) => {
            let (by, to) = match adjust { Some(Adjust::By(steps)) => (Some(steps), None), Some(Adjust::To(level)) => (None, Some(level)), None => (None, None) };
            app.emit("action-playlists", serde_json::json!({ "by": by, "to": to })).map_err(|error| error.to_string())
        }
        Task::Claude(task) => {
            // Showing a window takes a moment.
            let app = app.clone();
            thread::spawn(move || { let result = app.state::<Claude>().perform(task); later(&app, result); });
            return None;
        }
        Task::Prompts(text) => app.emit("action-prompts", text).map_err(|error| error.to_string()),
        Task::OpenPage { page, start } => {
            let opened = app.emit("action-open-page", (page, control)).map_err(|error| error.to_string());
            if let (Ok(()), Some(start)) = (&opened, start) {
                // The page is there at once, and the program may take seconds.
                let app = app.clone();
                thread::spawn(move || later(&app, executor::perform(&start)));
                return None;
            }
            opened
        }
        Task::ProgramVolume(program, adjust) => session.set_program_volume(program, adjust),
        Task::OtherPrograms { adjust, .. } => executor::set_other_volume(&session.own_programs, adjust),
        Task::Volume(VolumeTarget::System, adjust) if session.volume_popup => session.popup.get_or_insert_with(executor::VolumePopup::start).set(adjust),
        Task::NextTurn => match control {
            Some(control) => app.emit("action-next-turn", control).map_err(|error| error.to_string()),
            None => Err("Ta funkcja działa tylko na pokrętle.".into()),
        },
        task @ (Task::Brightness(..) | Task::MonitorVolume(..)) => {
            let (dial, screens, adjust) = match task { Task::MonitorVolume(screens, adjust) => (executor::ScreenDial::Volume, screens, adjust), Task::Brightness(screens, adjust) => (executor::ScreenDial::Brightness, screens, adjust), _ => return None };
            let app = app.clone();
            session.brightness.get_or_insert_with(executor::BrightnessControl::start).set(dial, screens, adjust, move |result| later(&app, result));
            return None;
        }
        Task::Seek(adjust) => {
            let (shown, app) = (app.clone(), app.clone());
            session.seek.get_or_insert_with(|| executor::SeekControl::start(move || shown.state::<Surroundings>().look())).by(adjust, move |result| later(&app, result));
            return None;
        }
        Task::Obs(task) => {
            let app = app.clone();
            app.clone().state::<Obs>().perform(task, move |result| later(&app, result));
            return None;
        }
        Task::Home(task) => {
            let app = app.clone();
            app.clone().state::<Home>().perform(task, move |result| later(&app, result));
            return None;
        }
        Task::Spotify(task) => {
            let app = app.clone();
            app.clone().state::<Spotify>().perform(task, move |result| later(&app, result));
            return None;
        }
        Task::Camera(task) => {
            let own = app.clone();
            session.camera.get_or_insert_with(|| crate::camera::control(app)).perform(task, control.clone(), move |result| later(&own, result));
            return None;
        }
        // Both take a moment, and the key shows how it goes.
        Task::Twitch(task @ TwitchTask::Clip(_)) => {
            let (app, control) = (app.clone(), control.clone());
            tell_clip(&app, &control, "saving");
            app.clone().state::<Twitch>().perform(task, move |result| {
                tell_clip(&app, &control, if result.is_ok() { "saved" } else { "failed" });
                later(&app, result);
            });
            return None;
        }
        Task::Streamlabs(task @ StreamlabsTask::SaveReplay) => {
            let (app, control) = (app.clone(), control.clone());
            tell_clip(&app, &control, "saving");
            app.clone().state::<Streamlabs>().perform(task, move |result| {
                tell_clip(&app, &control, if result.is_ok() { "saved" } else { "failed" });
                later(&app, result);
            });
            return None;
        }
        Task::Twitch(task) => {
            let app = app.clone();
            app.clone().state::<Twitch>().perform(task, move |result| later(&app, result));
            return None;
        }
        Task::Streamlabs(task) => {
            let app = app.clone();
            app.clone().state::<Streamlabs>().perform(task, move |result| later(&app, result));
            return None;
        }
        task if executor::is_slow(&task) => {
            println!("[ACTION] control={control:?} kind={:?}", action.kind);
            // A chosen window, copied thing or game means that the sheet has done its work.
            if matches!(task, Task::ShowWindow(WindowRef::Id(_)) | Task::PasteClip(_) | Task::Game(_) | Task::ShowTab(_)) { let _ = app.emit(SHEET, (None::<action_engine::Sheet>, control)); }
            let app = app.clone();
            thread::spawn(move || {
                let result = executor::perform(&task);
                // What the list shows is different now.
                match task { Task::ClearClips => crate::desk::publish_clips(&app), Task::CloseTab(_) => { let _ = app.emit("tabs-changed", ()); } _ => {} }
                // The keys show how the player is set.
                if matches!(task, Task::PlayPause | Task::Shuffle | Task::Repeat) { app.state::<Surroundings>().look(); }
                later(&app, result);
            });
            return None;
        }
        task => executor::perform(&task),
    })
}

fn finish_step(app: &AppHandle, run: u64, control: Option<String>, result: Result<(), String>, session: &mut Session) {
    if let Some(message) = session.macros.done(run, result, Instant::now()) { report_once(app, control, message, session); }
}

fn start(app: &AppHandle, control: Option<String>, action: &Action, motion: Motion, session: &mut Session) {
    let result = match plan(action, natural_motion(control.as_deref(), action, motion)) {
        Ok(None) => return,
        Ok(Some(task)) => {
            let name = control.clone();
            let later = move |app: &AppHandle, result| if let Err(message) = result { app.state::<ActionRunner>().send(Message::Failed { control: name, message }); };
            let Some(result) = perform(app, &control, action, task, session, later) else { return };
            result
        }
        Err(message) => Err(message),
    };
    if let Err(message) = result { report_once(app, control, message, session); }
}

/// The UI hears about every start, so that the user can see that the rule works.
fn start_rule(app: &AppHandle, id: String, action: &Action, level: Option<u8>, session: &mut Session) {
    let _ = app.emit("rule-started", &id);
    let result = match plan_rule(action, level) {
        Ok(None) => return,
        // Another press may stop a running macro, but a rule only starts one.
        Ok(Some(Task::RunMacro(name))) if session.macros.running().contains(&name) => return,
        // Nor does it stop a countdown.
        Ok(Some(Task::Leave(_))) if session.leaving.is_some() => return,
        Ok(Some(task)) => {
            let own = id.clone();
            let later = move |app: &AppHandle, result| if let Err(message) = result { rules::report(app, own, message); };
            let Some(result) = perform(app, &None, action, task, session, later) else { return };
            result
        }
        Err(message) => Err(message),
    };
    if let Err(message) = result { rules::report(app, id, message); }
}

fn report_once(app: &AppHandle, control: Option<String>, message: String, session: &mut Session) {
    let repeated = session.last_error.as_ref().is_some_and(|(last, at)| *last == message && at.elapsed() < SAME_ERROR_PAUSE);
    if control.is_some() && repeated { return; }
    session.last_error = Some((message.clone(), Instant::now()));
    report(app, control, message);
}

fn report(app: &AppHandle, control: Option<String>, message: String) {
    eprintln!("[ACTION-ERROR] control={control:?} {message}");
    let _ = app.emit("action-error", ActionError { control, message });
}

/// Control names must match the UI (`controlName` in src/model.ts).
fn to_input(event: &HardwareEventPayload) -> Option<Input> {
    let control = match (event.control_type.as_str(), event.control_index) {
        ("dialRotation" | "dialButton", None) => "dial".to_string(),
        ("dialRotation" | "dialButton", Some(index)) => format!("dial-{index}"),
        ("knob" | "knobButton", Some(index)) => format!("knob-{index}"),
        (kind @ ("button" | "fader" | "roller"), Some(index)) => format!("{kind}-{index}"),
        _ => return None,
    };
    match event.event_type.as_str() {
        "buttonPressed" | "dialButtonPressed" => Some(Input::Down(control)),
        "buttonReleased" | "dialButtonReleased" => Some(Input::Up(control)),
        "knobRotated" | "dialRotated" | "rollerRotated" => match event.direction.as_deref() {
            Some("clockwise" | "up") => Some(Input::Turn(control, 1)),
            Some("counterClockwise" | "down") => Some(Input::Turn(control, -1)),
            _ => None,
        },
        "faderValueChanged" => Some(Input::Level { control, value: event.value?, previous: event.previous }),
        _ => None,
    }
}

#[tauri::command]
pub fn set_action_bindings(runner: State<'_, ActionRunner>, levels: State<'_, LevelWatcher>, bindings: HashMap<String, Bindings>, dial_menus: HashMap<String, Vec<Action>>, timing: Timing, macros: HashMap<String, Macro>, volume_popup: bool, free_knobs: bool, knob_modules: u8, lending: bool) {
    levels.watch(&bindings, &dial_menus, free_knobs, knob_modules.clamp(1, 8));
    runner.send(Message::Setup { bindings, dial_menus, timing, macros, volume_popup, lending });
}

/// Starts an action from the app, without the hardware. With steps it follows them, as a turned dial does.
#[tauri::command]
pub fn try_action(runner: State<'_, ActionRunner>, action: Action, steps: Option<i32>) {
    runner.send(Message::Try(action, steps.map_or(Motion::Once, Motion::Steps)));
}

/// From now on the movements of the dial come as the `dial-guest` event, or start its own actions again.
#[tauri::command]
pub fn set_dial_guest(runner: State<'_, ActionRunner>, dial: String, here: bool) { runner.send(Message::Guest(dial, here)); }

/// Stops the countdown to the end of the work.
#[tauri::command]
pub fn stay_on(runner: State<'_, ActionRunner>) { runner.send(Message::Stay); }

#[tauri::command]
pub fn stop_macro(runner: State<'_, ActionRunner>, id: String) {
    runner.stop_macro(id);
}

/// What is wrong with each step of a macro. Starts nothing.
#[tauri::command]
pub fn check_steps(steps: Vec<Step>) -> Vec<Option<String>> {
    let unable = |step: &Step| match step {
        Step::Action { action, level, .. } => executor::problem(&plan_step(action, *level).ok()??),
        _ => None,
    };
    steps.iter().map(|step| step.problem().or_else(|| unable(step))).collect()
}

#[derive(Default)]
pub struct Recorder(Mutex<Option<executor::Recording>>);

impl Recorder {
    pub fn stop(&self) {
        if let Ok(Some(recording)) = self.0.lock().as_deref() { recording.stop(); }
    }
}

/// Every event comes at once with `recording-event`, and the result with `recording-ended`. `area` is described in `set_recording_area`.
#[tauri::command(async)]
pub fn start_recording(app: AppHandle, recorder: State<'_, Recorder>, area: [i32; 4]) -> Result<(), String> {
    let mut current = recorder.0.lock().map_err(|error| error.to_string())?;
    if current.as_ref().is_some_and(|recording| !recording.is_finished()) { return Err("Nagrywanie już trwa.".into()); }
    executor::set_click_area(area);
    let live = app.clone();
    *current = Some(executor::Recording::start(move |event: InputEvent| { let _ = live.emit("recording-event", event); }, move |events: Vec<InputEvent>| { let _ = app.emit("recording-ended", events); })?);
    Ok(())
}

/// The part of the window where clicks are recorded: left, top, right and bottom in pixels.
#[tauri::command]
pub fn set_recording_area(area: [i32; 4]) { executor::set_click_area(area); }

#[tauri::command]
pub fn stop_recording(recorder: State<'_, Recorder>) { recorder.stop(); }

/// Says what is wrong with an action before it is used. Starts nothing.
#[tauri::command]
pub fn check_action(action: Action) -> Option<String> {
    let motion = if action.kind.is_continuous() { Motion::Steps(1) } else if action.is_held() { Motion::Held(true) } else { Motion::Once };
    match plan(&action, motion) {
        Ok(task) => task.as_ref().and_then(executor::problem),
        Err(message) => Some(message),
    }
}

/// Programs that have a window now.
#[tauri::command(async)]
pub fn list_open_programs() -> Vec<String> { executor::open_programs() }

/// Programs that can be chosen for `appVolume` right now.
#[tauri::command(async)]
pub fn list_audio_programs() -> Result<Vec<String>, String> {
    // Its own thread, because the shared one may use another kind of COM apartment.
    thread::spawn(|| { executor::init_thread(); executor::audio_programs() }).join().map_err(|_| "Nie udało się odczytać listy programów.".to_string())?
}

// (async) because the command waits until the dialog is closed.
#[tauri::command(async)]
pub fn pick_path(window: WebviewWindow, kind: ActionType) -> Result<Option<String>, String> {
    let kind = match kind {
        ActionType::App | ActionType::AppVolume => executor::PickKind::Program,
        ActionType::Script => executor::PickKind::Script,
        ActionType::Sound => executor::PickKind::Sound,
        ActionType::Folder | ActionType::ClaudeNew => executor::PickKind::Folder,
        _ => return Err("Ta akcja nie używa pliku.".into()),
    };
    pick(&window, kind, String::new())
}

/// More would not fit in the storage of the application anyway.
const PROFILES_FILE_LIMIT: u64 = 64 * 1024 * 1024;

fn owner(window: &WebviewWindow) -> Result<isize, String> {
    window.hwnd().map(|handle| handle.0 as isize).map_err(|error| error.to_string())
}

fn pick(window: &WebviewWindow, kind: executor::PickKind, name: String) -> Result<Option<String>, String> {
    let labels = window.state::<Labels>().current();
    let files = match kind {
        executor::PickKind::Program => labels.programs,
        executor::PickKind::Script => labels.scripts,
        executor::PickKind::Sound => labels.sounds,
        executor::PickKind::Folder | executor::PickKind::OpenProfiles | executor::PickKind::SaveProfiles => labels.profiles,
    };
    executor::pick(kind, files, labels.all_files, name, owner(window)?)
}

#[derive(Serialize)]
pub struct InstalledProgram { name: String, start: String, program: Option<String> }

/// Programs of the Start menu. The first call and every call with `again` search for them.
#[tauri::command(async)]
pub fn list_installed_programs(again: bool) -> Result<Vec<InstalledProgram>, String> {
    Ok(executor::installed_programs(again)?.into_iter().map(|executor::Installed { name, start, program }| InstalledProgram { name, start, program }).collect())
}

#[derive(Serialize)]
pub struct InstalledGame { name: String, start: String, store: &'static str, program: Option<String>, played: u64 }

/// Games of the stores on this computer. The first call and every call with `again` search for them.
#[tauri::command(async)]
pub fn list_games(again: bool) -> Vec<InstalledGame> {
    executor::installed_games(again).into_iter().map(|game| InstalledGame { name: game.name, start: game.start, store: game.store, program: game.program, played: game.played }).collect()
}

/// The file as the store keeps it. Empty when the game has no cover.
#[tauri::command(async)]
pub fn get_game_cover(start: String) -> tauri::ipc::Response { tauri::ipc::Response::new(executor::game_cover(&start).unwrap_or_default()) }

/// Width and height as 32-bit numbers, then RGBA pixels. Empty when there is no icon.
#[tauri::command(async)]
pub fn get_program_icon(source: String) -> tauri::ipc::Response {
    tauri::ipc::Response::new(executor::program_icon(&source).map_or_else(Vec::new, |icon| {
        let mut bytes = Vec::with_capacity(icon.pixels.len() + 8);
        bytes.extend(icon.width.to_le_bytes());
        bytes.extend(icon.height.to_le_bytes());
        bytes.extend(icon.pixels);
        bytes
    }))
}

/// The file as the website gives it. Empty when the site has no icon.
#[tauri::command(async)]
pub fn get_site_icon(address: String) -> Result<tauri::ipc::Response, String> { executor::site_icon(&address).map(|icon| tauri::ipc::Response::new(icon.unwrap_or_default())) }

/// Returns the path of the saved file, or nothing when the user cancelled.
#[tauri::command(async)]
pub fn save_profiles_file(window: WebviewWindow, content: String, name: String) -> Result<Option<String>, String> {
    let Some(path) = pick(&window, executor::PickKind::SaveProfiles, format!("MasterHUB X - {name}.json"))? else { return Ok(None) };
    std::fs::write(&path, content).map_err(|error| format!("Nie udało się zapisać pliku: {error}"))?;
    Ok(Some(path))
}

/// Returns the text of the chosen file, or nothing when the user cancelled.
#[tauri::command(async)]
pub fn open_profiles_file(window: WebviewWindow) -> Result<Option<String>, String> {
    let Some(path) = pick(&window, executor::PickKind::OpenProfiles, String::new())? else { return Ok(None) };
    let read = || {
        if std::fs::metadata(&path)?.len() > PROFILES_FILE_LIMIT { return Err(std::io::Error::other("plik jest za duży")); }
        let bytes = std::fs::read(&path)?;
        if masterhub_file::is_archive(&bytes) { return masterhub_file::read(&bytes).map_err(std::io::Error::other); }
        String::from_utf8(bytes).map_err(|_| std::io::Error::other("to nie jest plik tekstowy"))
    };
    read().map(Some).map_err(|error| format!("Nie udało się odczytać pliku: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_position_read_after_connecting_moves_nothing() {
        assert!(to_input(&event("fader", Some(1), "faderPosition", None)).is_none());
        assert!(to_input(&event("base", None, "baseTurned", Some("upright"))).is_none());
    }

    fn event(control_type: &str, index: Option<u8>, event_type: &str, direction: Option<&str>) -> HardwareEventPayload {
        HardwareEventPayload {
            device_id: "x".into(), control_type: control_type.into(), control_index: index, event_type: event_type.into(),
            value: Some(40), previous: Some(50), direction: direction.map(Into::into), raw_direction: None, timestamp_ms: 0,
        }
    }

    #[test]
    fn hardware_events_use_the_control_names_of_the_ui() {
        assert_eq!(to_input(&event("button", Some(7), "buttonPressed", None)), Some(Input::Down("button-7".into())));
        assert_eq!(to_input(&event("knobButton", Some(2), "buttonReleased", None)), Some(Input::Up("knob-2".into())));
        assert_eq!(to_input(&event("knob", Some(2), "knobRotated", Some("counterClockwise"))), Some(Input::Turn("knob-2".into(), -1)));
        assert_eq!(to_input(&event("dialRotation", None, "dialRotated", Some("clockwise"))), Some(Input::Turn("dial".into(), 1)));
        assert_eq!(to_input(&event("dialButton", None, "dialButtonPressed", None)), Some(Input::Down("dial".into())));
        assert_eq!(to_input(&event("roller", Some(1), "rollerRotated", Some("up"))), Some(Input::Turn("roller-1".into(), 1)));
        assert_eq!(to_input(&event("roller", Some(2), "rollerRotated", Some("down"))), Some(Input::Turn("roller-2".into(), -1)));
        assert_eq!(to_input(&event("fader", Some(1), "faderValueChanged", None)), Some(Input::Level { control: "fader-1".into(), value: 40, previous: Some(50) }));
    }

    #[test]
    fn a_roller_moved_up_scrolls_up() {
        let motion = |control, json: &str| plan(&serde_json::from_str(json).unwrap(), natural_motion(Some(control), &serde_json::from_str(json).unwrap(), Motion::Steps(1)));
        assert_eq!(motion("roller-1", r#"{"type":"scroll"}"#), Ok(Some(Task::Scroll(1))));
        assert_eq!(motion("knob-1", r#"{"type":"scroll"}"#), Ok(Some(Task::Scroll(-1))));
        assert_eq!(motion("roller-1", r#"{"type":"zoom"}"#), Ok(Some(Task::Zoom(1))));
    }

    #[test]
    fn unknown_directions_and_controls_do_nothing() {
        assert_eq!(to_input(&event("dialRotation", None, "dialRotated", Some("unknown"))), None);
        assert_eq!(to_input(&event("button", None, "buttonPressed", None)), None);
        assert_eq!(to_input(&event("roller", Some(1), "rollerTurned", None)), None);
    }

    #[test]
    fn problems_are_known_before_the_action_is_used() {
        let check = |json: &str| check_action(serde_json::from_str(json).unwrap());
        assert_eq!(check(r#"{"type":"volume","param":"Cały system"}"#), None);
        assert_eq!(check(r#"{"type":"keys","param":"Ctrl + Z"}"#), None);
        assert_eq!(check(r#"{"type":"app"}"#).as_deref(), Some("Wybierz program."));
        assert!(check(r#"{"type":"scene"}"#).is_some());
    }
}
