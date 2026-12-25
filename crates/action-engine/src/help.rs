//! Modules that help on their own: a free knob takes the program that plays, a held key lends its value to the dial, and the dial may have a guest.
//!
//! The rules come from `grip.rs`, `catch.rs` and `moments.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::{Action, ActionType, Bindings};
use serde::Serialize;
use std::time::{Duration, Instant};

/// A press this long, or one with the dial turned, does not start the action of the key.
pub(crate) const SHOWS_AFTER: Duration = Duration::from_millis(350);
/// Turning that began before a guest came still belongs to the dial.
pub(crate) const MEANT_BEFORE: Duration = Duration::from_millis(600);

/// A held key whose value the dial changes.
pub(crate) struct Grip {
    pub control: String,
    pub lends: Action,
    pub since: Instant,
    pub turned: bool,
    /// The dial already shows the value.
    pub told: bool,
}

impl Grip {
    pub fn shows(&self, now: Instant) -> bool { self.turned || now >= self.shows_at() }
    pub fn shows_at(&self) -> Instant { self.since + SHOWS_AFTER }
}

/// The value that belongs to what the key does.
pub(crate) fn lends(action: &Action) -> Option<Action> {
    let first = action.param.as_deref().unwrap_or_default().split('\n').next().unwrap_or_default();
    let (kind, param) = match action.kind {
        ActionType::App => (ActionType::AppVolume, program_of(first)?),
        ActionType::Mute if !action.is_held() => (ActionType::Microphone, ""),
        ActionType::MuteProgram => (ActionType::AppVolume, program_of(first)?),
        ActionType::ObsMute if !first.is_empty() => (ActionType::ObsVolume, first),
        ActionType::SoundDevice if first == "Mikrofon" => (ActionType::Microphone, ""),
        ActionType::SoundDevice => (ActionType::Volume, "Cały system"),
        ActionType::MonitorInput => (ActionType::Brightness, "Wszystkie ekrany"),
        ActionType::ModuleLight => (ActionType::ModuleBrightness, "Podświetlenie"),
        _ => return None,
    };
    Some(Action { fast: true, ..Action::new(kind, param) })
}

/// A command as `Program.exe`, `"C:\a b\Program.exe" --argument` or a full path. Folders and documents have no volume.
fn program_of(command: &str) -> Option<&str> {
    let path = command.trim().strip_prefix('"').and_then(|rest| rest.split('"').next()).unwrap_or(command.trim());
    let name = path.rsplit(['\\', '/']).next()?.to_lowercase();
    (name.ends_with(".exe") && name != "explorer.exe").then_some(path)
}

/// What a free knob does with the program it has taken. The user's own actions stay.
pub(crate) fn caught(own: Option<&Bindings>, program: &str) -> Bindings {
    let mut bindings = own.cloned().unwrap_or_default();
    if bindings.turn.is_none() { bindings.turn = Some(Action { fast: true, ..Action::new(ActionType::AppVolume, program) }); }
    if bindings.press.is_none() && bindings.hold.is_none() && bindings.double.is_none() { bindings.press = Some(Action::new(ActionType::MuteProgram, program)); }
    bindings
}

/// What happens to the dial while it shows something else than its own screen.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "type", content = "steps")]
pub enum GuestInput { Down, Up, Turn(i32) }

/// The dial shows a call, a screenshot or something similar, and its movements go there.
#[derive(Default)]
pub(crate) struct Guest {
    pub here: bool,
    pub down: bool,
    /// The last turn that belonged to the dial itself.
    pub own_turn: Option<Instant>,
    pub inputs: Vec<GuestInput>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_lends_what_belongs_to_it() {
        let lent = |kind, param| lends(&Action::new(kind, param)).map(|action| (action.kind, action.param.unwrap()));
        assert_eq!(lent(ActionType::App, r#""C:\a b\Spotify.exe" --x"#), Some((ActionType::AppVolume, r"C:\a b\Spotify.exe".into())));
        assert_eq!(lent(ActionType::ObsMute, "Mikrofon\nWycisz"), Some((ActionType::ObsVolume, "Mikrofon".into())));
        for (kind, param) in [(ActionType::App, r"C:\Windows\explorer.exe"), (ActionType::App, r"C:\x\a.pdf"), (ActionType::Play, ""), (ActionType::Mute, "Mów, gdy trzymasz"), (ActionType::ObsMute, "")] {
            assert_eq!(lent(kind, param), None, "{param}");
        }
    }

    #[test]
    fn a_free_knob_keeps_the_actions_of_the_user() {
        assert_eq!(caught(None, "a.exe").press.unwrap().kind, ActionType::MuteProgram);
        let own = Bindings { hold: Some(Action::new(ActionType::Play, "")), ..Default::default() };
        let caught = caught(Some(&own), "a.exe");
        assert_eq!((caught.press, caught.hold, caught.turn.unwrap().kind), (None, own.hold, ActionType::AppVolume));
    }
}
