use action_engine::{Adjust, VolumeTarget};
use crate::popup;
use crate::programs::{file_name, process_file};
use windows::core::{Interface, Result as WinResult};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{
    eCapture, eCommunications, eConsole, eRender, EDataFlow, ERole, IAudioSessionControl2, IAudioSessionManager2, IMMDevice, IMMDeviceEnumerator,
    ISimpleAudioVolume, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

const NO_MICROPHONE: &str = "Windows nie widzi mikrofonu.";
const NO_SPEAKERS: &str = "Windows nie widzi głośników ani słuchawek.";

pub fn set_volume(target: VolumeTarget, adjust: Adjust) -> Result<(), String> {
    match target {
        VolumeTarget::System => set_endpoint(eRender, adjust).map_err(|_| NO_SPEAKERS.into()),
        VolumeTarget::Microphone => set_endpoint(eCapture, adjust).map_err(|_| NO_MICROPHONE.into()),
        VolumeTarget::ActiveProgram => match set_active_program(adjust) {
            Ok(true) => Ok(()),
            Ok(false) => Err("Aktywny program nie odtwarza teraz dźwięku.".into()),
            Err(_) => Err(NO_SPEAKERS.into()),
        },
    }
}

pub fn level(target: VolumeTarget) -> Option<u8> {
    let endpoint = |flow| -> WinResult<u8> {
        let volume = endpoint_volume(flow, eConsole)?;
        // SAFETY: valid COM object.
        unsafe { Ok(if volume.GetMute()?.as_bool() { 0 } else { percent(volume.GetMasterVolumeLevelScalar()?) }) }
    };
    match target {
        VolumeTarget::System => popup::target().or_else(|| endpoint(eRender).ok()),
        VolumeTarget::Microphone => endpoint(eCapture).ok(),
        VolumeTarget::ActiveProgram => { let active_file = active_program()?; session_level(|file| file == active_file) }
    }
}

pub fn program_level(program: &str) -> Option<u8> {
    let program = program.to_lowercase();
    session_level(|file| file_name(file) == program)
}

/// The loudest one, when a program has several sessions.
fn session_level(matches: impl Fn(&str) -> bool) -> Option<u8> {
    let mut loudest = None;
    for_each_session(|file, volume| {
        if !matches(file) { return Ok(()); }
        // SAFETY: valid COM object.
        let level = unsafe { if volume.GetMute()?.as_bool() { 0 } else { percent(volume.GetMasterVolume()?) } };
        loudest = loudest.max(Some(level));
        Ok(())
    }).ok()?;
    loudest
}

pub fn percent(level: f32) -> u8 { (level.clamp(0.0, 1.0) * 100.0).round() as u8 }

/// Calls may use another microphone than the rest of the system, so both get the same state.
pub fn toggle_microphone() -> Result<(), String> {
    let toggle = || -> WinResult<()> {
        let (calls, system) = (endpoint_volume(eCapture, eCommunications)?, endpoint_volume(eCapture, eConsole)?);
        // SAFETY: valid COM objects; no event context is needed.
        unsafe {
            let mute = !calls.GetMute()?.as_bool();
            calls.SetMute(mute, std::ptr::null())?;
            system.SetMute(mute, std::ptr::null())
        }
    };
    toggle().map_err(|_| NO_MICROPHONE.into())
}

/// `None` without a microphone.
pub fn microphone_muted() -> Option<bool> {
    // SAFETY: valid COM object.
    unsafe { endpoint_volume(eCapture, eCommunications).ok()?.GetMute().ok().map(|muted| muted.as_bool()) }
}

pub fn adjusted(current: f32, adjust: Adjust) -> f32 {
    match adjust {
        Adjust::By(points) => (current + points as f32 / 100.0).clamp(0.0, 1.0),
        Adjust::To(percent) => f32::from(percent.min(100)) / 100.0,
    }
}

/// Asked for every time, because the user may switch to other speakers at any moment.
fn device(flow: EDataFlow, role: ERole) -> WinResult<IMMDevice> {
    // SAFETY: COM is initialized on this thread by `init_thread`.
    unsafe { CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL)?.GetDefaultAudioEndpoint(flow, role) }
}

fn endpoint_volume(flow: EDataFlow, role: ERole) -> WinResult<IAudioEndpointVolume> {
    // SAFETY: as above.
    unsafe { device(flow, role)?.Activate(CLSCTX_ALL, None) }
}

pub fn check_speakers() -> Result<(), String> { endpoint_volume(eRender, eConsole).map(|_| ()).map_err(|_| NO_SPEAKERS.into()) }

pub fn system_scalar() -> WinResult<f32> {
    // SAFETY: valid COM object.
    unsafe { endpoint_volume(eRender, eConsole)?.GetMasterVolumeLevelScalar() }
}

pub fn set_system_scalar(level: f32) -> WinResult<()> {
    // SAFETY: valid COM object; the level is within 0..=1.
    unsafe { endpoint_volume(eRender, eConsole)?.SetMasterVolumeLevelScalar(level.clamp(0.0, 1.0), std::ptr::null()) }
}

fn set_endpoint(flow: EDataFlow, adjust: Adjust) -> WinResult<()> {
    let volume = endpoint_volume(flow, eConsole)?;
    // SAFETY: valid COM object; the level is within 0..=1.
    unsafe { volume.SetMasterVolumeLevelScalar(adjusted(volume.GetMasterVolumeLevelScalar()?, adjust), std::ptr::null()) }
}

/// Browsers and similar programs play sound from another process with the same file, so files are compared.
fn active_program() -> Option<String> {
    let mut active = 0;
    // SAFETY: `active` is a valid place for the process id.
    unsafe { GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut active)) };
    process_file(active)
}

fn set_active_program(adjust: Adjust) -> WinResult<bool> {
    let Some(active_file) = active_program() else { return Ok(false) };
    set_sessions(adjust, |file| file == active_file)
}

/// Returns false when the program is not running or has not opened any sound yet.
pub fn set_program_volume(program: &str, adjust: Adjust) -> Result<bool, String> {
    let program = program.to_lowercase();
    set_sessions(adjust, |file| file_name(file) == program).map_err(|_| NO_SPEAKERS.into())
}

/// Every program with sound but this one and those in `except`, which are file names in lower case.
fn is_other(file: &str, except: &[String]) -> bool {
    let name = file_name(file);
    !except.iter().any(|known| known == name) && process_file(std::process::id()).is_none_or(|own| own != file)
}

/// Nothing happens when no other program has any sound.
pub fn set_other_volume(except: &[String], adjust: Adjust) -> Result<(), String> {
    set_sessions(adjust, |file| is_other(file, except)).map(|_| ()).map_err(|_| NO_SPEAKERS.into())
}

pub fn other_level(except: &[String]) -> Option<u8> { session_level(|file| is_other(file, except)) }

/// File names of the programs that Windows shows in its volume mixer.
pub fn audio_programs() -> Result<Vec<String>, String> {
    let mut names = Vec::new();
    for_each_session(|file, _| { names.push(file_name(file).to_string()); Ok(()) }).map_err(|_| NO_SPEAKERS.to_string())?;
    names.sort();
    names.dedup();
    Ok(names)
}

fn set_sessions(adjust: Adjust, matches: impl Fn(&str) -> bool) -> WinResult<bool> {
    let mut found = false;
    for_each_session(|file, volume| {
        if !matches(file) { return Ok(()); }
        // SAFETY: valid COM object; the level is within 0..=1.
        unsafe { volume.SetMasterVolume(adjusted(volume.GetMasterVolume()?, adjust), std::ptr::null())? };
        found = true;
        Ok(())
    })?;
    Ok(found)
}

/// Goes through all devices, because programs such as Discord may play on other ones than the default.
fn for_each_session(mut visit: impl FnMut(&str, &ISimpleAudioVolume) -> WinResult<()>) -> WinResult<()> {
    // SAFETY: valid COM objects used on the thread that created them.
    unsafe {
        let devices = CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL)?.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        for device in 0..devices.GetCount()? {
            let manager: IAudioSessionManager2 = devices.Item(device)?.Activate(CLSCTX_ALL, None)?;
            let sessions = manager.GetSessionEnumerator()?;
            for index in 0..sessions.GetCount()? {
                let session = sessions.GetSession(index)?;
                let process = session.cast::<IAudioSessionControl2>()?.GetProcessId().unwrap_or(0);
                if let Some(file) = process_file(process) { visit(&file, &session.cast()?)?; }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn programs_with_their_own_control_and_this_one_are_not_others() {
        let except = ["spotify.exe".to_string()];
        assert!(is_other(r"c:\apps\discord.exe", &except));
        assert!(!is_other(r"c:\apps\spotify.exe", &except));
        assert!(!is_other(&process_file(std::process::id()).unwrap(), &except));
    }

    #[test]
    fn volume_stays_between_silence_and_full() {
        assert_eq!(adjusted(0.99, Adjust::By(6)), 1.0);
        assert_eq!(adjusted(0.01, Adjust::By(-6)), 0.0);
        assert_eq!(adjusted(0.3, Adjust::To(75)), 0.75);
        assert!((adjusted(0.5, Adjust::By(2)) - 0.52).abs() < 0.001);
    }
}

/// These tests touch the real sound settings for a moment and put them back. Run with `--ignored`.
#[cfg(test)]
mod system_tests {
    use super::*;

    fn scalar(flow: EDataFlow) -> f32 {
        unsafe { endpoint_volume(flow, eConsole).unwrap().GetMasterVolumeLevelScalar().unwrap() }
    }

    #[test]
    #[ignore = "changes the system volume for a moment"]
    fn changes_the_system_volume_and_restores_it() {
        crate::init_thread();
        let before = scalar(eRender);
        let (by, back) = if before > 0.5 { (-4, 4) } else { (4, -4) };
        set_volume(VolumeTarget::System, Adjust::By(by)).unwrap();
        let changed = scalar(eRender);
        let read = super::level(VolumeTarget::System);
        set_volume(VolumeTarget::System, Adjust::By(back)).unwrap();
        println!("volume {before} -> {changed} -> {}", scalar(eRender));
        assert!(read == Some(percent(changed)) || read == Some(0), "{read:?}");
        assert!((changed - before - by as f32 / 100.0).abs() < 0.01);
        assert!((scalar(eRender) - before).abs() < 0.01);
    }

    #[test]
    #[ignore = "changes the volume of one running program for a moment"]
    fn changes_only_the_chosen_program_and_restores_it() {
        crate::init_thread();
        let levels = || { let mut all = Vec::new(); for_each_session(|file, volume| { all.push((file_name(file).to_string(), unsafe { volume.GetMasterVolume()? })); Ok(()) }).unwrap(); all };
        let (before, system) = (levels(), scalar(eRender));
        println!("programs: {before:?}");
        assert_eq!(set_program_volume("no-such-program.exe", Adjust::To(1)), Ok(false));
        assert_eq!(levels(), before);
        let Some((program, old)) = before.first().cloned() else { println!("no program with sound, nothing to test"); return };
        // One program may have several sessions. Restoring one level is right only if they are equal.
        if before.iter().any(|(name, level)| *name == program && *level != old) { println!("sessions differ, skipped"); return; }
        let target = if old > 0.5 { 45 } else { 55 };
        assert_eq!(set_program_volume(&program.to_uppercase(), Adjust::To(target)), Ok(true));
        let changed = levels();
        let read = program_level(&program);
        assert_eq!(program_level("no-such-program.exe"), None);
        set_sessions(Adjust::To((old * 100.0).round() as u8), |file| file_name(file) == program).unwrap();
        assert!(read == Some(target) || read == Some(0), "{read:?}");
        for ((name, level), (_, old_level)) in changed.iter().zip(&before) {
            let expected = if *name == program { f32::from(target) / 100.0 } else { *old_level };
            assert!((level - expected).abs() < 0.01, "{name}: {level}");
        }
        assert_eq!(scalar(eRender), system, "the system volume must not move");
        assert!(levels().iter().zip(&before).all(|((_, now), (_, old))| (now - old).abs() < 0.01));
    }

    #[test]
    #[ignore = "mutes the microphone for a moment"]
    fn toggles_the_microphone_and_restores_it() {
        crate::init_thread();
        let muted = || unsafe { endpoint_volume(eCapture, eCommunications).unwrap().GetMute().unwrap().as_bool() };
        let before = muted();
        toggle_microphone().unwrap();
        let changed = muted();
        toggle_microphone().unwrap();
        assert_ne!(changed, before);
        assert_eq!(muted(), before);
    }
}
