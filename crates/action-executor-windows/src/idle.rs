//! Whether anybody uses the computer, and whether something takes the whole screen. The idea and most of the code come from HubDeck (see THIRD_PARTY_NOTICES.md).

use std::time::Duration;
use windows::core::PWSTR;
use windows::Win32::System::RemoteDesktop::{
    WTSFreeMemory, WTSQuerySessionInformationW, WTSSessionInfoEx, WTSINFOEXW, WTS_CURRENT_SERVER_HANDLE, WTS_CURRENT_SESSION, WTS_SESSIONSTATE_LOCK, WTS_SESSIONSTATE_UNLOCK,
};
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN};

/// Time since the last use of the keyboard or the mouse. Windows does not count the modules.
pub fn idle_time() -> Option<Duration> {
    let mut info = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    // SAFETY: the structure has the size given to Windows.
    unsafe { GetLastInputInfo(&mut info).as_bool().then(|| Duration::from_millis(GetTickCount().wrapping_sub(info.dwTime).into())) }
}

/// A game, a film or a presentation is on the whole screen.
pub fn screen_is_taken() -> bool {
    // SAFETY: only asks a question.
    unsafe { SHQueryUserNotificationState() }.is_ok_and(|state| [QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN].contains(&state))
}

/// The computer runs without its charger.
pub fn on_battery() -> bool {
    let mut status = SYSTEM_POWER_STATUS::default();
    // SAFETY: a place for the answer.
    unsafe { GetSystemPowerStatus(&mut status) }.is_ok() && status.ACLineStatus == 0
}

/// `None` when Windows does not say.
pub fn is_locked() -> Option<bool> {
    let (mut buffer, mut length) = (PWSTR::null(), 0);
    // SAFETY: Windows allocates the buffer. It is read only when it is large enough, and then released.
    let info = unsafe {
        WTSQuerySessionInformationW(Some(WTS_CURRENT_SERVER_HANDLE), WTS_CURRENT_SESSION, WTSSessionInfoEx, &mut buffer, &mut length).ok()?;
        let info = (!buffer.is_null() && length as usize >= size_of::<WTSINFOEXW>()).then(|| buffer.0.cast::<WTSINFOEXW>().read_unaligned());
        WTSFreeMemory(buffer.0.cast());
        info.filter(|info| info.Level == 1)?.Data.WTSInfoExLevel1
    };
    match info.SessionFlags as u32 {
        WTS_SESSIONSTATE_LOCK => Some(true),
        WTS_SESSIONSTATE_UNLOCK => Some(false),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "needs an unlocked session"]
    fn this_session_is_not_locked() {
        assert_eq!(is_locked(), Some(false));
        println!("idle: {:?}", idle_time().unwrap());
    }
}
