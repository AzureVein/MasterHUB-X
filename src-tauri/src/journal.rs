//! A small log file about the modules: when they connect and disconnect, what could not be sent and when the computer slept.
//! It holds no names of programs, no paths and no contents of the profiles.
//! What breaks inside the application is there with its place in the code.

use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use action_executor_windows as executor;
use system_readings_windows::local_stamp;
use tauri::{AppHandle, Manager};

const FILE: &str = "masterhub-x.log";
/// The file before the current one.
const OLD_FILE: &str = "masterhub-x.old.log";
const SIZE_LIMIT: u64 = 256 * 1024;

pub struct Journal { folder: Option<PathBuf>, writing: Mutex<()> }

impl Journal {
    pub fn new(app: &AppHandle) -> Self { Self { folder: folder(app).ok(), writing: Mutex::new(()) } }

    pub fn write(&self, line: &str) {
        println!("{line}");
        let Some(folder) = &self.folder else { return };
        let _guard = self.writing.lock().unwrap_or_else(PoisonError::into_inner);
        if let Err(error) = append(folder, &format!("{} {}", local_stamp(), line.replace(['\r', '\n'], " "))) { eprintln!("[JOURNAL-ERROR] {error}"); }
    }
}

/// For the guard, which works when the application is gone.
pub fn note(folder: &Path, line: &str) { let _ = append(folder, &format!("{} {line}", local_stamp())); }

pub fn write(app: &AppHandle, line: &str) { app.state::<Journal>().write(line); }

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|path| path.join("logs")).map_err(|error| format!("Nie udało się znaleźć folderu dziennika: {error}"))
}

fn append(folder: &Path, line: &str) -> io::Result<()> {
    fs::create_dir_all(folder)?;
    let file = folder.join(FILE);
    if fs::metadata(&file).is_ok_and(|data| data.len() >= SIZE_LIMIT) { fs::rename(&file, folder.join(OLD_FILE))?; }
    writeln!(OpenOptions::new().create(true).append(true).open(file)?, "{line}")
}

/// Both files, from the oldest line.
pub fn text(app: &AppHandle) -> String {
    let Ok(folder) = folder(app) else { return String::new() };
    [OLD_FILE, FILE].iter().filter_map(|name| fs::read(folder.join(name)).ok()).map(|bytes| String::from_utf8_lossy(&bytes).into_owned()).collect()
}

#[tauri::command]
pub fn log_folder(app: AppHandle) -> Result<String, String> { Ok(executor::path_for_others(folder(&app)?).to_string_lossy().into_owned()) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_log_never_grows_without_limit() {
        let folder = std::env::temp_dir().join(format!("masterhubx-journal-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        let line = "x".repeat(1023);
        for _ in 0..600 { append(&folder, &line).unwrap(); }
        let size = |name: &str| fs::metadata(folder.join(name)).unwrap().len();
        assert_eq!((size(OLD_FILE), size(FILE)), (SIZE_LIMIT, 88 * 1024));
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 2);
        fs::remove_dir_all(&folder).unwrap();
    }
}
