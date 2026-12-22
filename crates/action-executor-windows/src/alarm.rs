use windows::core::{HSTRING, PCWSTR};
use windows::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_FILENAME, SND_NODEFAULT};

/// Plays the alarm sound of Windows once, or stops it.
pub fn set_alarm(on: bool) {
    let folder = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
    let file = HSTRING::from(format!(r"{folder}\Media\Alarm01.wav"));
    let sound = if on { PCWSTR(file.as_ptr()) } else { PCWSTR::null() };
    // SAFETY: the name outlives the call, which has already opened the file when it returns.
    let _ = unsafe { PlaySoundW(sound, None, SND_FILENAME | SND_ASYNC | SND_NODEFAULT) };
}
