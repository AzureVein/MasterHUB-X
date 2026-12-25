//! Notices files that a browser has finished downloading.
//!
//! Based on `moments_deck.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::shell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use windows::Win32::System::Com::CoTaskMemFree;
use windows::Win32::UI::Shell::{FOLDERID_Downloads, SHGetKnownFolderPath, KF_FLAG_DEFAULT};

/// Endings that browsers add until the file is whole.
const UNFINISHED: [&str; 4] = [".crdownload", ".part", ".download", ".opdownload"];
/// Some browsers give the file its name only at the end, so the newest one is taken.
const FRESH: Duration = Duration::from_secs(8);
/// Files that only show something. Others could start a program, so only their folder is opened.
const DOCUMENTS: [&str; 24] = [
    "pdf", "txt", "md", "csv", "png", "jpg", "jpeg", "gif", "webp", "tif", "tiff", "bmp", "svg", "mp3", "wav", "flac", "ogg", "m4a", "mp4", "mkv", "mov", "webm", "docx", "xlsx",
];

/// A file in the folder.
struct Entry { name: String, size: u64, changed: SystemTime }

#[derive(Default)]
pub struct DownloadWatcher {
    folder: Option<PathBuf>,
    /// Sizes of the unfinished files, and whether each has grown while it was watched. Nothing before the first look.
    growing: Option<HashMap<String, (u64, bool)>>,
}

impl DownloadWatcher {
    /// Files that were finished since the last call.
    pub fn next(&mut self) -> Vec<PathBuf> {
        if self.folder.is_none() { self.folder = downloads_folder(); }
        let Some(folder) = self.folder.clone() else { return Vec::new() };
        let Ok(files) = std::fs::read_dir(&folder) else { return Vec::new() };
        let entries: Vec<Entry> = files.flatten().filter_map(|file| {
            let name = file.file_name().to_string_lossy().into_owned();
            // The list of the folder keeps the old size of a file that is being written.
            let data = if final_name(&name).is_some() { std::fs::metadata(file.path()) } else { file.metadata() }.ok()?;
            data.is_file().then(|| Entry { name, size: data.len(), changed: data.modified().unwrap_or(SystemTime::UNIX_EPOCH) })
        }).collect();
        self.compare(&entries, SystemTime::now()).into_iter().map(|name| folder.join(name)).collect()
    }

    fn compare(&mut self, entries: &[Entry], now: SystemTime) -> Vec<String> {
        let first = self.growing.is_none();
        let before = self.growing.take().unwrap_or_default();
        // What lies there at the first look may be years old.
        let growing: HashMap<String, (u64, bool)> = entries.iter().filter(|entry| final_name(&entry.name).is_some())
            .map(|entry| (entry.name.clone(), (entry.size, before.get(&entry.name).map_or(!first, |(size, grew)| *grew || *size != entry.size)))).collect();
        let whole = |name: &str| entries.iter().any(|entry| entry.name == name && entry.size > 0);
        let newest = || entries.iter().filter(|entry| final_name(&entry.name).is_none() && entry.size > 0 && now.duration_since(entry.changed).map_or(true, |age| age < FRESH)).max_by_key(|entry| entry.changed);
        let mut finished: Vec<String> = before.iter().filter(|(name, (_, grew))| *grew && !growing.contains_key(*name))
            .filter_map(|(name, _)| final_name(name).filter(|name| whole(name)).map(String::from).or_else(|| newest().map(|entry| entry.name.clone()))).collect();
        self.growing = Some(growing);
        finished.sort();
        finished.dedup();
        finished
    }
}

fn final_name(name: &str) -> Option<&str> { UNFINISHED.iter().find_map(|ending| name.strip_suffix(ending)).filter(|name| !name.is_empty()) }

fn downloads_folder() -> Option<PathBuf> {
    // SAFETY: the text is copied and then freed.
    unsafe {
        let text = SHGetKnownFolderPath(&FOLDERID_Downloads, KF_FLAG_DEFAULT, None).ok()?;
        let path = text.to_string().ok().map(PathBuf::from);
        CoTaskMemFree(Some(text.0.cast_const().cast()));
        path
    }
}

/// Whether the file only shows something.
pub fn is_document(file: &Path) -> bool { file.extension().and_then(|ending| ending.to_str()).is_some_and(|ending| DOCUMENTS.contains(&ending.to_lowercase().as_str())) }

/// Opens a document. Anything else is only shown in its folder.
pub fn open_download(file: &Path) -> Result<(), String> {
    if !file.is_file() { return Err(format!("Nie ma takiego pliku: {}", file.display())); }
    if is_document(file) { return shell::open(&file.to_string_lossy(), ""); }
    shell::open("explorer.exe", &format!("/select,\"{}\"", file.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_finished_when_its_unfinished_one_is_gone() {
        let now = SystemTime::now();
        let entry = |name: &str, size, age| Entry { name: name.into(), size, changed: now - Duration::from_secs(age) };
        let mut watcher = DownloadWatcher::default();
        assert!(watcher.compare(&[entry("old.zip.part", 5, 9999)], now).is_empty());
        // Chrome does not tell the name, Firefox keeps an empty file next to it.
        assert!(watcher.compare(&[entry("Niepotwierdzony 1.crdownload", 5, 0), entry("film.mp4", 0, 0), entry("film.mp4.part", 9, 0)], now).is_empty());
        assert!(watcher.compare(&[entry("Niepotwierdzony 1.crdownload", 8, 0), entry("film.mp4", 0, 0), entry("film.mp4.part", 20, 0)], now).is_empty());
        assert_eq!(watcher.compare(&[entry("film.mp4", 40, 0), entry("Niepotwierdzony 1.crdownload", 9, 0)], now), ["film.mp4"]);
        assert_eq!(watcher.compare(&[entry("film.mp4", 40, 5), entry("raport.pdf", 9, 1)], now), ["raport.pdf"]);
        assert!(watcher.compare(&[entry("film.mp4", 40, 5), entry("raport.pdf", 9, 1)], now).is_empty());
    }

    #[test]
    fn a_cancelled_or_old_download_is_not_news() {
        let now = SystemTime::now();
        let entry = |name: &str, age| Entry { name: name.into(), size: 5, changed: now - Duration::from_secs(age) };
        let mut watcher = DownloadWatcher::default();
        watcher.compare(&[entry("old.zip.part", 9999), entry("x.txt", 60)], now);
        watcher.compare(&[entry("x.txt", 60), entry("new.zip.part", 0)], now);
        assert!(watcher.compare(&[entry("x.txt", 60)], now).is_empty());
    }

    #[test]
    fn a_program_is_never_started() {
        assert!(is_document(Path::new(r"c:\x\Raport.PDF")));
        for name in ["setup.exe", "a.lnk", "a.docm", "a.zip", "a.html", "none"] { assert!(!is_document(Path::new(name)), "{name}"); }
    }
}
