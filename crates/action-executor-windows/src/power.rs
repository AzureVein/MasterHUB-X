use windows::Win32::System::Power::{GetPwrCapabilities, SetSuspendState, SYSTEM_POWER_CAPABILITIES};
use action_engine::Leave;
use windows::Win32::Foundation::{CloseHandle, ERROR_NOT_ALL_ASSIGNED, HANDLE, LUID};
use windows::Win32::Security::{AdjustTokenPrivileges, LookupPrivilegeValueW, LUID_AND_ATTRIBUTES, SE_PRIVILEGE_ENABLED, SE_SHUTDOWN_NAME, TOKEN_ADJUST_PRIVILEGES, TOKEN_PRIVILEGES, TOKEN_QUERY};
use windows::Win32::System::Shutdown::{ExitWindowsEx, LockWorkStation, EWX_HYBRID_SHUTDOWN, EWX_LOGOFF, EWX_POWEROFF, EWX_REBOOT, EWX_SHUTDOWN, EXIT_WINDOWS_FLAGS, SHTDN_REASON_FLAG_PLANNED, SHTDN_REASON_MAJOR_OTHER};
use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

const NO_SLEEP: &str = "Ten komputer nie obsługuje usypiania. Wybierz hibernację.";
const NO_HIBERNATION: &str = "Hibernacja jest na tym komputerze wyłączona albo nieobsługiwana.";

pub fn lock() -> Result<(), String> {
    // SAFETY: no arguments. Windows locks the session of the user in the background.
    unsafe { LockWorkStation() }.map_err(|error| format!("Nie udało się zablokować komputera: {error}"))
}

/// Why the computer cannot do it, or nothing when it can.
pub fn problem(hibernate: bool) -> Option<String> {
    let mut able = SYSTEM_POWER_CAPABILITIES::default();
    // SAFETY: a valid place for the answer.
    if !unsafe { GetPwrCapabilities(&mut able) } { return None; }
    let sleeps = able.SystemS1 || able.SystemS2 || able.SystemS3 || able.AoAc;
    let hibernates = able.SystemS4 && able.HiberFilePresent;
    match hibernate {
        true => (!hibernates).then(|| NO_HIBERNATION.into()),
        false => (!sleeps).then(|| if hibernates { NO_SLEEP } else { "Ten komputer nie obsługuje usypiania." }.into()),
    }
}

/// Ends only after the computer has woken up.
pub fn suspend(hibernate: bool) -> Result<(), String> {
    if let Some(problem) = problem(hibernate) { return Err(problem); }
    // SAFETY: plain values. Programs are asked first and wake-up timers stay on.
    if unsafe { SetSuspendState(hibernate, false, false) } { Ok(()) } else { Err(format!("Windows nie uśpił komputera: {}", windows::core::Error::from_thread())) }
}

/// Without a flag that closes programs by force, so one with unsaved work can hold it up. Turning off is the same as from the Start menu.
fn leave_flags(way: Leave) -> EXIT_WINDOWS_FLAGS {
    match way {
        Leave::TurnOff => EWX_SHUTDOWN | EWX_POWEROFF | EWX_HYBRID_SHUTDOWN,
        Leave::Restart => EWX_REBOOT,
        Leave::SignOut => EWX_LOGOFF,
    }
}

/// Asks Windows to end the work. Programs hear about it first.
pub fn leave(way: Leave) -> Result<(), String> {
    let failed = |error: windows::core::Error| format!("Windows nie zakończył pracy: {}", error.message());
    if way != Leave::SignOut { allow_shutdown().map_err(failed)?; }
    // SAFETY: plain values.
    unsafe { ExitWindowsEx(leave_flags(way), SHTDN_REASON_MAJOR_OTHER | SHTDN_REASON_FLAG_PLANNED) }.map_err(failed)
}

/// Windows gives this right to every user of the computer, but a program has to turn it on.
fn allow_shutdown() -> windows::core::Result<()> {
    let mut token = HANDLE::default();
    let mut id = LUID::default();
    // SAFETY: valid places for the answers, a structure with one privilege, and the handle is closed once.
    unsafe {
        LookupPrivilegeValueW(None, SE_SHUTDOWN_NAME, &mut id)?;
        OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &mut token)?;
        let wanted = TOKEN_PRIVILEGES { PrivilegeCount: 1, Privileges: [LUID_AND_ATTRIBUTES { Luid: id, Attributes: SE_PRIVILEGE_ENABLED }] };
        let result = AdjustTokenPrivileges(token, false, Some(&wanted), 0, None, None);
        // It succeeds also when it has changed nothing.
        let error = windows::core::Error::from_thread();
        let _ = CloseHandle(token);
        result?;
        if error.code() == ERROR_NOT_ALL_ASSIGNED.to_hresult() { Err(error) } else { Ok(()) }
    }
}

#[cfg(test)]
mod tests {
    use super::{allow_shutdown, leave_flags};
    use action_engine::Leave;
    use windows::Win32::System::Shutdown::{EWX_FORCE, EWX_FORCEIFHUNG};

    #[test]
    fn nothing_is_closed_by_force() {
        for way in [Leave::TurnOff, Leave::Restart, Leave::SignOut] { assert_eq!(leave_flags(way).0 & (EWX_FORCE | EWX_FORCEIFHUNG).0, 0); }
        // Only the right is asked for. The computer stays on.
        println!("the right to turn off: {:?}", allow_shutdown());
    }

    #[test]
    fn a_missing_state_is_explained() {
        println!("sleep: {:?}, hibernation: {:?}", super::problem(false), super::problem(true));
    }
}
