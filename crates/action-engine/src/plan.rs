use crate::{parse_shortcut, Action, ActionType, Motion};

/// Volume change for one step of a dial or a knob, in percent.
const VOLUME_STEP: i32 = 2;
/// Small changes of the brightness are hard to see, and a monitor needs a moment for each of them.
const BRIGHTNESS_STEP: i32 = 5;
/// A fader sends up to 100 steps for a full slide, so its relative actions are slowed down.
const FADER_UNITS_PER_STEP: i32 = 4;
/// One notch of the wheel is too little for a press.
const SCROLL_PRESS: i32 = 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VolumeTarget { System, ActiveProgram, Microphone }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Screens { All, Main, Pointer }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Adjust {
    /// Percent points.
    By(i32),
    /// Percent, 0 to 100.
    To(u8),
}

/// What the executor has to do. Everything the user typed is already checked here.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Task {
    Open { target: String, arguments: String },
    OpenFolder(String),
    PowerShell(String),
    Shortcut(Vec<u16>),
    PlayPause,
    StopMedia,
    PreviousTrack,
    NextTrack,
    /// Plays a file, or stops it when it is still playing.
    Sound(String),
    ToggleMicrophone,
    Volume(VolumeTarget, Adjust),
    /// File name of the program, for example `Spotify.exe`.
    ProgramVolume(String, Adjust),
    Brightness(Screens, Adjust),
    Lock,
    Suspend { hibernate: bool },
    /// Up is positive.
    Scroll(i32),
    /// Closer is positive.
    Zoom(i32),
    /// Right arrow is positive.
    Arrow(i32),
    SwitchProfile(String),
    /// Page id, or `root`, `next`, `previous`, `parent`.
    OpenPage(String),
    /// Id of the macro.
    RunMacro(String),
    /// Starts or pauses the timer or the stopwatch of the control, or starts it over.
    Timer { reset: bool },
}

/// Longer times do not fit on a key.
const TIMER_MINUTES: std::ops::RangeInclusive<u32> = 1..=599;

/// `Ok(None)` means that this movement has no effect yet.
pub fn plan(action: &Action, motion: Motion) -> Result<Option<Task>, String> {
    let param = action.param.as_deref().unwrap_or_default().trim();
    let required = |message: &str| if param.is_empty() { Err(message.to_string()) } else { Ok(param.to_string()) };
    let adjust = match motion {
        Motion::Steps(steps) => Some(Adjust::By(steps * VOLUME_STEP)),
        Motion::Level { value, .. } => Some(Adjust::To(value.min(100))),
        Motion::Once | Motion::Reset => None,
    };
    let volume = |target| adjust.map(|adjust| Task::Volume(target, adjust));
    let moved = match motion {
        Motion::Steps(steps) => steps,
        Motion::Level { value, change } => crossed_steps(value, change),
        Motion::Once | Motion::Reset => 0,
    };
    let steps = |task: fn(i32) -> Task| (moved != 0).then(|| task(moved));
    // Once for a movement, also a fast one, because these are easy to overdo.
    let either = |back: &str, forward: &str| match moved.signum() {
        -1 => either_shortcut(back),
        1 => either_shortcut(forward),
        _ => Ok(None),
    };

    let shortcut = |keys: &str| parse_shortcut(keys).map(|keys| Some(Task::Shortcut(keys)));

    Ok(match action.kind {
        ActionType::App => { let (target, arguments) = split_command(&required("Wybierz program.")?)?; Some(Task::Open { target, arguments }) }
        ActionType::Folder => Some(Task::OpenFolder(unquote(&required("Wybierz folder.")?))),
        ActionType::Web => Some(Task::Open { target: web_address(&required("Wpisz adres strony.")?)?, arguments: String::new() }),
        ActionType::Script => {
            let file = unquote(&required("Wybierz plik skryptu.")?);
            Some(if file.to_lowercase().ends_with(".ps1") { Task::PowerShell(file) } else { Task::Open { target: file, arguments: String::new() } })
        }
        ActionType::Keys => Some(Task::Shortcut(parse_shortcut(param)?)),
        ActionType::Play => Some(Task::PlayPause),
        ActionType::Stop => Some(Task::StopMedia),
        ActionType::Previous => Some(Task::PreviousTrack),
        ActionType::Next => Some(Task::NextTrack),
        ActionType::Sound => Some(Task::Sound(unquote(&required("Wybierz plik dźwięku.")?))),
        ActionType::Undo => shortcut("Ctrl + Z")?,
        // Graphics programs use the other one.
        ActionType::Redo => shortcut(if param == "Ctrl + Shift + Z" { param } else { "Ctrl + Y" })?,
        ActionType::Copy => shortcut("Ctrl + C")?,
        ActionType::Cut => shortcut("Ctrl + X")?,
        ActionType::Paste => shortcut("Ctrl + V")?,
        ActionType::Desktop => shortcut(match param { "Poprzedni" => "Ctrl + Win + Left", "Pokaż pulpit" => "Win + D", _ => "Ctrl + Win + Right" })?,
        ActionType::Screenshot => shortcut(match param { "Cały ekran do pliku" => "Win + PrintScreen", "Aktywne okno do schowka" => "Alt + PrintScreen", _ => "Win + Shift + S" })?,
        ActionType::ZoomIn => Some(Task::Zoom(1)),
        ActionType::ZoomOut => Some(Task::Zoom(-1)),
        ActionType::ScrollUp => Some(Task::Scroll(SCROLL_PRESS)),
        ActionType::ScrollDown => Some(Task::Scroll(-SCROLL_PRESS)),
        ActionType::Mute => Some(Task::ToggleMicrophone),
        ActionType::Profile => Some(Task::SwitchProfile(required("Wybierz profil.")?)),
        ActionType::Page | ActionType::KeyFolder => Some(Task::OpenPage(required("Wybierz stronę.")?)),
        ActionType::Screen => None,
        ActionType::Timer if !param.parse().is_ok_and(|minutes| TIMER_MINUTES.contains(&minutes)) => return Err("Wpisz liczbę minut od 1 do 599.".into()),
        ActionType::Timer | ActionType::Stopwatch => Some(Task::Timer { reset: motion == Motion::Reset }),
        ActionType::AppVolume => {
            let path = unquote(&required("Wybierz program.")?);
            let name = path.rsplit(['\\', '/']).next().unwrap_or_default().to_string();
            if !name.to_lowercase().ends_with(".exe") { return Err("Wybierz plik programu z końcówką .exe.".into()); }
            adjust.map(|adjust| Task::ProgramVolume(name, adjust))
        }
        ActionType::Volume => volume(if param == "Aktywny program" { VolumeTarget::ActiveProgram } else { VolumeTarget::System }),
        ActionType::Microphone => volume(VolumeTarget::Microphone),
        ActionType::Brightness => {
            let screens = match param { "Główny ekran" => Screens::Main, "Ekran z kursorem" => Screens::Pointer, _ => Screens::All };
            let adjust = if let Motion::Steps(steps) = motion { Some(Adjust::By(steps * BRIGHTNESS_STEP)) } else { adjust };
            adjust.map(|adjust| Task::Brightness(screens, adjust))
        }
        ActionType::Lock => Some(Task::Lock),
        ActionType::Sleep => Some(Task::Suspend { hibernate: param == "Hibernuj" }),
        ActionType::Scroll => steps(|steps| Task::Scroll(-steps)),
        ActionType::Zoom => steps(Task::Zoom),
        ActionType::Timeline => steps(Task::Arrow),
        ActionType::TurnTrack => match moved.signum() { -1 => Some(Task::PreviousTrack), 1 => Some(Task::NextTrack), _ => None },
        ActionType::TurnUndo => either("Ctrl + Z", "Ctrl + Y")?,
        ActionType::TurnDesktop => either("Ctrl + Win + Left", "Ctrl + Win + Right")?,
        ActionType::TurnKeys => {
            let (back, forward) = param.split_once('|').unwrap_or((param, ""));
            if back.trim().is_empty() && forward.trim().is_empty() { return Err("Ustaw skrót klawiszowy.".into()); }
            // Both are checked, so that a mistake shows before anything is turned.
            either_shortcut(back)?;
            either_shortcut(forward)?;
            either(back, forward)?
        }
        ActionType::Macro => Some(Task::RunMacro(required("Wybierz makro.")?)),
        ActionType::Record | ActionType::Scene => {
            return Err("Ta akcja jeszcze nie działa. Pojawi się w kolejnej wersji.".into());
        }
    })
}

/// One direction may have no shortcut.
fn either_shortcut(keys: &str) -> Result<Option<Task>, String> {
    if keys.trim().is_empty() { return Ok(None); }
    parse_shortcut(keys).map(|keys| Some(Task::Shortcut(keys)))
}

/// Counts whole steps crossed by a fader, so slow and fast slides give the same total.
fn crossed_steps(value: u8, change: i32) -> i32 {
    let value = i32::from(value);
    value / FADER_UNITS_PER_STEP - (value - change) / FADER_UNITS_PER_STEP
}

fn unquote(text: &str) -> String {
    text.trim_matches('"').trim().to_string()
}

/// `"C:\a b\x.exe" --flag` has arguments; without quotes the whole text is the program.
fn split_command(text: &str) -> Result<(String, String), String> {
    let Some(rest) = text.strip_prefix('"') else { return Ok((text.to_string(), String::new())); };
    let (target, arguments) = rest.split_once('"').ok_or("Brakuje drugiego cudzysłowu w ścieżce programu.")?;
    if target.trim().is_empty() { return Err("Wybierz program.".into()); }
    Ok((target.trim().to_string(), arguments.trim().to_string()))
}

/// Only web pages: other schemes could start programs.
fn web_address(text: &str) -> Result<String, String> {
    let wrong = || format!("To nie jest adres strony: „{text}”.");
    let address = if text.contains("://") { text.to_string() } else { format!("https://{text}") };
    let (scheme, rest) = address.split_once("://").ok_or_else(wrong)?;
    let known = scheme.eq_ignore_ascii_case("https") || scheme.eq_ignore_ascii_case("http");
    if !known || rest.is_empty() || rest.starts_with('/') || address.chars().any(|c| c.is_whitespace() || c.is_control() || c == '"') { return Err(wrong()); }
    Ok(address)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn task(kind: ActionType, param: &str, motion: Motion) -> Result<Option<Task>, String> {
        plan(&Action { kind, param: Some(param.into()) }, motion)
    }
    fn open(target: &str, arguments: &str) -> Result<Option<Task>, String> {
        Ok(Some(Task::Open { target: target.into(), arguments: arguments.into() }))
    }

    #[test]
    fn programs_may_have_arguments_in_the_quoted_form() {
        assert_eq!(task(ActionType::App, r"C:\Program Files\OBS\obs64.exe", Motion::Once), open(r"C:\Program Files\OBS\obs64.exe", ""));
        assert_eq!(task(ActionType::App, r#""C:\a b\x.exe" --start "y z""#, Motion::Once), open(r"C:\a b\x.exe", r#"--start "y z""#));
        assert!(task(ActionType::App, r#""C:\a b"#, Motion::Once).is_err());
        assert_eq!(task(ActionType::App, "  ", Motion::Once), Err("Wybierz program.".into()));
    }

    #[test]
    fn only_web_addresses_are_opened() {
        assert_eq!(task(ActionType::Web, "youtube.com/feed", Motion::Once), open("https://youtube.com/feed", ""));
        assert_eq!(task(ActionType::Web, "http://localhost:8080", Motion::Once), open("http://localhost:8080", ""));
        for wrong in ["file:///C:/Windows/notepad.exe", "ms-settings://x", "https://", "a b.pl", ""] {
            assert!(task(ActionType::Web, wrong, Motion::Once).is_err(), "{wrong}");
        }
    }

    #[test]
    fn scripts_choose_the_right_program() {
        assert_eq!(task(ActionType::Script, r"C:\a.PS1", Motion::Once), Ok(Some(Task::PowerShell(r"C:\a.PS1".into()))));
        assert_eq!(task(ActionType::Script, r"C:\a.bat", Motion::Once), open(r"C:\a.bat", ""));
    }

    #[test]
    fn volume_follows_steps_and_fader_position() {
        assert_eq!(task(ActionType::Volume, "Cały system", Motion::Steps(-3)), Ok(Some(Task::Volume(VolumeTarget::System, Adjust::By(-6)))));
        assert_eq!(task(ActionType::Volume, "Aktywny program", Motion::Level { value: 40, change: 1 }), Ok(Some(Task::Volume(VolumeTarget::ActiveProgram, Adjust::To(40)))));
        assert_eq!(task(ActionType::Microphone, "", Motion::Level { value: 0, change: -1 }), Ok(Some(Task::Volume(VolumeTarget::Microphone, Adjust::To(0)))));
    }

    #[test]
    fn program_volume_keeps_its_program() {
        let expected = Ok(Some(Task::ProgramVolume("Spotify.exe".into(), Adjust::To(30))));
        for param in ["Spotify.exe", r"C:\Users\a b\Spotify.exe", r#""C:\x\Spotify.exe""#] {
            assert_eq!(task(ActionType::AppVolume, param, Motion::Level { value: 30, change: 1 }), expected);
        }
        assert_eq!(task(ActionType::AppVolume, "", Motion::Steps(1)), Err("Wybierz program.".into()));
        assert!(task(ActionType::AppVolume, r"C:\x\Spotify.lnk", Motion::Steps(1)).is_err());
        assert_eq!(task(ActionType::Page, "next", Motion::Once), Ok(Some(Task::OpenPage("next".into()))));
        assert_eq!(task(ActionType::KeyFolder, "page-1", Motion::Once), Ok(Some(Task::OpenPage("page-1".into()))));
    }

    #[test]
    fn slow_and_fast_slides_scroll_the_same_distance() {
        let slow: i32 = (1..=100u8).map(|value| crossed_steps(value, 1)).sum();
        assert_eq!(slow, 25);
        assert_eq!(crossed_steps(100, 100), 25);
        assert_eq!(crossed_steps(0, -100), -25);
        assert_eq!(task(ActionType::Zoom, "", Motion::Level { value: 2, change: 1 }), Ok(None));
        assert_eq!(task(ActionType::Scroll, "", Motion::Steps(1)), Ok(Some(Task::Scroll(-1))));
    }

    #[test]
    fn a_timer_needs_a_whole_number_of_minutes() {
        assert_eq!(task(ActionType::Timer, "25", Motion::Once), Ok(Some(Task::Timer { reset: false })));
        assert_eq!(task(ActionType::Stopwatch, "", Motion::Reset), Ok(Some(Task::Timer { reset: true })));
        for wrong in ["", "0", "600", "1.5", "-3", "x"] { assert!(task(ActionType::Timer, wrong, Motion::Once).is_err(), "{wrong}"); }
        assert_eq!(task(ActionType::Screen, "", Motion::Once), Ok(None));
    }

    #[test]
    fn ready_shortcuts_press_their_keys() {
        let keys = |kind, param| match task(kind, param, Motion::Once) { Ok(Some(Task::Shortcut(keys))) => keys, other => panic!("{other:?}") };
        assert_eq!(keys(ActionType::Undo, ""), [0x11, 0x5A]);
        assert_eq!((keys(ActionType::Redo, ""), keys(ActionType::Redo, "Ctrl + Shift + Z")), (vec![0x11, 0x59], vec![0x11, 0x10, 0x5A]));
        assert_eq!([ActionType::Copy, ActionType::Cut, ActionType::Paste].map(|kind| keys(kind, "")[1]), [0x43, 0x58, 0x56]);
        assert_eq!(["Następny", "Poprzedni", "Pokaż pulpit"].map(|param| keys(ActionType::Desktop, param)), [vec![0x11, 0x5B, 0x27], vec![0x11, 0x5B, 0x25], vec![0x5B, 0x44]]);
        assert_eq!(["Wybrany fragment", "Cały ekran do pliku", "Aktywne okno do schowka"].map(|param| keys(ActionType::Screenshot, param)), [vec![0x5B, 0x10, 0x53], vec![0x5B, 0x2C], vec![0x12, 0x2C]]);
    }

    #[test]
    fn a_turn_chooses_between_two_actions() {
        let keys = |keys: &[u16]| Ok(Some(Task::Shortcut(keys.to_vec())));
        assert_eq!([-3, 2].map(|steps| task(ActionType::TurnTrack, "", Motion::Steps(steps))), [Ok(Some(Task::PreviousTrack)), Ok(Some(Task::NextTrack))]);
        assert_eq!([-1, 1].map(|steps| task(ActionType::TurnUndo, "", Motion::Steps(steps))), [keys(&[0x11, 0x5A]), keys(&[0x11, 0x59])]);
        assert_eq!([-1, 1].map(|steps| task(ActionType::TurnDesktop, "", Motion::Steps(steps))), [keys(&[0x11, 0x5B, 0x25]), keys(&[0x11, 0x5B, 0x27])]);
        assert_eq!([-1, 1].map(|steps| task(ActionType::TurnKeys, "[ | Shift + ]", Motion::Steps(steps))), [keys(&[0xDB]), keys(&[0x10, 0xDD])]);
        assert_eq!([-1, 1].map(|steps| task(ActionType::TurnKeys, " | F5", Motion::Steps(steps))), [Ok(None), keys(&[0x74])]);
        for wrong in ["", " | ", "A | Qq"] { assert!(task(ActionType::TurnKeys, wrong, Motion::Steps(-1)).is_err(), "{wrong}"); }
        assert_eq!(task(ActionType::TurnTrack, "", Motion::Level { value: 2, change: 1 }), Ok(None));
    }

    #[test]
    fn a_press_scrolls_zooms_and_plays() {
        for (kind, expected) in [(ActionType::ScrollUp, Task::Scroll(3)), (ActionType::ScrollDown, Task::Scroll(-3)), (ActionType::ZoomIn, Task::Zoom(1)), (ActionType::ZoomOut, Task::Zoom(-1)),
            (ActionType::Stop, Task::StopMedia), (ActionType::Previous, Task::PreviousTrack)] {
            assert_eq!(task(kind, "", Motion::Once), Ok(Some(expected)));
        }
        assert_eq!(task(ActionType::Sound, r#""C:\a b\x.mp3""#, Motion::Once), Ok(Some(Task::Sound(r"C:\a b\x.mp3".into()))));
        assert_eq!(task(ActionType::Sound, "", Motion::Once), Err("Wybierz plik dźwięku.".into()));
    }

    #[test]
    fn brightness_and_power_follow_their_setting() {
        assert_eq!(task(ActionType::Brightness, "Wszystkie ekrany", Motion::Steps(-2)), Ok(Some(Task::Brightness(Screens::All, Adjust::By(-10)))));
        assert_eq!(task(ActionType::Brightness, "Ekran z kursorem", Motion::Level { value: 40, change: 1 }), Ok(Some(Task::Brightness(Screens::Pointer, Adjust::To(40)))));
        assert_eq!(task(ActionType::Lock, "", Motion::Once), Ok(Some(Task::Lock)));
        assert_eq!(["Uśpij", "Hibernuj"].map(|param| task(ActionType::Sleep, param, Motion::Once)), [false, true].map(|hibernate| Ok(Some(Task::Suspend { hibernate }))));
    }

    #[test]
    fn unfinished_actions_say_so() {
        assert_eq!(task(ActionType::Macro, "m", Motion::Once), Ok(Some(Task::RunMacro("m".into()))));
        for kind in [ActionType::Record, ActionType::Scene] {
            assert!(task(kind, "x", Motion::Once).unwrap_err().contains("jeszcze nie działa"));
        }
    }
}
