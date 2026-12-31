#![cfg(windows)]
//! Performs tasks in Windows. Everything here acts on the user's session, so it runs only for assigned actions.

mod alarm;
mod arrange;
mod away;
mod brightness;
mod camera;
mod claude;
mod clips;
mod command;
mod console;
mod crank;
mod devices;
mod dialog;
mod downloads;
mod games;
mod ending;
mod idle;
mod input;
mod installed;
mod media;
mod muse;
mod monitor_input;
mod music;
mod tones;
mod peek;
mod pictures;
mod pipe;
mod place;
mod player;
mod popup;
mod power;
mod power_events;
mod programs;
mod record;
mod saved_clip;
mod screenshot;
mod secret;
mod shell;
mod sign_in;
mod sound;
mod store;
mod tabs;
mod text;
mod web;
mod whatsapp;
pub use web::{exchange, exchange_file, read_address, read_text, site_icon, Answer};

pub use alarm::set_alarm;
pub use arrange::{open_windows, remember_windows, screen_count, OpenWindow};
pub use away::{come_back, go_away, Away};
pub use brightness::{BrightnessControl, Dial as ScreenDial};
pub use camera::{camera_values, cameras, CameraControl, CameraLevel, CameraNews, CameraValue};
pub use claude::{ai_process, is_running, new_session, new_session_in_terminal, session_in_front, show_session, write_in_application};
pub use console::{interrupt_console, type_into_console};
pub use clips::{ClipKeeper, ClipKind, Clip};
pub use command::read_command;
pub use crank::{front_window, repeat_in, short_round, undo_in};
pub use muse::{film_avatar, has_muse, AVATAR};
pub use pictures::{still, LivePictures, Picture, View};
pub use pipe::{ask_pipe, serve_pipe, Answerer};
pub use ending::{exit_code, session_ends, watch_page, PageTrouble};
pub use games::{game_cover, installed_games, Game};
pub use idle::{idle_time, is_locked, on_battery, screen_is_taken};
pub use music::{hear_music, music_pulse, music_tones, Listener};
pub use tones::Tones;
pub use input::play;
pub use monitor_input::monitor_input;
pub use installed::{command_file, installed_programs, program_icon, Icon, Installed};
pub use popup::VolumePopup;
pub use power_events::{watch as watch_power, PowerEvent};
pub use record::{set_click_area, Recording, StopShortcut};
pub use downloads::{is_document, open_download, DownloadWatcher};
pub use screenshot::{ClipboardWatcher, Copied};
pub use devices::{list_devices, DeviceList, SoundDevice};
pub use dialog::{pick, PickKind};
pub use media::{MediaWatcher, SeekControl, Song};
pub use programs::{front, front_and_title, open_programs, running_programs, Front};
pub use whatsapp::{is_installed as whatsapp_installed, UnreadWatcher};
pub use sign_in::{forget_all_sign_in_starts, forget_sign_in_start, sign_in_start, start_at_sign_in, SignInStart};
pub use secret::{random_token, read_secret, store_secret};
pub use place::{place_in_front, Place as FrontPlace};
pub use saved_clip::is_whole as is_whole_file;
pub use store::{is_from_store, path_for_others, program_for_others, set_start_at_sign_in, started_at_sign_in, starts_at_sign_in};
pub use tabs::{browser_tabs, BrowserTab};
pub use sound::{audio_programs, heard, CallWatcher, Heard, microphone_muted, set_other_volume, set_program_volume};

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
    matches!(task, Task::PlaceWindow(_) | Task::WindowSet { .. } | Task::ShowWindow(_) | Task::PasteClip(_) | Task::ClearClips | Task::SaveClip { .. } | Task::OpenClips { .. } | Task::ShowPage { .. } | Task::ShowTab(_) | Task::CloseTab(_) | Task::Open { .. } | Task::Show { .. } | Task::Game(_) | Task::OpenFolder(_) | Task::PowerShell(_) | Task::Sound { .. } | Task::TurnInput { .. } | Task::Http { .. } | Task::Text(_) | Task::CopyText(_) | Task::Suspend { .. }
        | Task::PlayPause | Task::PreviousTrack | Task::NextTrack | Task::Shuffle | Task::Repeat | Task::SoundDevice { .. } | Task::MonitorInput { .. } | Task::WhatsApp(_))
}

pub fn perform(task: &Task) -> Result<(), String> {
    match task {
        Task::Open { target, arguments } => shell::open(target, arguments),
        Task::Show { target, arguments, again } => shell::show_or_open(target, arguments, *again),
        Task::Game(start) => shell::show_or_start_game(start),
        Task::OpenFolder(path) => shell::open_folder(path),
        Task::PowerShell(path) => shell::run_powershell(path),
        Task::Http { method, headers, address, body } => web::send(method, headers, address, body),
        Task::Shortcut(keys) => input::press(keys),
        Task::GameShortcut(keys) => input::press_as_keyboard(keys),
        Task::HoldKeys { keys, down, game } => input::hold(keys, *down, *game),
        Task::WhatsApp(task) => whatsapp::perform(task),
        Task::Text(text) => text::type_text(text),
        Task::CopyText(text) => clips::copy(&text::filled(text)),
        Task::PlayPause => media::command(media::Command::PlayPause),
        Task::StopMedia => input::press(&[input::MEDIA_STOP]),
        Task::PreviousTrack => media::command(media::Command::Previous),
        Task::Sound { path, volume, again, device } => player::press(path, *volume, *again, device),
        Task::StopSounds => { player::stop_all(); Ok(()) }
        Task::NextTrack => media::command(media::Command::Next),
        Task::Shuffle => media::shuffle(),
        Task::Repeat => media::repeat(),
        Task::Seek(_) => Err("Utwór przewija osobny wątek.".into()),
        Task::Arrow(steps) => input::repeat(if *steps > 0 { input::RIGHT } else { input::LEFT }, steps.unsigned_abs()),
        Task::Scroll(steps) => input::wheel(*steps, false),
        Task::ScrollSideways(steps) => input::wheel_sideways(*steps),
        Task::TurnInput { monitor, inputs, steps } => monitor_input::turn(*monitor, inputs, *steps),
        Task::Zoom(steps) => input::wheel(*steps, true),
        Task::Lock => power::lock(),
        Task::Leave(way) => power::leave(*way),
        Task::PlaceWindow(place) => arrange::place_front(*place),
        Task::WindowSet { others_away, windows } => arrange::show_set(*others_away, windows),
        Task::ShowWindow(window) => arrange::show_window(window),
        Task::PeekWindow(window) => peek::peek(window.as_ref()),
        Task::PasteClip(place) => clips::paste(*place),
        Task::PinClip(place) => clips::pin(*place),
        Task::ClearClips => clips::clear(),
        Task::ShowTab(tab) => tabs::show(tab),
        Task::ShowPage { address, title } => if place::show_page(address, title) { Ok(()) } else { shell::open(address, "") },
        Task::OpenClips { recorder, folder } => shell::open_folder(&saved_clip::folder_of(*recorder, folder.as_deref())?.to_string_lossy()),
        Task::SaveClip { recorder, keys, folder } => saved_clip::save(*recorder, keys, folder.as_deref()),
        Task::CloseTab(tab) => tabs::close(tab),
        Task::Suspend { hibernate } => power::suspend(*hibernate),
        Task::MuteMicrophone(muted) => sound::mute_microphone(*muted),
        Task::SoundDevice { input, first, second } => devices::choose(*input, first, second),
        Task::MonitorInput { monitor, first, second } => monitor_input::choose(*monitor, *first, *second),
        Task::Volume(target, adjust) => sound::set_volume(*target, *adjust),
        // `false` means that the program is closed. That is not an error: the control stays assigned to it.
        Task::ProgramVolume(program, adjust) => set_program_volume(program, *adjust).map(|_| ()),
        Task::MuteProgram(program, muted) => sound::mute_program(program, *muted),
        Task::OtherPrograms { except, adjust } => set_other_volume(except, *adjust),
        Task::Brightness(..) | Task::MonitorVolume(..) => Err("Jasność zmienia osobny wątek.".into()),
        Task::Camera(_) => Err("Kamerę ustawia osobny wątek.".into()),
        Task::Obs(_) | Task::Home(_) | Task::Spotify(_) | Task::Claude(_) | Task::Twitch(_) | Task::Streamlabs(_) => Err("Polecenia dla innych programów idą przez połączenia z nimi.".into()),
        Task::OpenSheet(_) | Task::Assistant { .. } | Task::OtherSide | Task::KeepPlace | Task::NightMode(_) | Task::Crank | Task::Feed | Task::SwitchProfile(_) | Task::OpenPage { .. } | Task::Prompts(_) | Task::Playlists(_) | Task::BrowseTabs(_) | Task::RunMacro(_) | Task::Timer { .. } | Task::ModuleBrightness { .. } | Task::ModuleLight(_) | Task::AutoProfiles(_) | Task::NextTurn | Task::Away => Err("Profile, strony, makra, minutniki i moduły zmienia aplikacja, nie Windows.".into()),
    }
}
