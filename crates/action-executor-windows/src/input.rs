use action_engine::{Held, InputEvent, MouseButton};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    MapVirtualKeyW, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY,
    KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE, KEYEVENTF_UNICODE, MAPVK_VK_TO_VSC, MOUSEEVENTF_HWHEEL, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP,
    MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_WHEEL, MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, MOUSEINPUT, MOUSE_EVENT_FLAGS, VIRTUAL_KEY, VK_PACKET,
};
use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_SWAPBUTTON};

/// Marks keys and clicks sent from here, so that a recording does not contain them.
pub const OWN_INPUT: usize = 0x4D48_5558;

pub const LEFT: u16 = 0x25;
pub const RIGHT: u16 = 0x27;
pub const VOLUME_DOWN: u16 = 0xAE;
pub const VOLUME_UP: u16 = 0xAF;
pub const MEDIA_NEXT: u16 = 0xB0;
pub const MEDIA_PREVIOUS: u16 = 0xB1;
pub const MEDIA_STOP: u16 = 0xB2;
pub const MEDIA_PLAY_PAUSE: u16 = 0xB3;
const CTRL: u16 = 0x11;
const WHEEL_STEP: i32 = 120;

/// Presses the keys in order and releases them in reverse order.
pub fn press(keys: &[u16]) -> Result<(), String> {
    send(&press_sequence(keys))
}

/// Games read the keyboard once for every frame, so a shorter press could be missed.
const GAME_HOLD: Duration = Duration::from_millis(30);

/// The same with the codes of a physical keyboard, and held for a moment. For games and other programs that ignore usual shortcuts.
pub fn press_as_keyboard(keys: &[u16]) -> Result<(), String> {
    let sequence: Vec<INPUT> = press_sequence(keys).into_iter().map(as_keyboard).collect();
    let (down, up) = sequence.split_at(keys.len());
    let pressed = send(down);
    if pressed.is_ok() { std::thread::sleep(GAME_HOLD); }
    // Also after a failure, because some of the keys may be down.
    let released = send(up);
    // The next press has to be a new one for the game.
    std::thread::sleep(GAME_HOLD / 2);
    pressed.and(released)
}

/// Presses the keys and leaves them down, or releases them in reverse order.
pub fn hold(keys: &[u16], down: bool, game: bool) -> Result<(), String> {
    let mut inputs: Vec<INPUT> = keys.iter().map(|&key| key_input(key, !down)).collect();
    if !down { inputs.reverse(); }
    if game { inputs = inputs.into_iter().map(as_keyboard).collect(); }
    let sent = send(&inputs);
    // A part of the keys may be down, and nothing would release them.
    if down && sent.is_err() { let _ = hold(keys, false, game); }
    sent
}

/// A physical keyboard sends only its codes. Characters and keys without a code stay as they are.
fn as_keyboard(input: INPUT) -> INPUT {
    if input.r#type != INPUT_KEYBOARD { return input; }
    // SAFETY: the type says that this is the keyboard variant.
    let key = unsafe { input.Anonymous.ki };
    if key.wScan == 0 || key.dwFlags.contains(KEYEVENTF_UNICODE) { return input; }
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(0), dwFlags: key.dwFlags | KEYEVENTF_SCANCODE, ..key } } }
}

pub fn repeat(key: u16, times: u32) -> Result<(), String> {
    send(&press_sequence(&[key]).repeat(times as usize))
}

/// Scrolls under the mouse pointer. With Ctrl most programs zoom.
pub fn wheel(steps: i32, with_ctrl: bool) -> Result<(), String> {
    let wheel = mouse_input(MOUSEEVENTF_WHEEL, steps * WHEEL_STEP);
    if with_ctrl { send(&[key_input(CTRL, false), wheel, key_input(CTRL, true)]) } else { send(&[wheel]) }
}

pub fn wheel_sideways(steps: i32) -> Result<(), String> { send(&[mouse_input(MOUSEEVENTF_HWHEEL, steps * WHEEL_STEP)]) }

/// Letters go as they are, whatever the keyboard layout is. Only a new line and a tab are real keys.
pub fn write(text: &str) -> Result<(), String> {
    let inputs: Vec<INPUT> = text.chars().flat_map(|letter| match letter {
        '\n' => press_sequence(&[0x0D]),
        '\t' => press_sequence(&[0x09]),
        letter => letter.encode_utf16(&mut [0; 2]).iter().flat_map(|&unit| [letter_input(unit, false), letter_input(unit, true)]).collect(),
    }).collect();
    send(&inputs)
}

fn letter_input(unit: u16, release: bool) -> INPUT {
    let flags = if release { KEYEVENTF_UNICODE | KEYEVENTF_KEYUP } else { KEYEVENTF_UNICODE };
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wScan: unit, dwFlags: flags, dwExtraInfo: OWN_INPUT, ..Default::default() } } }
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

fn mouse_input(flags: MOUSE_EVENT_FLAGS, data: i32) -> INPUT {
    INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { mouseData: data as u32, dwFlags: flags, dwExtraInfo: OWN_INPUT, ..Default::default() } } }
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

/// Plays recorded keys and clicks, with `game` as a physical keyboard. `gap` replaces the recorded times, and zero `times` means without an end.
/// Always releases what it holds down, also when it is stopped or fails.
pub fn play(events: &[InputEvent], gap: Option<u64>, times: u32, game: bool, cancelled: &AtomicBool) -> Result<(), String> {
    play_until(events, gap, times, game, &|| cancelled.load(Ordering::Relaxed))
}

/// The same, with a question before every event.
pub(crate) fn play_until(events: &[InputEvent], gap: Option<u64>, times: u32, game: bool, is_over: &dyn Fn() -> bool) -> Result<(), String> {
    let sent = if game { as_keyboard } else { |input| input };
    let mut held: Vec<Held> = Vec::new();
    let result = play_rounds(events, gap.map(Duration::from_millis), times, sent, is_over, &mut held);
    let releases: Vec<INPUT> = held.iter().rev().map(|held| sent(match *held {
        Held::Key { key, extended } => recorded_key(key, scan_code(key), extended, true),
        Held::Button(button) => button_input(button, true),
    })).collect();
    if !releases.is_empty() { send(&releases)?; }
    result
}

fn play_rounds(events: &[InputEvent], gap: Option<Duration>, times: u32, sent: fn(INPUT) -> INPUT, is_over: &dyn Fn() -> bool, held: &mut Vec<Held>) -> Result<(), String> {
    let mut due = Instant::now();
    let mut round = 0u32;
    while !events.is_empty() && (times == 0 || round < times) {
        for (index, event) in events.iter().enumerate() {
            let recorded = Duration::from_millis(event.after().into());
            due += match (round, index) { (0, 0) => Duration::ZERO, (_, 0) => gap.unwrap_or(ROUND_GAP), _ => gap.unwrap_or(recorded) };
            loop {
                if is_over() { return Ok(()); }
                let left = due.saturating_duration_since(Instant::now());
                if left.is_zero() { break; }
                std::thread::sleep(left.min(CANCEL_CHECK));
            }
            // After a pause of the computer the delayed events must not come all at once.
            if due.elapsed() > ROUND_GAP { due = Instant::now(); }
            send(&[sent(recorded_input(event))])?;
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

/// Clicks happen where the pointer is.
fn recorded_input(event: &InputEvent) -> INPUT {
    match *event {
        InputEvent::Key { key, scan, extended, up, .. } => recorded_key(key, scan, extended, up),
        InputEvent::Button { button, up, .. } => button_input(button, up),
        InputEvent::Wheel { wheel, horizontal, .. } => mouse_input(if horizontal { MOUSEEVENTF_HWHEEL } else { MOUSEEVENTF_WHEEL }, wheel),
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
    mouse_input(if up { up_flag } else { down_flag }, data)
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
    fn a_game_gets_only_the_codes_of_the_keyboard() {
        let key = |input: INPUT| unsafe { input.Anonymous.ki };
        let arrow = key(as_keyboard(key_input(LEFT, true)));
        assert_eq!((arrow.wVk.0, arrow.wScan), (0, 0x4B));
        assert!(arrow.dwFlags.contains(KEYEVENTF_SCANCODE) && arrow.dwFlags.contains(KEYEVENTF_EXTENDEDKEY) && arrow.dwFlags.contains(KEYEVENTF_KEYUP));
        assert_eq!(arrow.dwExtraInfo, OWN_INPUT);
        assert_eq!(key(as_keyboard(letter_input(0x105, false))).wScan, 0x105);
        assert!(!key(as_keyboard(letter_input(0x105, false))).dwFlags.contains(KEYEVENTF_SCANCODE));
        assert_eq!(as_keyboard(mouse_input(MOUSEEVENTF_WHEEL, 120)).r#type, INPUT_MOUSE);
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
        for send in [press, press_as_keyboard] {
            send(&[F24 as u16]).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(50));
            let state = unsafe { GetAsyncKeyState(F24) };
            assert_eq!(state & 1, 1, "the key was not pressed");
            assert!(state >= 0, "the key is stuck");
        }
    }
}
