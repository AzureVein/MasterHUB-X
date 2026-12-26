//! A small log file about the modules: when they connect and disconnect, what could not be sent and when the computer slept.
//! It holds no names of programs, no paths and no contents of the profiles.

use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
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

#[tauri::command]
pub fn log_folder(app: AppHandle) -> Result<String, String> { Ok(folder(&app)?.to_string_lossy().into_owned()) }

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
