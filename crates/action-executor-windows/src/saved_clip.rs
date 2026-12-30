//! Saves the last moments of a game with the program that records them. It counts as saved only when the file is there.
//!
//! The way of proving it is based on `savedclip.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::input;
use action_engine::Recorder;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};
use windows::core::GUID;
use windows::Win32::System::Com::CoTaskMemFree;
use windows::Win32::UI::Shell::{FOLDERID_AppCaptures, FOLDERID_Videos, SHGetKnownFolderPath, KF_FLAG_DEFAULT};

/// The file starts to grow within this time.
const PATIENCE: Duration = Duration::from_secs(12);
/// A long clip needs more time once its file is there.
const WRITING: Duration = Duration::from_secs(60);
const LOOK_EVERY: Duration = Duration::from_millis(400);
const STEADY: Duration = Duration::from_millis(700);
/// The folder of a recorder has a folder for every game.
const DEPTH: usize = 3;
const VIDEOS: [&str; 6] = ["mp4", "mkv", "mov", "webm", "flv", "ts"];

fn known(id: &GUID) -> Option<PathBuf> {
    // SAFETY: the text is copied and then freed.
    unsafe {
        let text = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).ok()?;
        let path = text.to_string().ok().map(PathBuf::from);
        CoTaskMemFree(Some(text.0.cast_const().cast()));
        path
    }
}

fn usual_folder(recorder: Recorder) -> Option<PathBuf> {
    match recorder {
        Recorder::Nvidia => known(&FOLDERID_Videos),
        Recorder::Medal => Some(PathBuf::from(r"C:\Medal")),
        Recorder::GameBar => known(&FOLDERID_AppCaptures).or_else(|| Some(known(&FOLDERID_Videos)?.join("Captures"))),
        Recorder::Other => None,
    }
}

pub(crate) fn folder_of(recorder: Recorder, chosen: Option<&str>) -> Result<PathBuf, String> {
    chosen.map(PathBuf::from).or_else(|| usual_folder(recorder)).ok_or_else(|| "Wybierz folder, w którym ten program zapisuje klipy.".into())
}

/// Why there may be no file.
fn hint(recorder: Recorder) -> &'static str {
    match recorder {
        Recorder::Nvidia => "Klip nie powstał. Sprawdź, czy w nakładce NVIDIA jest włączona Natychmiastowa powtórka.",
        Recorder::Medal => "Klip nie powstał. Sprawdź, czy Medal działa i czy zapisuje klipy w wybranym folderze.",
        Recorder::GameBar => "Klip nie powstał. Sprawdź w Ustawieniach Windows, Gry, Przechwytywanie, czy nagrywanie w tle jest włączone.",
        Recorder::Other => "Klip nie powstał. Sprawdź, czy program nagrywający działa i czy zapisuje klipy w wybranym folderze.",
    }
}

/// Presses the shortcut of the recorder and waits for the file.
pub(crate) fn save(recorder: Recorder, keys: &[u16], folder: Option<&str>) -> Result<(), String> {
    // A second press would only make another clip of the same moment.
    static BUSY: AtomicBool = AtomicBool::new(false);
    if BUSY.swap(true, Ordering::AcqRel) { return Err("Poprzedni klip jeszcze się zapisuje.".into()); }
    let result = folder_of(recorder, folder).and_then(|folder| proven(&folder, || input::press_as_keyboard(keys), PATIENCE)).and_then(|there| if there { Ok(()) } else { Err(hint(recorder).into()) });
    BUSY.store(false, Ordering::Release);
    result
}

/// Whether a new video is in the folder after `press`.
fn proven(folder: &Path, press: impl FnOnce() -> Result<(), String>, patience: Duration) -> Result<bool, String> {
    if !folder.is_dir() { return Err(format!("Nie ma folderu {}. Wybierz ten, w którym program zapisuje klipy.", folder.display())); }
    let before: HashSet<PathBuf> = videos(folder, DEPTH).into_iter().collect();
    press()?;
    let start = Instant::now();
    loop {
        thread::sleep(LOOK_EVERY);
        let new: Vec<PathBuf> = videos(folder, DEPTH).into_iter().filter(|file| !before.contains(file)).collect();
        if new.iter().any(|file| is_whole(file)) { return Ok(true); }
        if start.elapsed() > if new.is_empty() { patience } else { WRITING } { return Ok(false); }
    }
}

/// Folders where a recorder keeps its unfinished parts are left out.
fn videos(folder: &Path, depth: usize) -> Vec<PathBuf> {
    let mut found = Vec::new();
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let (path, name) = (entry.path(), entry.file_name().to_string_lossy().to_lowercase());
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_dir() {
            let working = name.starts_with('.') || ["temp", "tmp", "cache"].iter().any(|word| name.contains(word));
            if depth > 1 && !working { found.extend(videos(&path, depth - 1)); }
        } else if path.extension().is_some_and(|ending| VIDEOS.iter().any(|video| ending.eq_ignore_ascii_case(video))) { found.push(path); }
    }
    found
}

/// The file is there, has something in it and does not grow any more.
pub fn is_whole(file: &Path) -> bool {
    let size = || fs::metadata(file).map_or(0, |data| data.len());
    let first = size();
    if first == 0 { return false; }
    thread::sleep(STEADY);
    size() == first
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let folder = std::env::temp_dir().join(format!("masterhub-x-clips-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&folder);
            fs::create_dir_all(folder.join("Farm")).unwrap();
            fs::write(folder.join("Farm/old.mp4"), "old").unwrap();
            Self(folder)
        }
    }
    impl Drop for Folder { fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); } }

    #[test]
    fn a_clip_is_saved_when_its_file_is_whole() {
        let folder = Folder::new("whole");
        let file = folder.0.join("Farm/new.MP4");
        let own = file.clone();
        let press = move || {
            thread::spawn(move || {
                let mut out = fs::File::create(own).unwrap();
                for _ in 0..10 { out.write_all(&[1; 1000]).unwrap(); thread::sleep(Duration::from_millis(100)); }
            });
            Ok(())
        };
        assert_eq!(proven(&folder.0, press, Duration::from_secs(5)), Ok(true));
        assert_eq!(fs::metadata(&file).unwrap().len(), 10_000);
    }

    #[test]
    fn a_clip_without_a_new_file_is_not_saved() {
        let folder = Folder::new("none");
        let short = Duration::from_millis(900);
        let other = || {
            fs::create_dir_all(folder.0.join(".temp")).unwrap();
            fs::write(folder.0.join(".temp/part.mp4"), "part").unwrap();
            fs::write(folder.0.join("picture.png"), "picture").unwrap();
            fs::write(folder.0.join("Farm/old.mp4"), "old and longer").unwrap();
            Ok(())
        };
        assert_eq!(proven(&folder.0, other, short), Ok(false));
        assert_eq!(proven(&folder.0, || Err("no keys".into()), short), Err("no keys".into()));
        assert!(proven(&folder.0.join("gone"), || panic!("nothing may be pressed"), short).is_err());
    }
}
