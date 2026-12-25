//! Somebody comes in: the microphone goes silent, players stop, windows go away and what still sounds is muted. Later everything comes back but the microphone.
//!
//! Based on `hush.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::programs::{window_list, Window};
use crate::{media, sound};
use action_engine::Switch;
use serde::{Deserialize, Serialize};
use std::thread;
use std::time::Duration;
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::{ShowWindowAsync, SW_RESTORE, SW_SHOWMINNOACTIVE};

/// Players need a moment to stop. Only what sounds after it is muted.
const STOPPING: Duration = Duration::from_millis(400);
/// Between the windows that come back, so that their order stays the same.
const ORDER: Duration = Duration::from_millis(30);

/// What has to come back.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Away {
    /// The one in front comes first.
    windows: Vec<(isize, String)>,
    players: Vec<String>,
    silenced: Vec<String>,
}

/// `keep` gets the list before each change, so that it is not lost when the application ends meanwhile.
pub fn go_away(mut keep: impl FnMut(&Away)) -> Away {
    // Without a microphone there is nothing to mute.
    let _ = sound::mute_microphone(Switch::On);
    let mut away = Away { windows: visible(&window_list()), players: media::playing_players(), silenced: Vec::new() };
    keep(&away);
    for player in &away.players { media::set_playing(player, false); }
    for (window, _) in away.windows.iter().rev() { set_minimized(*window, true); }
    thread::sleep(STOPPING);
    away.silenced = loud(&sound::heard());
    keep(&away);
    for program in &away.silenced { let _ = sound::mute_program(program, Switch::On); }
    away
}

/// Returns whether the microphone is still muted.
pub fn come_back(away: &Away) -> bool {
    for window in returning(&away.windows, &window_list()) {
        set_minimized(window, false);
        thread::sleep(ORDER);
    }
    for program in &away.silenced { let _ = sound::mute_program(program, Switch::Off); }
    for player in &away.players { media::set_playing(player, true); }
    sound::microphone_muted() == Some(true)
}

impl Away {
    /// After a restart: whether there is still something to bring back.
    pub fn is_going_on(&self) -> bool { !returning(&self.windows, &window_list()).is_empty() }
}

fn visible(windows: &[Window]) -> Vec<(isize, String)> {
    windows.iter().filter(|window| !window.minimized).map(|window| (window.id, window.program.clone())).collect()
}

/// From the back to the front. The user may have closed or opened some of them, and Windows gives old numbers to new windows.
fn returning(kept: &[(isize, String)], now: &[Window]) -> Vec<isize> {
    kept.iter().rev().filter(|(id, program)| now.iter().any(|window| window.id == *id && window.minimized && window.program == *program)).map(|(id, _)| *id).collect()
}

fn loud(heard: &[sound::Heard]) -> Vec<String> {
    let mut programs: Vec<String> = heard.iter().filter(|sound| sound.loud && !sound.muted).map(|sound| crate::programs::file_name(&sound.path).to_string()).collect();
    programs.sort();
    programs.dedup();
    programs
}

fn set_minimized(window: isize, down: bool) {
    // SAFETY: a plain call that does not wait. A window that is gone only fails.
    let _ = unsafe { ShowWindowAsync(HWND(window as *mut _), if down { SW_SHOWMINNOACTIVE } else { SW_RESTORE }) };
}

#[cfg(test)]
mod tests {
    use super::*;

    fn window(id: isize, program: &str, minimized: bool) -> Window { Window { id, program: program.into(), minimized } }

    #[test]
    fn only_what_was_put_away_comes_back() {
        let before = [window(1, "a.exe", false), window(2, "b.exe", true), window(3, "c.exe", false), window(4, "d.exe", false)];
        let kept = visible(&before);
        assert_eq!(kept.iter().map(|(id, _)| *id).collect::<Vec<_>>(), [1, 3, 4]);
        // One was opened by the user, and another number belongs to a new window.
        let now = [window(1, "a.exe", true), window(2, "b.exe", true), window(3, "c.exe", false), window(4, "new.exe", true)];
        assert_eq!(returning(&kept, &now), [1]);
        let all = [window(1, "a.exe", true), window(3, "c.exe", true), window(4, "d.exe", true)];
        assert_eq!(returning(&kept, &all), [4, 3, 1]);
    }

    #[test]
    fn only_programs_that_sound_are_muted() {
        let sound = |path: &str, loud, muted| sound::Heard { path: path.into(), loud, level: 50, muted };
        assert_eq!(loud(&[sound(r"c:\x\game.exe", true, false), sound(r"c:\x\quiet.exe", false, false), sound(r"c:\x\muted.exe", true, true), sound(r"d:\game.exe", true, false)]), ["game.exe"]);
    }

    #[test]
    #[ignore = "opens a window for a moment"]
    fn a_window_goes_away_and_comes_back() {
        struct Program(std::process::Child);
        impl Drop for Program { fn drop(&mut self) { let _ = self.0.kill(); } }
        let _program = Program(std::process::Command::new("charmap.exe").stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn().unwrap());
        let find = || window_list().into_iter().find(|window| window.program == "charmap.exe");
        (0..50).take_while(|_| find().is_none()).for_each(|_| thread::sleep(Duration::from_millis(100)));
        let state = || find().expect("the window is on the list");
        let first = state();
        set_minimized(first.id, true);
        thread::sleep(STOPPING);
        let away = state();
        let ids = returning(&[(first.id, first.program.clone())], &window_list());
        ids.iter().for_each(|id| set_minimized(*id, false));
        thread::sleep(STOPPING);
        let back = state();
        assert_eq!([first.minimized, away.minimized, back.minimized], [false, true, false]);
    }
}
