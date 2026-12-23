use action_engine::{Held, InputEvent, MouseButton};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    MapVirtualKeyW, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY,
    KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MAPVK_VK_TO_VSC, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_HWHEEL, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP,
    MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_VIRTUALDESK, MOUSEEVENTF_WHEEL, MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, MOUSEINPUT, MOUSE_EVENT_FLAGS, VIRTUAL_KEY, VK_PACKET,
};
use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_SWAPBUTTON, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN};

/// Marks keys and clicks sent from here, so that a recording does not contain them.
pub const OWN_INPUT: usize = 0x4D48_5558;

pub const LEFT: u16 = 0x25;
pub const RIGHT: u16 = 0x27;
pub const MEDIA_NEXT: u16 = 0xB0;
pub const MEDIA_PLAY_PAUSE: u16 = 0xB3;
const CTRL: u16 = 0x11;
const WHEEL_STEP: i32 = 120;

/// Presses the keys in order and releases them in reverse order.
pub fn press(keys: &[u16]) -> Result<(), String> {
    send(&press_sequence(keys))
}

pub fn repeat(key: u16, times: u32) -> Result<(), String> {
    send(&press_sequence(&[key]).repeat(times as usize))
}

/// Scrolls under the mouse pointer. With Ctrl most programs zoom.
pub fn wheel(steps: i32, with_ctrl: bool) -> Result<(), String> {
    let wheel = mouse_input(MOUSEEVENTF_WHEEL, steps * WHEEL_STEP, (0, 0));
    if with_ctrl { send(&[key_input(CTRL, false), wheel, key_input(CTRL, true)]) } else { send(&[wheel]) }
}

fn press_sequence(keys: &[u16]) -> Vec<INPUT> {
    keys.iter().map(|&key| key_input(key, false)).chain(keys.iter().rev().map(|&key| key_input(key, true))).collect()
}

fn key_input(key: u16, release: bool) -> INPUT {
    // SAFETY: a plain table lookup without pointers.
    let scan = unsafe { MapVirtualKeyW(u32::from(key), MAPVK_VK_TO_VSC) } as u16;
    let mut flags = KEYBD_EVENT_FLAGS(0);
    if is_extended(key) { flags |= KEYEVENTF_EXTENDEDKEY; }
    if release { flags |= KEYEVENTF_KEYUP; }
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(key), wScan: scan, dwFlags: flags, dwExtraInfo: OWN_INPUT, ..Default::default() } } }
}

fn mouse_input(flags: MOUSE_EVENT_FLAGS, data: i32, (dx, dy): (i32, i32)) -> INPUT {
    INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: data as u32, dwFlags: flags, dwExtraInfo: OWN_INPUT, ..Default::default() } } }
}

/// Without this flag arrows and navigation keys count as the numeric keypad.
fn is_extended(key: u16) -> bool {
    matches!(key, 0x21..=0x28 | 0x2C..=0x2E | 0x5B | 0xAD..=0xB7)
}

fn send(inputs: &[INPUT]) -> Result<(), String> {
    // SAFETY: the slice holds fully initialized INPUT values and the size matches the type.
    let sent = unsafe { SendInput(inputs, size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() { return Ok(()); }
    // Keys that were pressed but not released would stay stuck.
    let releases: Vec<INPUT> = inputs.iter().copied().filter(|input| input.r#type == INPUT_KEYBOARD
        // SAFETY: the type says that this is the keyboard variant.
        && unsafe { input.Anonymous.ki }.dwFlags.contains(KEYEVENTF_KEYUP)).collect();
    if sent > 0 && !releases.is_empty() { unsafe { SendInput(&releases, size_of::<INPUT>() as i32) }; }
    Err("Windows zablokował klawisze. Aktywny program może działać jako administrator.".into())
}

/// Checked this often while waiting, so that a macro stops at once.
const CANCEL_CHECK: Duration = Duration::from_millis(20);
/// Between two rounds of a recording with its own times.
const ROUND_GAP: Duration = Duration::from_millis(50);

/// Plays recorded keys and clicks. `gap` replaces the recorded times, and zero `times` means without an end.
/// Always releases what it holds down, also when it is stopped or fails.
pub fn play(events: &[InputEvent], gap: Option<u64>, times: u32, cancelled: &AtomicBool) -> Result<(), String> {
    let mut held: Vec<Held> = Vec::new();
    let result = play_rounds(events, gap.map(Duration::from_millis), times, cancelled, &mut held);
    let releases: Vec<INPUT> = held.iter().rev().map(|held| match *held {
        Held::Key { key, extended } => recorded_key(key, scan_code(key), extended, true),
        Held::Button(button) => button_input(button, true),
    }).collect();
    if !releases.is_empty() { send(&releases)?; }
    result
}

fn play_rounds(events: &[InputEvent], gap: Option<Duration>, times: u32, cancelled: &AtomicBool, held: &mut Vec<Held>) -> Result<(), String> {
    let mut due = Instant::now();
    let mut round = 0u32;
    while !events.is_empty() && (times == 0 || round < times) {
        for (index, event) in events.iter().enumerate() {
            let recorded = Duration::from_millis(event.after().into());
            due += match (round, index) { (0, 0) => Duration::ZERO, (_, 0) => gap.unwrap_or(ROUND_GAP), _ => gap.unwrap_or(recorded) };
            loop {
                if cancelled.load(Ordering::Relaxed) { return Ok(()); }
                let left = due.saturating_duration_since(Instant::now());
                if left.is_zero() { break; }
                std::thread::sleep(left.min(CANCEL_CHECK));
            }
            // After a pause of the computer the delayed events must not come all at once.
            if due.elapsed() > ROUND_GAP { due = Instant::now(); }
            send(&recorded_input(event))?;
            match event.held() {
                Some((key, true)) => if !held.contains(&key) { held.push(key); },
                Some((key, false)) => held.retain(|other| *other != key),
                None => {}
            }
        }
        round = round.saturating_add(1);
    }
    Ok(())
}

fn recorded_input(event: &InputEvent) -> Vec<INPUT> {
    match *event {
        InputEvent::Key { key, scan, extended, up, .. } => vec![recorded_key(key, scan, extended, up)],
        InputEvent::Button { button, x, y, up, .. } => vec![move_input(x, y), button_input(button, up)],
        InputEvent::Wheel { wheel, horizontal, x, y, .. } => vec![move_input(x, y), mouse_input(if horizontal { MOUSEEVENTF_HWHEEL } else { MOUSEEVENTF_WHEEL }, wheel, (0, 0))],
    }
}

fn scan_code(key: u16) -> u16 {
    // SAFETY: a plain table lookup without pointers.
    unsafe { MapVirtualKeyW(u32::from(key), MAPVK_VK_TO_VSC) as u16 }
}

fn recorded_key(key: u16, scan: u16, extended: bool, up: bool) -> INPUT {
    // The touch keyboard sends characters instead of keys.
    let character = key == VK_PACKET.0;
    let mut flags = if character { KEYEVENTF_UNICODE } else { KEYBD_EVENT_FLAGS(0) };
    if extended { flags |= KEYEVENTF_EXTENDEDKEY; }
    if up { flags |= KEYEVENTF_KEYUP; }
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(if character { 0 } else { key }), wScan: scan, dwFlags: flags, dwExtraInfo: OWN_INPUT, ..Default::default() } } }
}

fn button_input(button: MouseButton, up: bool) -> INPUT {
    // SAFETY: a plain call without pointers.
    let swapped = unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0;
    // Recorded buttons are already swapped by Windows, and sent ones are swapped again.
    let button = match button { MouseButton::Left if swapped => MouseButton::Right, MouseButton::Right if swapped => MouseButton::Left, other => other };
    let (down_flag, up_flag, data) = match button {
        MouseButton::Left => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, 0),
        MouseButton::Right => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, 0),
        MouseButton::Middle => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, 0),
        MouseButton::X1 => (MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, 1),
        MouseButton::X2 => (MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, 2),
    };
    mouse_input(if up { up_flag } else { down_flag }, data, (0, 0))
}

fn move_input(x: i32, y: i32) -> INPUT {
    // SAFETY: plain calls without pointers.
    let [left, top, width, height] = [SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN].map(|metric| unsafe { GetSystemMetrics(metric) });
    mouse_input(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, 0, (absolute(x - left, width), absolute(y - top, height)))
}

/// Windows wants 65536 units for the whole desktop. The middle of the pixel survives its rounding.
fn absolute(position: i32, size: i32) -> i32 {
    let size = i64::from(size.max(1));
    ((i64::from(position).clamp(0, size - 1) * 65536 + 32768) / size) as i32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_released_in_reverse_order() {
        let keys: Vec<(u16, bool)> = press_sequence(&[CTRL, 0x10, 0x5A]).iter().map(|input| {
            let key = unsafe { input.Anonymous.ki };
            (key.wVk.0, key.dwFlags.contains(KEYEVENTF_KEYUP))
        }).collect();
        assert_eq!(keys, [(CTRL, false), (0x10, false), (0x5A, false), (0x5A, true), (0x10, true), (CTRL, true)]);
    }

    #[test]
    fn every_pixel_survives_the_conversion() {
        for size in [800, 1920, 2560, 5760, 7680] { for pixel in 0..size { assert_eq!(i64::from(absolute(pixel, size)) * i64::from(size) / 65536, i64::from(pixel)); } }
    }

    #[test]
    fn arrows_are_extended_and_letters_are_not() {
        assert!(is_extended(LEFT) && is_extended(RIGHT) && is_extended(MEDIA_PLAY_PAUSE));
        assert!(!is_extended(0x5A) && !is_extended(CTRL));
    }

    #[test]
    #[ignore = "sends a real F24 key press, which no program normally uses"]
    fn windows_receives_the_key() {
        use windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
        const F24: i32 = 0x87;
        unsafe { GetAsyncKeyState(F24) };
        press(&[F24 as u16]).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(50));
        let state = unsafe { GetAsyncKeyState(F24) };
        assert_eq!(state & 1, 1, "the key was not pressed");
        assert!(state >= 0, "the key is stuck");
    }
}
