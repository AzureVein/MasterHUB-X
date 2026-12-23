use windows::Win32::System::Power::{GetPwrCapabilities, SetSuspendState, SYSTEM_POWER_CAPABILITIES};
use windows::Win32::System::Shutdown::LockWorkStation;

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

#[cfg(test)]
mod tests {
    #[test]
    fn a_missing_state_is_explained() {
        println!("sleep: {:?}, hibernation: {:?}", super::problem(false), super::problem(true));
    }
}
