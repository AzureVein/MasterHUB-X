use windows::Win32::UI::Input::KeyboardAndMouse::{
    MapVirtualKeyW, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY,
    KEYEVENTF_KEYUP, MAPVK_VK_TO_VSC, MOUSEEVENTF_WHEEL, MOUSEINPUT, VIRTUAL_KEY,
};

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
    let wheel = INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { mouseData: (steps * WHEEL_STEP) as u32, dwFlags: MOUSEEVENTF_WHEEL, ..Default::default() } } };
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
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(key), wScan: scan, dwFlags: flags, ..Default::default() } } }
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
