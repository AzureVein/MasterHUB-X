//! Keeps the application working without its window: the icon next to the clock, closing to the background and starting with Windows.

use crate::actions::Recorder;
use crate::journal;
use local_api::Named;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, CloseRequestApi, Emitter, Manager, State, Window};
use windows_registry::{CURRENT_USER, LOCAL_MACHINE};

/// Added to the command that Windows runs at sign-in.
const BACKGROUND_ARGUMENT: &str = "--background";
const TRAY: &str = "main";
const OPEN: &str = "open";
const QUIT: &str = "quit";
const PROFILE_PREFIX: &str = "profile:";

const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
/// Task Manager keeps its own list of programs that the user turned off.
const APPROVED_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
/// The uninstaller removes the value with the name of the product.
const RUN_VALUE: &str = "MasterHUB X";
/// The choice of the user, because the value above is lost when an installer removes the previous version first.
const CHOICE_FILE: &str = "autostart.json";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CloseMode {
    /// Also until the UI has started, so that a broken UI can always be closed.
    #[default]
    Exit,
    /// The UI explains first what is going to happen.
    Explain,
    Hide,
}

#[derive(Default)]
pub struct Closing(Mutex<CloseMode>);

/// What the menu shows now, and the id of the active profile.
#[derive(Default)]
pub struct TrayProfiles(Mutex<(Vec<Named>, String)>);

impl TrayProfiles {
    pub fn list(&self) -> (Vec<Named>, String) { self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone() }
}

/// Texts of the menu and of the file dialogs. The UI sends them in the chosen language.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeLabels {
    open: String,
    profile: String,
    quit: String,
    pub all_files: String,
    pub programs: String,
    pub scripts: String,
    pub sounds: String,
    pub profiles: String,
}

/// Used until the UI has started.
impl Default for NativeLabels {
    fn default() -> Self {
        let [open, profile, quit, all_files, programs, scripts, sounds, profiles] = ["Open MasterHUB X", "Profile", "Quit", "All files", "Programs and shortcuts", "Scripts", "Sounds", "MasterHUB X profiles"].map(String::from);
        Self { open, profile, quit, all_files, programs, scripts, sounds, profiles }
    }
}

#[derive(Default)]
pub struct Labels(Mutex<NativeLabels>);

impl Labels {
    pub fn current(&self) -> NativeLabels {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone()
    }
}

fn runs_in_background() -> bool {
    std::env::args().any(|argument| argument == BACKGROUND_ARGUMENT)
}

pub fn start(app: &App) -> tauri::Result<()> {
    let handle = app.handle();
    TrayIconBuilder::with_id(TRAY)
        .icon(app.default_window_icon().cloned().expect("the icon is a part of the application"))
        .tooltip("MasterHUB X")
        .menu(&tray_menu(handle, &[], "")?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            OPEN => show(app),
            QUIT => app.exit(0),
            id => if let Some(profile) = id.strip_prefix(PROFILE_PREFIX) {
                let _ = app.emit("action-switch-profile", profile);
                // Windows has already moved the mark, also when the profile was active before.
                if let Err(error) = refresh_menu(app) { eprintln!("[TRAY] {error}"); }
            },
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event { show(tray.app_handle()); }
        })
        .build(app)?;
    if !cfg!(debug_assertions) { keep_autostart(handle); }
    if !runs_in_background() { show(handle); }
    Ok(())
}

pub fn show(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    for result in [window.show(), window.unminimize(), window.set_focus()] {
        if let Err(error) = result { eprintln!("[WINDOW] {error}"); }
    }
}

/// Nothing shows that a recording runs once the window is gone, so it ends.
fn hide(window: &Window) -> tauri::Result<()> {
    window.state::<Recorder>().stop();
    window.hide()
}

pub fn on_close(window: &Window, api: &CloseRequestApi) {
    let mode = window.state::<Closing>().0.lock().map(|mode| *mode).unwrap_or_default();
    match mode {
        CloseMode::Exit => return,
        CloseMode::Explain => { let _ = window.emit("close-explain", ()); }
        CloseMode::Hide => if hide(window).is_err() { return; },
    }
    api.prevent_close();
}

fn tray_menu(app: &AppHandle, profiles: &[Named], active: &str) -> tauri::Result<Menu<tauri::Wry>> {
    let labels = app.state::<Labels>().current();
    let menu = Menu::with_items(app, &[&MenuItem::with_id(app, OPEN, &labels.open, true, None::<&str>)?])?;
    if !profiles.is_empty() {
        let list = Submenu::new(app, &labels.profile, true)?;
        for Named { id, name } in profiles {
            // A single `&` would underline the next letter.
            list.append(&CheckMenuItem::with_id(app, format!("{PROFILE_PREFIX}{id}"), name.replace('&', "&&"), true, id == active, None::<&str>)?)?;
        }
        menu.append(&list)?;
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, QUIT, &labels.quit, true, None::<&str>)?)?;
    Ok(menu)
}

fn refresh_menu(app: &AppHandle) -> Result<(), String> {
    let Some(tray) = app.tray_by_id(TRAY) else { return Ok(()) };
    let state = app.state::<TrayProfiles>();
    let menu = {
        let current = state.0.lock().map_err(|error| error.to_string())?;
        tray_menu(app, &current.0, &current.1)
    };
    menu.and_then(|menu| tray.set_menu(Some(menu))).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn set_tray_profiles(app: AppHandle, state: State<'_, TrayProfiles>, profiles: Vec<Named>, active: String) -> Result<(), String> {
    *state.0.lock().map_err(|error| error.to_string())? = (profiles, active);
    refresh_menu(&app)
}

#[tauri::command]
pub fn set_native_labels(app: AppHandle, state: State<'_, Labels>, labels: NativeLabels) -> Result<(), String> {
    *state.0.lock().map_err(|error| error.to_string())? = labels;
    refresh_menu(&app)
}

#[tauri::command]
pub fn set_close_mode(closing: State<'_, Closing>, mode: CloseMode) {
    if let Ok(mut current) = closing.0.lock() { *current = mode; }
}

#[tauri::command]
pub fn hide_window(window: Window) -> Result<(), String> {
    hide(&window).map_err(|error| error.to_string())
}

#[derive(Debug, Serialize)]
pub struct Startup {
    /// Started by Windows, without the window.
    background: bool,
    /// Whether the application starts with Windows. `None` in a development build, which needs its own server.
    autostart: Option<bool>,
}

#[tauri::command]
pub fn get_startup() -> Startup {
    Startup { background: runs_in_background(), autostart: (!cfg!(debug_assertions)).then(autostart) }
}

/// Task Manager marks a disabled program with an odd first byte.
fn is_disabled(mark: &[u8]) -> bool {
    mark.first().is_some_and(|byte| byte % 2 == 1)
}

fn autostart() -> bool {
    let disabled = CURRENT_USER.open(APPROVED_KEY).and_then(|key| key.get_value(RUN_VALUE)).is_ok_and(|mark| is_disabled(&mark));
    is_registered() && !disabled
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Choice {
    on: bool,
    /// Which installation it was made in.
    installation: u64,
}

impl Choice {
    /// A value that disappeared without a new installation was removed on purpose.
    fn is_lost(self, installation: u64, registered: bool) -> bool {
        self.on && !registered && self.installation != installation
    }
}

/// The installer writes the uninstaller anew every time, also for the same version. `None` for a copy that was not installed.
fn installation() -> Option<u64> {
    let written = std::env::current_exe().ok()?.with_file_name("uninstall.exe").metadata().ok()?.modified().ok()?;
    u64::try_from(written.duration_since(UNIX_EPOCH).ok()?.as_millis()).ok()
}

fn choice_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().map(|folder| folder.join(CHOICE_FILE)).ok()
}

fn read_choice(file: &Path) -> Option<Choice> {
    serde_json::from_slice(&std::fs::read(file).ok()?).ok()
}

fn write_choice(file: &Path, choice: Choice) -> std::io::Result<()> {
    if let Some(folder) = file.parent() { std::fs::create_dir_all(folder)?; }
    std::fs::write(file, serde_json::to_vec(&choice)?)
}

fn is_registered() -> bool {
    CURRENT_USER.open(RUN_KEY).and_then(|key| key.get_string(RUN_VALUE)).is_ok()
}

fn register() -> windows_registry::Result<()> {
    let program = std::env::current_exe().unwrap_or_default();
    CURRENT_USER.create(RUN_KEY)?.set_string(RUN_VALUE, format!("\"{}\" {BACKGROUND_ARGUMENT}", program.display()))
}

/// Brings the start with Windows back after an installation that has removed it.
fn keep_autostart(app: &AppHandle) {
    let (Some(installation), Some(file)) = (installation(), choice_file(app)) else { return };
    let before = read_choice(&file);
    if before.is_some_and(|choice| choice.is_lost(installation, is_registered())) {
        // Without a change of the file the next start tries again.
        if let Err(error) = register() { return journal::write(app, &format!("[AUTOSTART-ERROR] {error}")); }
        journal::write(app, "[AUTOSTART] Brought back after an installation.");
    }
    let now = Choice { on: is_registered(), installation };
    if before == Some(now) { return; }
    if let Err(error) = write_choice(&file, now) { journal::write(app, &format!("[AUTOSTART-ERROR] {error}")); }
}

/// Returns the state after the change.
#[tauri::command]
pub fn set_autostart(app: AppHandle, on: bool) -> Result<bool, String> {
    let change = || -> windows_registry::Result<()> {
        if on {
            register()?;
            // The user has just asked for it, so an older choice from Task Manager no longer counts.
            if let Ok(approved) = CURRENT_USER.options().read().write().open(APPROVED_KEY) { let _ = approved.remove_value(RUN_VALUE); }
        } else if is_registered() { CURRENT_USER.create(RUN_KEY)?.remove_value(RUN_VALUE)?; }
        Ok(())
    };
    if cfg!(debug_assertions) { return Err("Start z Windows działa tylko w zainstalowanej aplikacji.".into()); }
    change().map_err(|error| format!("Windows nie pozwolił zmienić listy programów startowych: {error}"))?;
    keep_autostart(&app);
    Ok(autostart())
}

/// Name, edition of the year and number, for example "Windows 11 25H2 (26200)".
#[tauri::command]
pub fn windows_version() -> Result<String, String> {
    let key = LOCAL_MACHINE.open("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion").map_err(|error| error.message())?;
    let read = |name: &str| key.get_string(name).unwrap_or_default();
    let build = read("CurrentBuild");
    // The name in the registry still says 10 on Windows 11.
    let name = if build.parse().is_ok_and(|build: u32| build >= 22000) { "11" } else { "10" };
    Ok(format!("Windows {name} {} ({build})", read("DisplayVersion")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_new_installation_brings_the_start_with_windows_back() {
        let on = Choice { on: true, installation: 1 };
        assert!(on.is_lost(2, false));
        assert!(!on.is_lost(1, false), "removed by the user");
        assert!(!on.is_lost(2, true), "kept by the update");
        assert!(!Choice { on: false, ..on }.is_lost(2, false), "never wanted");
    }

    #[test]
    fn the_choice_survives_in_its_file() {
        let folder = std::env::temp_dir().join(format!("masterhubx-autostart-{}", std::process::id()));
        let file = folder.join(CHOICE_FILE);
        assert_eq!(read_choice(&file), None);
        let choice = Choice { on: true, installation: 1_798_387_011_261 };
        write_choice(&file, choice).unwrap();
        assert_eq!(read_choice(&file), Some(choice));
        std::fs::write(&file, "{").unwrap();
        assert_eq!(read_choice(&file), None);
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn task_manager_marks_are_understood() {
        assert!(!is_disabled(&[2, 0, 0, 0]));
        assert!(is_disabled(&[3, 0, 0, 0, 1, 2]));
        assert!(!is_disabled(&[]));
    }
}
