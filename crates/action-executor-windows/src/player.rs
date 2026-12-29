use action_engine::Again;
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;
use windows::core::{Result as WinResult, HSTRING};
use windows::Devices::Enumeration::DeviceInformation;
use windows::Foundation::TypedEventHandler;
use windows::Media::Core::MediaSource;
use windows::Media::Playback::MediaPlayer;
use windows::Storage::StorageFile;

/// A file on a sleeping disk may take a while.
const OPEN_TIMEOUT: Duration = Duration::from_secs(10);

enum Event { Opened, Ended, Failed, Stop }

/// Sounds that are playing now, by the lowercase paths of their files. Each one has its number.
type Playing = HashMap<String, Vec<(u64, Sender<Event>)>>;
static PLAYING: Mutex<Option<Playing>> = Mutex::new(None);
static NUMBER: AtomicU64 = AtomicU64::new(0);
/// More of one sound at once would only be noise.
const MOST: usize = 8;

fn playing() -> MutexGuard<'static, Option<Playing>> {
    PLAYING.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn stop_all() {
    for (_, sender) in playing().take().into_iter().flatten().flat_map(|(_, sounds)| sounds) { let _ = sender.send(Event::Stop); }
}

/// Plays the file. `again` says what happens when it is still playing. Different files may play together.
/// Returns when the sound has started.
pub fn press(path: &str, volume: u8, again: Again, device: &str) -> Result<(), String> {
    let number = NUMBER.fetch_add(1, Ordering::Relaxed);
    let key = path.to_lowercase();
    let (sender, events) = mpsc::channel();
    {
        let mut guard = playing();
        let playing = guard.get_or_insert_default();
        let sounds = playing.entry(key.clone()).or_default();
        if again != Again::Together {
            // Sending fails when that sound has just ended.
            let stopped = sounds.drain(..).filter(|(_, other)| other.send(Event::Stop).is_ok()).count();
            if again == Again::Stop && stopped > 0 { return Ok(()); }
        } else if sounds.len() >= MOST { let _ = sounds.remove(0).1.send(Event::Stop); }
        if !Path::new(path).is_file() { return Err(format!("Nie ma takiego pliku: {path}")); }
        playing.entry(key.clone()).or_default().push((number, sender.clone()));
    }
    let (started, result) = mpsc::channel();
    let (path, device) = (path.to_string(), device.to_string());
    std::thread::spawn(move || {
        crate::init_thread();
        let outcome = play(&path, volume, &device, sender, &events, &started);
        drop(events);
        let mut guard = playing();
        if let Some(playing) = guard.as_mut() { if let Some(sounds) = playing.get_mut(&key) { sounds.retain(|(other, _)| *other != number); if sounds.is_empty() { playing.remove(&key); } } }
        if let Err(message) = outcome { let _ = started.send(Err(message)); }
    });
    result.recv().unwrap_or(Ok(()))
}

fn play(path: &str, volume: u8, device: &str, sender: Sender<Event>, events: &Receiver<Event>, started: &Sender<Result<(), String>>) -> Result<(), String> {
    let failed = || format!("Windows nie umie odtworzyć tego pliku: {path}");
    let device = if device.is_empty() { None } else { Some(crate::devices::speaker(device)?) };
    let player = open(path, volume, device.as_deref(), sender).map_err(|_| failed())?;
    let result = match events.recv_timeout(OPEN_TIMEOUT) {
        Ok(Event::Opened) => {
            let _ = started.send(Ok(()));
            // Only the end, a failure or another press matters now.
            while let Ok(Event::Opened) = events.recv() {}
            Ok(())
        }
        Ok(Event::Ended | Event::Stop) => Ok(()),
        Ok(Event::Failed) | Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => Err(failed()),
    };
    let _ = player.Close();
    result
}

/// Windows has another name for the same device in this part of the system.
fn device_path(id: &str) -> HSTRING { HSTRING::from(format!(r"\\?\SWD#MMDEVAPI#{id}#{{e6327cad-dcec-4949-ae8a-991e976a79d2}}")) }

fn open(path: &str, volume: u8, device: Option<&str>, sender: Sender<Event>) -> WinResult<MediaPlayer> {
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path.replace('/', "\\")))?.join()?;
    let player = MediaPlayer::new()?;
    // Otherwise the media keys would control this sound instead of the music.
    player.CommandManager()?.SetIsEnabled(false)?;
    player.SetVolume(f64::from(volume) / 100.0)?;
    if let Some(device) = device { player.SetAudioDevice(&DeviceInformation::CreateFromIdAsync(&device_path(device))?.join()?)?; }
    let (opened, ended) = (sender.clone(), sender.clone());
    player.MediaOpened(&TypedEventHandler::new(move |_, _| { let _ = opened.send(Event::Opened); Ok(()) }))?;
    player.MediaEnded(&TypedEventHandler::new(move |_, _| { let _ = ended.send(Event::Ended); Ok(()) }))?;
    player.MediaFailed(&TypedEventHandler::new(move |_, _| { let _ = sender.send(Event::Failed); Ok(()) }))?;
    player.SetSource(&MediaSource::CreateFromStorageFile(&file)?)?;
    player.Play()?;
    Ok(player)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn toggle(path: &str) -> Result<(), String> { press(path, 100, Again::Stop, "") }
    fn count(path: &str) -> usize { playing().as_ref().and_then(|playing| playing.get(&path.to_lowercase())).map_or(0, Vec::len) }
    fn is_playing(path: &str) -> bool { playing().as_ref().is_some_and(|playing| playing.contains_key(&path.to_lowercase())) }

    #[test]
    fn files_that_cannot_be_played_are_reported() {
        assert!(toggle(r"C:\brak\dzwieku.mp3").unwrap_err().contains("Nie ma takiego pliku"));
        let wrong = std::env::temp_dir().join(format!("masterhubx-{}.mp3", std::process::id()));
        std::fs::write(&wrong, "to nie jest dźwięk").unwrap();
        let path = wrong.to_str().unwrap();
        assert!(toggle(path).unwrap_err().contains("nie umie odtworzyć"));
        assert!(!is_playing(path));
        std::fs::remove_file(&wrong).unwrap();
    }

    #[test]
    #[ignore = "plays a silent sound on every speaker"]
    fn sounds_overlap_start_again_and_stop() {
        let path = r"C:\Windows\Media\Alarm02.wav";
        for device in crate::list_devices(false).unwrap() { press(path, 0, Again::Together, &format!("{}\t{}", device.name, device.id)).unwrap(); }
        press(path, 0, Again::Together, "").unwrap();
        assert!(count(path) >= 2);
        press(path, 0, Again::Restart, "").unwrap();
        assert_eq!(count(path), 1);
        stop_all();
        assert_eq!(count(path), 0);
        assert!(press(path, 0, Again::Stop, "Nie ma mnie").unwrap_err().contains("nie jest teraz podłączone"));
        assert_eq!(count(path), 0);
    }

    #[test]
    #[ignore = "plays a real sound"]
    fn another_press_stops_the_sound() {
        let path = r"C:\Windows\Media\Alarm01.wav";
        toggle(path).unwrap();
        assert!(is_playing(path));
        std::thread::sleep(Duration::from_millis(300));
        toggle(path).unwrap();
        assert!(!is_playing(path));
        toggle(path).unwrap();
        assert!(is_playing(path));
        toggle(path).unwrap();
        // A short sound ends by itself.
        let short = r"C:\Windows\Media\Windows Navigation Start.wav";
        toggle(short).unwrap();
        std::thread::sleep(Duration::from_secs(3));
        assert!(!is_playing(short));
    }
}
