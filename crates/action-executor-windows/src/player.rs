use std::collections::HashMap;
use std::path::Path;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;
use windows::core::{Result as WinResult, HSTRING};
use windows::Foundation::TypedEventHandler;
use windows::Media::Core::MediaSource;
use windows::Media::Playback::MediaPlayer;
use windows::Storage::StorageFile;

/// A file on a sleeping disk may take a while.
const OPEN_TIMEOUT: Duration = Duration::from_secs(10);

enum Event { Opened, Ended, Failed, Stop }

/// Files that are playing now, by their lowercase paths.
static PLAYING: Mutex<Option<HashMap<String, Sender<Event>>>> = Mutex::new(None);

fn playing() -> MutexGuard<'static, Option<HashMap<String, Sender<Event>>>> {
    PLAYING.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Plays the file, or stops it when it is still playing. Different files may play together.
/// Returns when the sound has started.
pub fn toggle(path: &str) -> Result<(), String> {
    let key = path.to_lowercase();
    let (sender, events) = mpsc::channel();
    {
        let mut guard = playing();
        let playing = guard.get_or_insert_default();
        // Sending fails when that sound has just ended.
        if playing.remove(&key).is_some_and(|other| other.send(Event::Stop).is_ok()) { return Ok(()); }
        if !Path::new(path).is_file() { return Err(format!("Nie ma takiego pliku: {path}")); }
        playing.insert(key.clone(), sender.clone());
    }
    let (started, result) = mpsc::channel();
    let path = path.to_string();
    std::thread::spawn(move || {
        crate::init_thread();
        let outcome = play(&path, sender, &events, &started);
        // Another press may have started the same file again in the meantime. Its receiver is alive, this one is not.
        drop(events);
        let mut guard = playing();
        if let Some(playing) = guard.as_mut() { if playing.get(&key).is_some_and(|other| other.send(Event::Opened).is_err()) { playing.remove(&key); } }
        if let Err(message) = outcome { let _ = started.send(Err(message)); }
    });
    result.recv().unwrap_or(Ok(()))
}

fn play(path: &str, sender: Sender<Event>, events: &Receiver<Event>, started: &Sender<Result<(), String>>) -> Result<(), String> {
    let failed = || format!("Windows nie umie odtworzyć tego pliku: {path}");
    let player = open(path, sender).map_err(|_| failed())?;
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

fn open(path: &str, sender: Sender<Event>) -> WinResult<MediaPlayer> {
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path.replace('/', "\\")))?.join()?;
    let player = MediaPlayer::new()?;
    // Otherwise the media keys would control this sound instead of the music.
    player.CommandManager()?.SetIsEnabled(false)?;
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
