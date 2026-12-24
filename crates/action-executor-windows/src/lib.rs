#![cfg(windows)]
//! Performs tasks in Windows. Everything here acts on the user's session, so it runs only for assigned actions.

mod alarm;
mod brightness;
mod dialog;
mod input;
mod installed;
mod player;
mod popup;
mod power;
mod programs;
mod record;
mod secret;
mod shell;
mod sound;
mod text;
mod web;
pub use web::site_icon;

pub use alarm::set_alarm;
pub use brightness::BrightnessControl;
pub use input::play;
pub use installed::{installed_programs, program_icon, Icon, Installed};
pub use popup::VolumePopup;
pub use record::{set_click_area, Recording, StopShortcut};
pub use dialog::{pick, PickKind};
pub use programs::{front, front_and_title, open_programs, running_programs, Front};
pub use secret::{random_token, read_secret, store_secret};
pub use sound::{audio_programs, microphone_muted, set_other_volume, set_program_volume};

use action_engine::Task;

/// Prepares the calling thread for sound control. Call once on the thread that uses `perform`.
pub fn init_thread() {
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
    // SAFETY: COM stays initialized for the life of the thread. A repeated call is harmless.
    let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
}

/// Current level in percent of what the task changes. Muted sound counts as 0. `None` when there is nothing to read.
pub fn level(task: &Task) -> Option<u8> {
    match task {
        Task::Volume(target, _) => sound::level(*target),
        Task::ProgramVolume(program, _) => sound::program_level(program),
        Task::OtherPrograms { except, .. } => sound::other_level(except),
        _ => None,
    }
}

/// What this computer cannot do, before the task is tried.
pub fn problem(task: &Task) -> Option<String> {
    match task {
        Task::Suspend { hibernate } => power::problem(*hibernate),
        _ => None,
    }
}

/// Starting a program may take seconds, so such tasks belong on their own thread.
pub fn is_slow(task: &Task) -> bool {
    matches!(task, Task::Open { .. } | Task::OpenFolder(_) | Task::PowerShell(_) | Task::Sound(_) | Task::Http { .. } | Task::Text(_) | Task::Suspend { .. })
}

pub fn perform(task: &Task) -> Result<(), String> {
    match task {
        Task::Open { target, arguments } => shell::open(target, arguments),
        Task::OpenFolder(path) => shell::open_folder(path),
        Task::PowerShell(path) => shell::run_powershell(path),
        Task::Http { method, address, body } => web::send(method, address, body),
        Task::Shortcut(keys) => input::press(keys),
        Task::Text(text) => text::type_text(text),
        Task::PlayPause => input::press(&[input::MEDIA_PLAY_PAUSE]),
        Task::StopMedia => input::press(&[input::MEDIA_STOP]),
        Task::PreviousTrack => input::press(&[input::MEDIA_PREVIOUS]),
        Task::Sound(path) => player::toggle(path),
        Task::NextTrack => input::press(&[input::MEDIA_NEXT]),
        Task::Arrow(steps) => input::repeat(if *steps > 0 { input::RIGHT } else { input::LEFT }, steps.unsigned_abs()),
        Task::Scroll(steps) => input::wheel(*steps, false),
        Task::Zoom(steps) => input::wheel(*steps, true),
        Task::Lock => power::lock(),
        Task::Suspend { hibernate } => power::suspend(*hibernate),
        Task::ToggleMicrophone => sound::toggle_microphone(),
        Task::Volume(target, adjust) => sound::set_volume(*target, *adjust),
        // `false` means that the program is closed. That is not an error: the control stays assigned to it.
        Task::ProgramVolume(program, adjust) => set_program_volume(program, *adjust).map(|_| ()),
        Task::OtherPrograms { except, adjust } => set_other_volume(except, *adjust),
        Task::Brightness(..) => Err("Jasność zmienia osobny wątek.".into()),
        Task::Obs(_) => Err("Polecenia dla OBS idą przez połączenie z OBS.".into()),
        Task::SwitchProfile(_) | Task::OpenPage(_) | Task::RunMacro(_) | Task::Timer { .. } => Err("Profile, strony, makra i minutniki zmienia aplikacja, nie Windows.".into()),
    }
}
