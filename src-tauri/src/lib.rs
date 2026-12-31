#![forbid(unsafe_code)]

mod actions;
mod animations;
mod countdown;
mod turns;
mod api;
mod background;
mod away;
mod backup;
mod catch;
mod claude;
mod cloud;
mod crank;
mod desk;
mod data;
mod displays;
mod facts;
mod faders;
mod report;
mod foreground;
mod gallery;
mod guard;
mod home;
mod journal;
mod levels;
mod masterhub_file;
mod obs;
mod camera;
mod streamlabs;
mod twitch;
mod outputs;
mod rules;
mod sound;
mod spotify;
mod scenes;
mod surroundings;
mod update;

use action_executor_windows as executor;
use actions::ActionRunner;
use claude::Claude;
pub use claude::serve_claude;
use displays::DisplayClock;
use foreground::ProgramWatcher;
use home::Home;
use levels::LevelWatcher;
use obs::Obs;
use outputs::Outputs;
use rules::RuleWatcher;
use spotify::Spotify;
use streamlabs::Streamlabs;
use twitch::Twitch;
use surroundings::Surroundings;
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc, Mutex, MutexGuard};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeviceStatus {
    id: String,
    label: String,
    product_id: Option<u16>,
    connected: bool,
    supported: bool,
    state: String,
    detail: String,
    /// Tells two modules of one kind apart.
    #[serde(default)]
    unit: Option<String>,
    /// The `unit` of the base under the module.
    #[serde(default)]
    hub: Option<String>,
    /// Where the module stands on the base. Only the UI uses it.
    #[serde(default)]
    place: Option<serde_json::Value>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HardwareEventPayload {
    device_id: String,
    control_type: String,
    control_index: Option<u8>,
    event_type: String,
    value: Option<u8>,
    previous: Option<u8>,
    direction: Option<String>,
    raw_direction: Option<u8>,
    timestamp_ms: u128,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", content = "data", rename_all = "snake_case")]
enum BridgeMessage {
    Ready(Vec<DeviceStatus>),
    Status(Vec<DeviceStatus>),
    Event(HardwareEventPayload),
    Error(String),
    Log(String),
    BaseReport,
    KeysStuck(String),
    /// How long a module takes a picture of all its keys, so that more are not made than it can show.
    Pace { device: String, milliseconds: u16 },
    Stopped,
}

/// Enough for the slowest module: the faders take one light every 50 ms.
const DARKENING: Duration = Duration::from_millis(600);

/// Shared by the commands and the manager thread that owns the transport process.
#[derive(Default)]
struct SessionControl {
    /// Belongs to the current transport process, so it changes after a restart.
    stdin: Mutex<Option<ChildStdin>>,
    stop_requested: AtomicBool,
    finished: AtomicBool,
}

impl SessionControl {
    fn stdin(&self) -> MutexGuard<'_, Option<ChildStdin>> {
        self.stdin.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn stopping(&self) -> bool {
        self.stop_requested.load(Ordering::SeqCst)
    }

    fn request_stop(&self) {
        self.stop_requested.store(true, Ordering::SeqCst);
        self.send_stop();
    }

    fn send_stop(&self) {
        if let Some(writer) = self.stdin().as_mut() {
            let _ = writeln!(writer, "STOP");
            let _ = writer.flush();
        }
    }
}

struct MonitorSession {
    control: Arc<SessionControl>,
    manager: JoinHandle<()>,
}

/// Limits automatic restarts, so a transport that keeps crashing is given up on.
#[derive(Default)]
struct RestartPolicy {
    attempts: u32,
}

impl RestartPolicy {
    const MAX_ATTEMPTS: u32 = 5;
    /// A transport that ran this long was healthy, so counting starts again.
    const HEALTHY_UPTIME: Duration = Duration::from_secs(60);

    /// Delay before the next start, or None when the limit is reached.
    fn after_crash(&mut self, uptime: Duration) -> Option<Duration> {
        if uptime >= Self::HEALTHY_UPTIME { self.attempts = 0; }
        if self.attempts == Self::MAX_ATTEMPTS { return None; }
        self.attempts += 1;
        Some(Duration::from_secs(1 << (self.attempts - 1)))
    }
}

struct AppState {
    session: Mutex<Option<MonitorSession>>,
    devices: Mutex<Vec<DeviceStatus>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self { session: Mutex::default(), devices: Mutex::new(initial_device_statuses()) }
    }
}

fn initial_device_statuses() -> Vec<DeviceStatus> {
    vec![
        DeviceStatus { id: "base".into(), label: "Base 4×6".into(), product_id: Some(0x01F6), connected: false, supported: true, state: "offline".into(), detail: "Oczekiwanie na połączenie".into(), unit: None, hub: None, place: None },
        DeviceStatus { id: "keys".into(), label: "15 IPS Buttons".into(), product_id: Some(0x01FE), connected: false, supported: true, state: "offline".into(), detail: "Oczekiwanie na połączenie".into(), unit: None, hub: None, place: None },
        DeviceStatus { id: "faders".into(), label: "5 Faders".into(), product_id: Some(0x0200), connected: false, supported: true, state: "offline".into(), detail: "Oczekiwanie na połączenie".into(), unit: None, hub: None, place: None },
        DeviceStatus { id: "knobs".into(), label: "3 Knobs".into(), product_id: Some(0x0202), connected: false, supported: true, state: "offline".into(), detail: "Oczekiwanie na połączenie".into(), unit: None, hub: None, place: None },
        DeviceStatus { id: "dial".into(), label: "IPS Dial".into(), product_id: Some(0x0206), connected: false, supported: true, state: "offline".into(), detail: "Oczekiwanie na połączenie".into(), unit: None, hub: None, place: None },
        DeviceStatus { id: "roller".into(), label: "Dual Roller".into(), product_id: Some(0x0204), connected: false, supported: true, state: "offline".into(), detail: "Oczekiwanie na połączenie".into(), unit: None, hub: None, place: None },
    ]
}

/// Stores the statuses and tells the UI. The only place that changes them.
fn publish_statuses(app: &AppHandle, statuses: Vec<DeviceStatus>) {
    let state = app.state::<AppState>();
    // The lock is held while emitting so two updates cannot reach the UI reversed.
    let mut devices = state.devices.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    *devices = statuses.clone();
    let _ = app.emit("hardware-status", statuses);
    // The release of a held key may be lost with its module, so no hold may start on its own.
    app.state::<ActionRunner>().cancel_presses();
}

/// Before the computer sleeps or shuts down. Windows waits for the end of this.
fn on_power_event(app: &AppHandle, event: executor::PowerEvent) {
    use executor::PowerEvent;
    journal::write(app, &format!("[POWER] {event:?}"));
    let outputs = app.state::<Outputs>();
    match event {
        PowerEvent::Sleep | PowerEvent::SessionEnds => {
            outputs.sleep();
            thread::sleep(DARKENING);
        }
        PowerEvent::Wake | PowerEvent::SessionStays => outputs.wake(),
    }
}

fn offline_statuses(detail: &str) -> Vec<DeviceStatus> {
    let mut statuses = initial_device_statuses();
    for status in statuses.iter_mut().filter(|status| status.supported) {
        status.detail = detail.into();
    }
    statuses
}

/// While the modules are tested, their actions wait.
static TESTING: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn set_module_test(on: bool) { TESTING.store(on, std::sync::atomic::Ordering::SeqCst); }

/// Handles one message. Returns the statuses when the transport reports it is ready.
fn handle_bridge_line(app: &AppHandle, line: &str) -> Option<Vec<DeviceStatus>> {
    match serde_json::from_str::<BridgeMessage>(line) {
        Ok(BridgeMessage::Ready(statuses)) => {
            publish_statuses(app, statuses.clone());
            return Some(statuses);
        }
        Ok(BridgeMessage::Status(statuses)) => {
            publish_statuses(app, statuses);
        }
        Ok(BridgeMessage::Event(mut payload)) => {
            if !app.state::<faders::Faders>().let_through(&mut payload, Instant::now()) { return None; }
            println!("[HID-TRANSPORT-EVENT-FORWARDED] {payload:?}");
            if app.state::<Surroundings>().hardware_event(&payload) {
                match (payload.event_type.as_str(), payload.control_type.as_str(), payload.control_index) {
                    ("buttonPressed", "button", Some(index)) => app.state::<animations::Player>().pressed(&format!("button-{index}")),
                    ("dialButtonPressed", _, None) => app.state::<animations::Player>().pressed("dial"),
                    ("dialButtonPressed", _, Some(index)) => app.state::<animations::Player>().pressed(&format!("dial-{index}")),
                    _ => {}
                }
                // A release still ends what was held when the test began.
                if !TESTING.load(std::sync::atomic::Ordering::SeqCst) || payload.event_type.ends_with("Released") { app.state::<ActionRunner>().hardware_event(&payload); }
            }
            if let Err(error) = app.emit("hardware-event", payload) {
                eprintln!("[HARDWARE-EVENT-EMIT-ERROR] {error}");
            }
        }
        Ok(BridgeMessage::Error(message)) => {
            journal::write(app, &format!("[HARDWARE-TRANSPORT-ERROR] {message}"));
            let _ = app.emit("hardware-error", message);
        }
        Ok(BridgeMessage::Log(message)) => journal::write(app, &message),
        Ok(BridgeMessage::Pace { device, milliseconds }) => app.state::<animations::Player>().set_pace(outputs::module_of(&device), milliseconds),
        Ok(BridgeMessage::BaseReport) => app.state::<Surroundings>().base_report(),
        Ok(BridgeMessage::KeysStuck(device)) => if !app.state::<Outputs>().slept_lately() && app.state::<animations::Player>().hold_keys(outputs::module_of(&device)) {
            journal::write(app, "[HELD] The keys have stopped answering, so their pictures do not move until the application is started again.");
            let _ = app.emit("hardware-error", "Klawisze przestały odpowiadać i zaraz wrócą. Ruchome obrazki na nich stoją do ponownego uruchomienia programu.");
        },
        Ok(BridgeMessage::Stopped) => println!("[HID-TRANSPORT-STOPPED]"),
        Err(error) => eprintln!("[HID-TRANSPORT-PROTOCOL-ERROR] {error}; line={line}"),
    }
    None
}

fn find_transport_executable() -> Result<std::path::PathBuf, String> {
    let app_executable = std::env::current_exe()
        .map_err(|error| format!("Nie można ustalić pliku wykonywalnego aplikacji: {error}"))?;
    let directory = app_executable.parent()
        .ok_or_else(|| "Nie można ustalić katalogu aplikacji".to_string())?;
    let transport = directory.join("hardware-transport-windows.exe");
    if !transport.is_file() {
        return Err(format!(
            "Nie znaleziono osobnego transportu HID: {}. Uruchom aplikację poleceniem `npm run tauri dev`, które najpierw buduje hardware-transport-windows.",
            transport.display()
        ));
    }
    Ok(transport)
}

fn spawn_transport(executable: &Path) -> Result<Child, String> {
    println!("[HID-TRANSPORT-SPAWN] {} --jsonl-bridge", executable.display());
    let mut command = Command::new(executable);
    command.arg("--jsonl-bridge")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());
    // The transport is a console program. The installed app has no console, so
    // Windows would otherwise open a black window for it.
    #[cfg(all(windows, not(debug_assertions)))]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command.spawn().map_err(|error| format!("Nie udało się uruchomić transportu HID: {error}"))
}

/// Runs one transport process until it exits. Returns whether it became ready.
fn run_transport(
    app: &AppHandle,
    control: &Arc<SessionControl>,
    executable: &Path,
    ready_tx: &mpsc::SyncSender<Result<Vec<DeviceStatus>, String>>,
) -> bool {
    let mut child = match spawn_transport(executable) {
        Ok(child) => child,
        Err(error) => {
            eprintln!("[HID-TRANSPORT-SPAWN-ERROR] {error}");
            let _ = ready_tx.try_send(Err(error));
            return false;
        }
    };
    *control.stdin() = child.stdin.take();
    // "Rozłącz" may have come before this process had its stdin registered.
    if control.stopping() { control.send_stop(); }

    let mut ready = false;
    if let Some(stdout) = child.stdout.take() {
        for line in BufReader::new(stdout).lines() {
            match line {
                Ok(line) if line.trim().is_empty() => {}
                Ok(line) => if let Some(statuses) = handle_bridge_line(app, &line) {
                    ready = true;
                    app.state::<Outputs>().attach(Arc::clone(control));
                    let _ = ready_tx.try_send(Ok(statuses));
                },
                Err(error) => {
                    eprintln!("[HID-TRANSPORT-PIPE-ERROR] {error}");
                    break;
                }
            }
        }
    }
    app.state::<Outputs>().detach();
    // Closing stdin also ends a transport that is alive but no longer readable.
    *control.stdin() = None;
    match child.wait() {
        Ok(status) => journal::write(app, &format!("[HID-TRANSPORT-PROCESS-EXIT] {status}")),
        Err(error) => eprintln!("[HID-TRANSPORT-WAIT-ERROR] {error}"),
    }
    ready
}

/// Keeps the transport running until "Rozłącz" or until restarts are used up.
fn manage_transport(
    app: &AppHandle,
    control: &Arc<SessionControl>,
    executable: &Path,
    ready_tx: mpsc::SyncSender<Result<Vec<DeviceStatus>, String>>,
) {
    let mut policy = RestartPolicy::default();
    let mut was_ready = false;
    while !control.stopping() {
        let started = Instant::now();
        was_ready |= run_transport(app, control, executable, &ready_tx);
        // A transport that never started is reported by the start command instead.
        if control.stopping() || !was_ready { break; }

        let Some(delay) = policy.after_crash(started.elapsed()) else {
            journal::write(app, &format!("[HID-TRANSPORT-GAVE-UP] attempts={}", RestartPolicy::MAX_ATTEMPTS));
            publish_statuses(app, offline_statuses("Transport HID nie działa. Połącz ponownie."));
            control.finished.store(true, Ordering::SeqCst);
            let _ = app.emit("hardware-transport-exited", ());
            return;
        };
        journal::write(app, &format!("[HID-TRANSPORT-RESTART] attempt={} delay={delay:?}", policy.attempts));
        publish_statuses(app, offline_statuses("Wznawianie połączenia…"));
        let _ = app.emit("hardware-error", "Transport HID przestał działać. Wznawiam połączenie.");
        let resume_at = Instant::now() + delay;
        while Instant::now() < resume_at && !control.stopping() {
            thread::sleep(Duration::from_millis(50));
        }
    }
    publish_statuses(app, offline_statuses("Monitor sprzętu zatrzymany"));
    control.finished.store(true, Ordering::SeqCst);
}

// (async) keeps the window responsive: both commands wait for the transport.
#[tauri::command(async)]
fn start_hardware_monitor(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<DeviceStatus>, String> {
    let mut session_guard = state.session.lock()
        .map_err(|_| "Nie można uzyskać blokady monitora sprzętu".to_string())?;
    if session_guard.as_ref().is_some_and(|session| !session.control.finished.load(Ordering::SeqCst)) {
        return state.devices.lock().map(|devices| devices.clone())
            .map_err(|_| "Nie można odczytać statusu urządzeń".to_string());
    }
    if let Some(finished_session) = session_guard.take() {
        let _ = finished_session.manager.join();
    }

    let executable = find_transport_executable()?;
    let control = Arc::new(SessionControl::default());
    let (ready_tx, ready_rx) = mpsc::sync_channel(1);
    let manager_control = Arc::clone(&control);
    let manager = thread::spawn(move || manage_transport(&app, &manager_control, &executable, ready_tx));

    let result = match ready_rx.recv_timeout(Duration::from_secs(15)) {
        Ok(result) => result,
        Err(error) => Err(format!("Transport HID nie zgłosił gotowości: {error}")),
    };
    match result {
        Ok(statuses) => {
            *session_guard = Some(MonitorSession { control, manager });
            Ok(statuses)
        }
        Err(error) => {
            control.request_stop();
            let _ = manager.join();
            Err(error)
        }
    }
}

#[tauri::command(async)]
fn stop_hardware_monitor(
    state: State<'_, AppState>,
) -> Result<(), String> {
    let session = state.session.lock()
        .map_err(|_| "Nie można uzyskać blokady monitora sprzętu".to_string())?
        .take();

    if let Some(session) = session {
        session.control.request_stop();
        session.manager.join()
            .map_err(|_| "Wątek transportu HID zakończył się nieoczekiwanie".to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn get_hardware_status(state: State<'_, AppState>) -> Vec<DeviceStatus> {
    state.devices.lock().map(|devices| devices.clone())
        .unwrap_or_else(|_| initial_device_statuses())
}

/// True when this process only watches over the application.
pub fn guard() -> bool { guard::run() }

/// True when the uninstaller has started the application only to remove its start with Windows.
pub fn forget_autostart() -> bool { background::forget() }

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // It has to be the first one. A second start shows the window of the running application.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| background::show(app)))
        // Raw input of the window would keep keys away from a recording while the window is active.
        .device_event_filter(tauri::DeviceEventFilter::Always)
        .manage(AppState::default())
        .manage(Outputs::default())
        .manage(animations::Player::default())
        .manage(turns::Turner::default())
        .manage(faders::Faders::default())
        .manage(actions::Recorder::default())
        .manage(crank::Crank::default())
        .manage(desk::Desk::default())
        .manage(background::Closing::default())
        .manage(background::TrayProfiles::default())
        .manage(background::Labels::default())
        .on_window_event(|window, event| if let WindowEvent::CloseRequested { api, .. } = event { background::on_close(window, api); })
        .setup(|app| {
            // First, because all the others may write to it.
            app.manage(journal::Journal::new(app.handle()));
            journal::write(app.handle(), &format!("[START] MasterHUB X {}{}", app.package_info().version, if executor::is_from_store() { " from the Microsoft Store" } else { "" }));
            report::watch_crashes(app.handle());
            guard::start(app.handle());
            if let Ok(folder) = app.path().app_data_dir() {
                let broken = realistic_scenes::keep_notes(&folder.join("graphics.txt"), &app.package_info().version.to_string());
                if !broken.is_empty() { journal::write(app.handle(), &format!("[GRAPHICS] The driver has broken on: {}", broken.join(", "))); }
            }
            let handle = app.handle().clone();
            if let Err(error) = executor::watch_power(move |event| on_power_event(&handle, event)) { journal::write(app.handle(), &format!("[POWER-ERROR] {error}")); }
            // Until the window turns it on, it does not connect.
            app.manage(Obs::start(app.handle().clone()));
            app.manage(Home::start(app.handle().clone()));
            app.manage(Spotify::start(app.handle().clone()));
            app.manage(Twitch::start(app.handle().clone()));
            app.manage(cloud::Clouds::new(app.handle()));
            app.manage(Streamlabs::start(app.handle().clone()));
            // Claude can reach it only after the user has added it to the settings of Claude.
            app.manage(Claude::start(app.handle().clone()));
            animations::Player::start(app.handle().clone());
            turns::Turner::start(app.handle().clone());
            // Before the actions, which tell it about running macros. It listens only after the window turns it on.
            app.manage(api::LocalApi::new(app.handle().clone()));
            app.manage(away::AwaySwitch::start(app.handle().clone()));
            app.manage(ActionRunner::start(app.handle().clone()));
            app.manage(LevelWatcher::start(app.handle().clone()));
            // Without any profile that needs it the thread sleeps.
            app.manage(ProgramWatcher::start(app.handle().clone()));
            app.manage(DisplayClock::start(app.handle().clone()));
            app.manage(Surroundings::start(app.handle().clone()));
            // After the actions and OBS, which it uses.
            app.manage(RuleWatcher::start(app.handle().clone()));
            background::start(app)?;
            guard::watch_window(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            start_hardware_monitor,
            stop_hardware_monitor,
            get_hardware_status,
            obs::get_obs_state,
            obs::set_obs_connection,
            obs::has_obs_password,
            obs::set_obs_password,
            home::get_home_state,
            home::get_home_entities,
            home::set_home_connection,
            home::follow_home,
            home::has_home_token,
            home::set_home_token,
            camera::list_cameras,
            camera::camera_values,
            twitch::get_twitch_state,
            twitch::set_twitch_client,
            twitch::sign_in_twitch,
            twitch::stop_twitch_sign_in,
            twitch::sign_out_twitch,
            twitch::watch_twitch,
            twitch::twitch_categories,
            streamlabs::get_streamlabs_state,
            streamlabs::set_streamlabs_connection,
            streamlabs::has_streamlabs_token,
            streamlabs::set_streamlabs_token,
            spotify::get_spotify_state,
            spotify::spotify_redirect,
            spotify::set_spotify_client,
            spotify::sign_in_spotify,
            spotify::stop_spotify_sign_in,
            spotify::sign_out_spotify,
            spotify::watch_spotify,
            spotify::spotify_track_changed,
            spotify::spotify_playlists,
            spotify::spotify_devices,
            spotify::get_spotify_cover,
            claude::get_claude_setup,
            claude::set_claude_hooks,
            claude::set_claude_tools,
            claude::set_claude_limits,
            claude::claude_question_read,
            claude::get_claude_state,
            claude::set_claude,
            claude::answer_claude,
            claude::show_claude_session,
            claude::is_claude_session_seen,
            claude::claude_result,
            claude::say_to_claude,
            claude::stop_claude,
            claude::get_claude_account,
            claude::sign_in_claude,
            claude::sign_out_claude,
            claude::try_claude_question,
            api::set_api,
            api::set_api_macros,
            api::get_api_token,
            api::renew_api_token,
            actions::set_action_bindings,
            actions::try_action,
            actions::set_dial_guest,
            actions::stay_on,
            crank::turn_crank,
            crank::stop_crank,
            desk::watch_pictures,
            desk::get_still,
            desk::count_screens,
            desk::remember_windows,
            desk::list_windows,
            desk::list_tabs,
            desk::has_muse,
            claude::get_other_setups,
            claude::set_other_hooks,
            claude::sign_in_other,
            claude::watch_limits,
            claude::open_ai_application,
            desk::film_muse_avatar,
            desk::watch_clips,
            actions::stop_macro,
            actions::check_steps,
            actions::start_recording,
            actions::set_recording_area,
            actions::stop_recording,
            actions::check_action,
            actions::pick_path,
            actions::list_audio_programs,
            actions::list_open_programs,
            actions::list_installed_programs,
            actions::list_games,
            actions::get_game_cover,
            actions::get_program_icon,
            actions::get_site_icon,
            actions::save_profiles_file,
            actions::open_profiles_file,
            data::load_data,
            gallery::read_gallery,
            cloud::list_clouds,
            cloud::sign_in_cloud,
            cloud::stop_cloud_sign_in,
            cloud::sign_out_cloud,
            cloud::list_shared,
            cloud::read_shared,
            cloud::change_shared,
            data::save_data,
            data::data_folder,
            journal::log_folder,
            report::read_problems,
            guard::page_works,
            report::note_window_error,
            backup::list_backups,
            backup::create_backup,
            backup::read_backup,
            background::get_startup,
            background::set_autostart,
            background::set_close_mode,
            background::set_tray_profiles,
            background::set_native_labels,
            background::hide_window,
            background::is_window_away,
            levels::get_control_levels,
            levels::read_program_level,
            background::windows_version,
            update::can_update,
            update::check_update,
            update::previous_version,
            update::install_version,
            foreground::watch_programs,
            rules::set_rules,
            rules::try_rule,
            displays::watch_displays,
            displays::set_alarm,
            displays::list_fonts,
            displays::read_feed,
            displays::read_command,
            set_module_test,
            faders::set_fader_threshold,
            sound::get_music_pulse,
            animations::scene_picture,
            animations::set_sparing_motion,
            scenes::set_half_day,
            surroundings::watch_surroundings,
            surroundings::get_song_cover,
            surroundings::take_screenshot,
            surroundings::open_download,
            away::is_away,
            surroundings::list_sound_devices,
            surroundings::read_monitor_input,
            surroundings::is_whatsapp_installed,
            outputs::set_screen,
            animations::save_animation,
            animations::read_animation,
            animations::tidy_animations,
            animations::add_frame,
            animations::play_animation,
            animations::play_countdown,
            turns::turn_page,
            outputs::set_light,
            outputs::set_screen_brightness
        ])
        .build(tauri::generate_context!())
        .expect("MasterHUB X could not start")
        .run(|app, event| if let tauri::RunEvent::Exit = event { realistic_scenes::forget_work(); app.state::<Claude>().close(); app.state::<ActionRunner>().shut_down(); });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restarts_slow_down_and_then_stop() {
        let mut policy = RestartPolicy::default();
        let delays: Vec<_> = (0..6).map(|_| policy.after_crash(Duration::from_secs(1)).map(|delay| delay.as_secs())).collect();
        assert_eq!(delays, [Some(1), Some(2), Some(4), Some(8), Some(16), None]);
    }

    #[test]
    fn healthy_run_resets_the_restart_limit() {
        let mut policy = RestartPolicy { attempts: RestartPolicy::MAX_ATTEMPTS };
        assert_eq!(policy.after_crash(RestartPolicy::HEALTHY_UPTIME), Some(Duration::from_secs(1)));
    }

    #[test]
    fn bridge_status_message_deserializes() {
        let json = r#"{"kind":"status","data":[{"id":"dial","label":"IPS Dial","productId":518,"connected":true,"supported":true,"state":"ready","detail":"Działa"}]}"#;
        match serde_json::from_str::<BridgeMessage>(json).unwrap() {
            BridgeMessage::Status(statuses) => {
                assert_eq!(statuses[0].state, "ready");
                assert!(statuses[0].connected);
            }
            other => panic!("expected Status, got {other:?}"),
        }
    }

    #[test]
    fn bridge_event_payload_deserializes_dial_rotation() {
        let json = r#"{"kind":"event","data":{"deviceId":"dial","controlType":"dialRotation","controlIndex":null,"eventType":"dialRotated","value":null,"previous":null,"direction":"clockwise","rawDirection":0,"timestampMs":123}}"#;
        let parsed: BridgeMessage = serde_json::from_str(json).unwrap();
        match parsed {
            BridgeMessage::Event(event) => {
                assert_eq!(event.device_id, "dial");
                assert_eq!(event.event_type, "dialRotated");
                assert_eq!(event.direction.as_deref(), Some("clockwise"));
            }
            other => panic!("expected Event, got {other:?}"),
        }
    }
}
