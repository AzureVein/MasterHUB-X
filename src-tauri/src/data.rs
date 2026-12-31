//! Profiles, macros, rules and settings, kept as readable JSON files. The UI knows what they mean, this module only keeps them safe.

use action_executor_windows as executor;
use serde::Serialize;
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const PROFILES: &str = "profiles";
/// Names the active profile and the order. It is written last, so its presence means that everything else is there.
const ORDER: &str = "order";
/// One change at a time.
static BUSY: Mutex<()> = Mutex::new(());

#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct Data {
    files: BTreeMap<String, String>,
    /// Files that could not be understood. They were set aside under another name.
    broken: Vec<String>,
}

/// Accepts only names that the UI makes, so a name never leads out of the folder.
fn is_name(name: &str) -> bool {
    [ORDER, "computer", "macros", "next", "rules", "settings", "themes"].contains(&name)
        || name.strip_prefix("profiles/").is_some_and(|id| (1..=80).contains(&id.len()) && id.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-'))
}

fn file(folder: &Path, name: &str) -> PathBuf { folder.join(format!("{name}.json")) }

/// Names of the files with data. A profile added by hand may have any name.
fn names(folder: &Path, within: &str) -> io::Result<Vec<String>> {
    let entries = match fs::read_dir(folder.join(within)) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        entries => entries?,
    };
    let mut names = Vec::new();
    for entry in entries {
        let entry = entry?;
        let Some(name) = entry.file_name().to_str().and_then(|name| name.strip_suffix(".json")).map(str::to_owned) else { continue };
        if !entry.file_type()?.is_file() { continue; }
        if within.is_empty() { if is_name(&name) { names.push(name); } } else { names.push(format!("{within}/{name}")); }
    }
    names.sort();
    Ok(names)
}

/// Fails when any file cannot be read at all, because a program that starts without it would write over it.
fn load(folder: &Path, now: u64) -> io::Result<Data> {
    let mut data = Data::default();
    for name in names(folder, "")?.into_iter().chain(names(folder, PROFILES)?) {
        let path = file(folder, &name);
        let text = String::from_utf8(fs::read(&path)?).ok().map(|text| text.trim_start_matches('\u{feff}').to_owned());
        match text.filter(|text| serde_json::from_str::<serde::de::IgnoredAny>(text).is_ok()) {
            Some(text) => { data.files.insert(name, text); }
            None => {
                fs::rename(&path, folder.join(format!("{name}.{now}.broken")))?;
                data.broken.push(format!("{name}.json"));
            }
        }
    }
    Ok(data)
}

/// A file that was cut off by a power failure must not replace a complete one.
pub(crate) fn write(folder: &Path, name: &str, content: &str) -> io::Result<()> {
    let path = file(folder, name);
    if let Some(parent) = path.parent() { fs::create_dir_all(parent)?; }
    let unfinished = folder.join("unfinished.tmp");
    let mut target = File::create(&unfinished)?;
    target.write_all(content.as_bytes())?;
    target.sync_all()?;
    drop(target);
    fs::rename(&unfinished, path)
}

fn save(folder: &Path, files: &BTreeMap<String, String>, removed: &[String]) -> io::Result<()> {
    if !files.keys().all(|name| is_name(name)) || !removed.iter().all(|name| is_profile(name)) { return Err(io::Error::other("nieznana nazwa pliku")); }
    let (last, first): (Vec<_>, Vec<_>) = files.iter().partition(|(name, _)| *name == ORDER);
    for (name, content) in first.into_iter().chain(last) { write(folder, name, content)?; }
    for name in removed {
        match fs::remove_file(file(folder, name)) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
            _ => {}
        }
    }
    Ok(())
}

/// Only a profile may be removed. It may have come from a file with any name, but never from another folder.
fn is_profile(name: &str) -> bool {
    name.strip_prefix("profiles/").is_some_and(|name| !name.is_empty() && !name.contains(['/', '\\', ':']))
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|path| path.join("data")).map_err(|error| format!("Nie udało się znaleźć folderu z danymi: {error}"))
}

#[tauri::command(async)]
pub fn load_data(app: AppHandle) -> Result<Data, String> {
    let _busy = BUSY.lock().unwrap_or_else(PoisonError::into_inner);
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_millis() as u64);
    load(&folder(&app)?, now).map_err(|error| format!("Nie udało się odczytać profili: {error}"))
}

#[tauri::command(async)]
pub fn save_data(app: AppHandle, files: BTreeMap<String, String>, removed: Vec<String>) -> Result<(), String> {
    let _busy = BUSY.lock().unwrap_or_else(PoisonError::into_inner);
    save(&folder(&app)?, &files, &removed).map_err(|error| format!("Nie udało się zapisać profili: {error}"))
}

#[tauri::command(async)]
pub fn data_folder(app: AppHandle) -> Result<String, String> { Ok(executor::path_for_others(folder(&app)?).to_string_lossy().into_owned()) }

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("masterhubx-data-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            Self(path)
        }
        fn save(&self, files: &[(&str, &str)], removed: &[&str]) -> io::Result<()> {
            save(&self.0, &files.iter().map(|(name, text)| (name.to_string(), text.to_string())).collect(), &removed.iter().map(ToString::to_string).collect::<Vec<_>>())
        }
        fn files(&self) -> Vec<(String, String)> { load(&self.0, 1).unwrap().files.into_iter().collect() }
    }
    impl Drop for Folder {
        fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
    }

    #[test]
    fn data_comes_back_as_it_was_saved() {
        let folder = Folder::new("back");
        assert_eq!(load(&folder.0, 1).unwrap(), Data::default());
        folder.save(&[("order", "[]"), ("profiles/a-1", r#"{"name":"Zażółć"}"#), ("macros", "[1]")], &[]).unwrap();
        folder.save(&[("macros", "[2]")], &["profiles/gone"]).unwrap();
        assert_eq!(folder.files(), [("macros", "[2]"), ("order", "[]"), ("profiles/a-1", r#"{"name":"Zażółć"}"#)].map(|(a, b)| (a.to_owned(), b.to_owned())));
        folder.save(&[], &["profiles/a-1"]).unwrap();
        assert_eq!(folder.files().len(), 2);
        assert!(!folder.0.join("unfinished.tmp").exists());
    }

    #[test]
    fn a_broken_file_is_set_aside_and_the_others_are_read() {
        let folder = Folder::new("broken");
        folder.save(&[("order", "[]"), ("profiles/a", "{}"), ("profiles/b", r#"{"name":"#)], &[]).unwrap();
        let data = load(&folder.0, 7).unwrap();
        assert_eq!(data.broken, ["profiles/b.json"]);
        assert_eq!(data.files.len(), 2);
        assert_eq!(fs::read_to_string(folder.0.join("profiles/b.7.broken")).unwrap(), r#"{"name":"#);
        assert!(load(&folder.0, 8).unwrap().broken.is_empty());
    }

    #[test]
    fn a_profile_put_there_by_hand_is_read_and_can_be_removed() {
        let folder = Folder::new("hand");
        fs::create_dir_all(folder.0.join("profiles")).unwrap();
        fs::write(folder.0.join("profiles/Mój profil.json"), "\u{feff}{}").unwrap();
        assert_eq!(folder.files(), [("profiles/Mój profil".to_owned(), "{}".to_owned())]);
        folder.save(&[], &["profiles/Mój profil"]).unwrap();
        assert!(folder.files().is_empty());
    }

    #[test]
    fn a_name_never_leads_out_of_the_folder() {
        let folder = Folder::new("names");
        for name in ["other", "profiles/", "profiles/../a", "profiles/A", "../a", "profiles/a/b", "profiles/c:x"] {
            assert!(folder.save(&[("macros", "[]"), (name, "{}")], &[]).is_err(), "{name}");
        }
        for name in ["order", "settings", "../a", "profiles/../a", r"profiles/..\a", "profiles/"] {
            assert!(folder.save(&[], &[name]).is_err(), "{name}");
        }
        assert!(!folder.0.exists());
    }

    #[test]
    fn a_file_that_cannot_be_read_stops_the_loading() {
        use std::os::windows::fs::OpenOptionsExt;
        let folder = Folder::new("locked");
        folder.save(&[("order", "[]"), ("profiles/a", "{}")], &[]).unwrap();
        let _locked = fs::OpenOptions::new().read(true).share_mode(0).open(folder.0.join("profiles/a.json")).unwrap();
        assert!(load(&folder.0, 1).is_err());
        assert!(folder.save(&[("profiles/a", "[]")], &[]).is_err());
    }
}
