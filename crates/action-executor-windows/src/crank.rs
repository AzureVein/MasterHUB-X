//! Repeats what was typed once, only in the window where it was recorded.
//!
//! Based on `crank.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::input;
use crate::programs::{is_own, is_part_of_windows};
use action_engine::{parse_shortcut, Held, InputEvent};
use std::cell::Cell;
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindow, GetWindowThreadProcessId, GW_OWNER};

/// Pauses of a person are longer than a program needs.
const LONGEST: u32 = 25;
/// A program needs more time after a shortcut or after Enter, for example to open a dialog.
const AFTER_COMMAND: u32 = 160;
const ENTER: u16 = 0x0D;
const COMMAND_KEYS: [u16; 9] = [0x11, 0x12, 0x5B, 0x5C, 0xA2, 0xA3, 0xA4, 0xA5, ENTER];
/// Dialogs of dialogs.
const DEEPEST: usize = 8;

/// The window in front, unless it belongs to this application or to Windows itself.
pub fn front_window() -> Option<isize> {
    // SAFETY: a plain call.
    let window = unsafe { GetForegroundWindow() };
    (!window.is_invalid() && !is_own(window) && !is_part_of_windows(window)).then_some(window.0 as isize)
}

/// Only the keys, with short pauses. Clicks would need the pointer to be in its place.
pub fn short_round(events: &[InputEvent]) -> Vec<InputEvent> {
    let mut held: Vec<Held> = Vec::new();
    let (mut command, mut limit) = (false, 0);
    events.iter().filter_map(|event| {
        let InputEvent::Key { after, key, scan, extended, up } = *event else { return None };
        let short = InputEvent::Key { after: after.min(limit), key, scan, extended, up };
        let this = Held::Key { key, extended };
        if up { held.retain(|other| *other != this); } else { held.push(this); command |= COMMAND_KEYS.contains(&key); }
        limit = LONGEST;
        if held.is_empty() && std::mem::take(&mut command) { limit = AFTER_COMMAND; }
        Some(short)
    }).collect()
}

/// Whether `front` is the window or a dialog that it has opened.
fn belongs(front: isize, window: isize, owner: impl Fn(isize) -> isize, process: impl Fn(isize) -> u32) -> bool {
    if front == 0 || window == 0 || process(front) != process(window) { return false; }
    let mut at = front;
    for _ in 0..DEEPEST {
        if at == window { return true; }
        at = owner(at);
        if at == 0 { return false; }
    }
    false
}

fn is_there(window: isize) -> bool {
    let owner = |id: isize| {
        // SAFETY: a plain call. An old number only fails.
        unsafe { GetWindow(HWND(id as *mut _), GW_OWNER) }.map_or(0, |owner| owner.0 as isize)
    };
    let process = |id: isize| {
        let mut process = 0;
        // SAFETY: a valid place for the id.
        unsafe { GetWindowThreadProcessId(HWND(id as *mut _), Some(&mut process)) };
        process
    };
    // SAFETY: a plain call.
    belongs(unsafe { GetForegroundWindow() }.0 as isize, window, owner, process)
}

/// `false` when another window has come to the front, or when it was stopped. What was held down is released.
pub fn repeat_in(window: isize, events: &[InputEvent], is_stopped: impl Fn() -> bool) -> Result<bool, String> {
    let left = Cell::new(false);
    input::play_until(events, None, 1, false, &|| { if is_stopped() || !is_there(window) { left.set(true); } left.get() })?;
    Ok(!left.get())
}

pub fn undo_in(window: isize) -> Result<bool, String> {
    if !is_there(window) { return Ok(false); }
    input::press(&parse_shortcut("Ctrl + Z")?)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(after: u32, key: u16, up: bool) -> InputEvent { InputEvent::Key { after, key, scan: 0, extended: false, up } }

    #[test]
    fn a_round_has_no_time_for_thinking() {
        let round = short_round(&[key(3000, 0x46, false), key(80, 0x46, true), key(9000, 0xA2, false), InputEvent::Wheel { after: 1, wheel: 120, horizontal: false },
            key(100, 0x56, false), key(50, 0x56, true), key(5, 0xA2, true), key(700, 0x28, false), key(60, 0x28, true), key(0, 0x0D, false), key(9, 0x0D, true), key(400, 0x41, false)]);
        assert_eq!(round.iter().map(InputEvent::after).collect::<Vec<_>>(), [0, 25, 25, 25, 25, 5, 160, 25, 0, 9, 160]);
    }

    #[test]
    fn only_the_recorded_window_and_its_dialogs_are_typed_into() {
        // 1 is the program, 2 its dialog, 3 the dialog of that one, 4 its other window, 5 belongs to another program.
        let owner = |window| match window { 2 | 5 => 1, 3 => 2, _ => 0 };
        let process = |window| if window == 5 { 20 } else { 10 };
        assert_eq!([0, 1, 2, 3, 4, 5].map(|front| belongs(front, 1, owner, process)), [false, true, true, true, false, false]);
        assert!(!belongs(1, 2, owner, process) && !belongs(6, 1, |_| 6, process));
        assert_eq!(repeat_in(1, &[key(0, 0x41, false)], || false), Ok(false));
        assert_eq!(undo_in(0), Ok(false));
    }
}
