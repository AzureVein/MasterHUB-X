use crate::{parse_shortcut, Action, ActionType, Motion};

/// Volume change for one step of a dial or a knob, in percent.
const VOLUME_STEP: i32 = 2;
/// A fader sends up to 100 steps for a full slide, so its relative actions are slowed down.
const FADER_UNITS_PER_STEP: i32 = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VolumeTarget { System, ActiveProgram, Microphone }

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
    NextTrack,
    ToggleMicrophone,
    Volume(VolumeTarget, Adjust),
    /// File name of the program, for example `Spotify.exe`.
    ProgramVolume(String, Adjust),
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
    let steps = |task: fn(i32) -> Task| {
        let steps = match motion {
            Motion::Steps(steps) => steps,
            Motion::Level { value, change } => crossed_steps(value, change),
            Motion::Once | Motion::Reset => 0,
        };
        (steps != 0).then(|| task(steps))
    };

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
        ActionType::Next => Some(Task::NextTrack),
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
        ActionType::Scroll => steps(|steps| Task::Scroll(-steps)),
        ActionType::Zoom => steps(Task::Zoom),
        ActionType::Timeline => steps(Task::Arrow),
        ActionType::Macro => Some(Task::RunMacro(required("Wybierz makro.")?)),
        ActionType::Record | ActionType::Scene | ActionType::Brightness => {
            return Err("Ta akcja jeszcze nie działa. Pojawi się w kolejnej wersji.".into());
        }
    })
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
    fn unfinished_actions_say_so() {
        assert_eq!(task(ActionType::Macro, "m", Motion::Once), Ok(Some(Task::RunMacro("m".into()))));
        for kind in [ActionType::Record, ActionType::Scene, ActionType::Brightness] {
            assert!(task(kind, "x", Motion::Once).unwrap_err().contains("jeszcze nie działa"));
        }
    }
}
