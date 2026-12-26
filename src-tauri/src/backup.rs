//! Copies of the profiles, macros and rules kept as files, so that a mistake can be taken back also after a restart.
//! The copies made before importing, deleting and restoring follow the idea of HubDeck (https://github.com/Przemotar/hubdeck).

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const KEPT: usize = 30;
const REASONS: [&str; 6] = ["daily", "manual", "import", "delete", "restore", "upgrade"];

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Backup {
    /// Name of the file without the extension.
    id: String,
    /// Milliseconds since 1970.
    time: u64,
    reason: String,
}

/// Accepts only names that this module makes, so an id never leads out of the folder.
fn parse(id: &str) -> Option<Backup> {
    let (time, reason) = id.split_once('-')?;
    if time.len() > 15 || !time.bytes().all(|byte| byte.is_ascii_digit()) || !REASONS.contains(&reason) { return None; }
    Some(Backup { id: id.into(), time: time.parse().ok()?, reason: reason.into() })
}

/// The newest first.
fn list(folder: &Path) -> Vec<Backup> {
    let mut backups: Vec<Backup> = fs::read_dir(folder).into_iter().flatten().flatten()
        .filter_map(|entry| parse(entry.file_name().to_str()?.strip_suffix(".json")?)).collect();
    backups.sort_by(|a, b| b.time.cmp(&a.time).then_with(|| b.id.cmp(&a.id)));
    backups
}

fn file(folder: &Path, id: &str) -> PathBuf { folder.join(format!("{id}.json")) }

/// Nothing is written when the newest copy already has the same content.
fn create(folder: &Path, reason: &str, content: &str, now: u64) -> std::io::Result<()> {
    if !REASONS.contains(&reason) { return Err(std::io::Error::other("nieznany powód kopii")); }
    fs::create_dir_all(folder)?;
    let old = list(folder);
    if old.first().is_some_and(|newest| fs::read(file(folder, &newest.id)).is_ok_and(|bytes| bytes == content.as_bytes())) { return Ok(()); }
    // Two copies in one millisecond would have the same name, and the clock may have been moved back.
    let time = old.first().map_or(now, |newest| now.max(newest.time + 1));
    let id = format!("{time}-{reason}");
    // A copy that was cut off by a power failure must not look like a complete one.
    let unfinished = folder.join("unfinished.tmp");
    fs::write(&unfinished, content)?;
    fs::rename(&unfinished, file(folder, &id))?;
    for extra in list(folder).iter().skip(KEPT) { let _ = fs::remove_file(file(folder, &extra.id)); }
    Ok(())
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|path| path.join("backups")).map_err(|error| format!("Nie udało się znaleźć folderu kopii zapasowych: {error}"))
}

#[tauri::command(async)]
pub fn list_backups(app: AppHandle) -> Result<Vec<Backup>, String> { Ok(list(&folder(&app)?)) }

/// Returns the list with the new copy.
#[tauri::command(async)]
pub fn create_backup(app: AppHandle, reason: String, content: String) -> Result<Vec<Backup>, String> {
    let folder = folder(&app)?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_millis() as u64);
    create(&folder, &reason, &content, now).map_err(|error| format!("Nie udało się zrobić kopii zapasowej: {error}"))?;
    Ok(list(&folder))
}

#[tauri::command(async)]
pub fn read_backup(app: AppHandle, id: String) -> Result<String, String> {
    if parse(&id).is_none() { return Err("Nie ma takiej kopii zapasowej.".into()); }
    fs::read_to_string(file(&folder(&app)?, &id)).map_err(|error| format!("Nie udało się odczytać kopii zapasowej: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("masterhubx-backup-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            Self(path)
        }
    }
    impl Drop for Folder { fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); } }

    #[test]
    fn keeps_the_newest_copies() {
        let folder = Folder::new("newest");
        for index in 0..35 { create(&folder.0, "manual", &index.to_string(), 1000 + index).unwrap(); }
        let backups = list(&folder.0);
        assert_eq!((backups.len(), backups[0].time, backups[29].time), (30, 1034, 1005));
        assert_eq!(fs::read_to_string(file(&folder.0, &backups[0].id)).unwrap(), "34");
        assert_eq!(fs::read_dir(&folder.0).unwrap().count(), 30);
    }

    #[test]
    fn the_same_content_is_not_repeated_and_the_order_survives_the_clock() {
        let folder = Folder::new("same");
        create(&folder.0, "daily", "a", 500).unwrap();
        create(&folder.0, "import", "a", 600).unwrap();
        create(&folder.0, "import", "b", 100).unwrap();
        assert_eq!(list(&folder.0).iter().map(|item| item.id.as_str()).collect::<Vec<_>>(), ["501-import", "500-daily"]);
        assert!(create(&folder.0, "other", "c", 700).is_err());
    }

    #[test]
    fn foreign_files_and_paths_are_not_copies() {
        for id in ["", "daily", "12", "12-", "12-other", r"..\12-daily", "12-daily.json", "a-daily", "-daily", "9999999999999999-daily"] { assert_eq!(parse(id), None, "{id}"); }
        assert_eq!(parse("12-daily").unwrap().time, 12);
        let folder = Folder::new("foreign");
        fs::create_dir_all(&folder.0).unwrap();
        fs::write(folder.0.join("notes.json"), "x").unwrap();
        create(&folder.0, "daily", "a", 1).unwrap();
        assert_eq!(list(&folder.0).len(), 1);
        assert!(folder.0.join("notes.json").exists());
    }
}
