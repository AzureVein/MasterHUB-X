//! Looks for new versions and installs the one that the user has chosen. Follows the solution of HubDeck (https://github.com/Przemotar/hubdeck).
//!
//! Every version has a file `latest.json` among the files of its release, with the address of the installer and its signature.
//! An installer with another signature is refused. Without a public key in `tauri.conf.json` nothing connects to the network.

use crate::journal;
use action_executor_windows as executor;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{AppHandle, Url};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

const REPOSITORY: &str = "AzureVein/MasterHUB-X";
const UPDATE_FILE: &str = "latest.json";
const GONE: &str = "Ta wersja nie jest już dostępna. Sprawdź aktualizacje jeszcze raz.";
const NO_CONNECTION: &str = "Nie udało się połączyć z serwerem aktualizacji. Sprawdź połączenie z internetem i spróbuj jeszcze raz.";
const NO_RELEASE: &str = "Serwer nie podaje teraz żadnej wersji do pobrania. Spróbuj później.";
const UNREADABLE: &str = "Nie udało się odczytać informacji o nowej wersji. Spróbuj później.";
const LIST_LIMIT: usize = 4 * 1024 * 1024;
/// For the small file with the description. Downloading the installer has no limit.
const CHECK_TIME: Duration = Duration::from_secs(20);

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Version {
    version: String,
    /// In Markdown.
    notes: String,
}

#[derive(Deserialize)]
struct Asset { name: String }
#[derive(Deserialize)]
struct Release { tag_name: String, draft: bool, prerelease: bool, body: Option<String>, #[serde(default)] assets: Vec<Asset> }

fn numbers(version: &str) -> Option<[u32; 3]> {
    let mut parts = version.split('.').map(|part| part.parse().ok());
    let all = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(all)
}

/// The newest one before `current` that this mechanism can install.
fn previous(releases: Vec<Release>, current: &str) -> Option<Version> {
    let current = numbers(current)?;
    releases.into_iter()
        .filter(|release| !release.draft && !release.prerelease && release.assets.iter().any(|asset| asset.name == UPDATE_FILE))
        .filter_map(|release| {
            let version = release.tag_name.strip_prefix('v')?.to_string();
            Some((numbers(&version).filter(|numbers| *numbers < current)?, Version { version, notes: release.body.unwrap_or_default() }))
        })
        .max_by_key(|(numbers, _)| *numbers)
        .map(|(_, version)| version)
}

/// Whether this build can be updated from inside. The Microsoft Store updates its edition itself.
#[tauri::command]
pub fn can_update(app: AppHandle) -> bool {
    !executor::is_from_store() && app.config().plugins.0.get("updater").and_then(|updater| updater.get("pubkey")?.as_str()).is_some_and(|key| !key.is_empty())
}

fn explain(error: &Error) -> &'static str {
    match error {
        Error::Reqwest(_) | Error::Network(_) => NO_CONNECTION,
        Error::ReleaseNotFound => NO_RELEASE,
        _ => UNREADABLE,
    }
}

/// The details go to the log, because they are in English and say little to the user.
fn failed(app: &AppHandle, message: &str, error: impl std::fmt::Display) -> String {
    journal::write(app, &format!("[UPDATE-ERROR] {error}"));
    message.into()
}

/// The newest version, or the given one, also when it is older than this one.
async fn find(app: &AppHandle, wanted: Option<String>) -> Result<Option<Update>, String> {
    if !can_update(app.clone()) { return Ok(None); }
    let mut updater = app.updater_builder().timeout(CHECK_TIME);
    if let Some(wanted) = wanted {
        let numbers = numbers(&wanted).ok_or(GONE)?;
        let [major, minor, patch] = numbers;
        let address = format!("https://github.com/{REPOSITORY}/releases/download/v{major}.{minor}.{patch}/{UPDATE_FILE}");
        updater = updater.endpoints(vec![Url::parse(&address).map_err(|error| failed(app, UNREADABLE, error))?]).map_err(|error| failed(app, UNREADABLE, error))?
            .version_comparator(move |_, release| release.version.to_string() == wanted);
    }
    let explained = |error: Error| failed(app, explain(&error), error);
    updater.build().map_err(explained)?.check().await.map_err(explained)
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<Version>, String> {
    Ok(find(&app, None).await?.map(|update| Version { version: update.version, notes: update.body.unwrap_or_default() }))
}

#[tauri::command(async)]
pub fn previous_version(app: AppHandle) -> Result<Option<Version>, String> {
    if !can_update(app.clone()) { return Ok(None); }
    let list = executor::read_address(&format!("https://api.github.com/repos/{REPOSITORY}/releases?per_page=30"), LIST_LIMIT).map_err(|error| failed(&app, NO_CONNECTION, error))?;
    Ok(previous(serde_json::from_slice(&list).map_err(|error| failed(&app, UNREADABLE, error))?, &app.package_info().version.to_string()))
}

/// Downloads the installer, checks its signature and starts it. The installer opens the application again.
#[tauri::command]
pub async fn install_version(app: AppHandle, version: String, older: bool) -> Result<(), String> {
    let update = find(&app, older.then(|| version.clone())).await?.filter(|update| update.version == version)
        .ok_or(GONE)?;
    let installer = update.download(|_, _| {}, || {}).await.map_err(|error| match error {
        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) => "Pobrany plik nie ma podpisu MasterHUB X, więc nie został uruchomiony.".into(),
        error => failed(&app, "Nie udało się pobrać aktualizacji. Sprawdź połączenie z internetem i spróbuj jeszcze raz.", error),
    })?;
    // This ends the application.
    update.install(installer).map_err(|error| format!("Nie udało się uruchomić instalatora: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn errors_are_explained() {
        assert_eq!([explain(&Error::ReleaseNotFound), explain(&Error::Network(String::new())), explain(&Error::EmptyEndpoints)], [NO_RELEASE, NO_CONNECTION, UNREADABLE]);
    }

    #[test]
    fn the_previous_version_is_the_newest_older_one_with_an_update_file() {
        let list = |text: &str| serde_json::from_str::<Vec<Release>>(text).unwrap();
        let release = |tag: &str, draft: bool, prerelease: bool, file: &str| format!(r#"{{"tag_name":"{tag}","draft":{draft},"prerelease":{prerelease},"body":"notes {tag}","assets":[{{"name":"{file}"}}]}}"#);
        let all = format!("[{}]", [
            release("v0.30.0", false, false, UPDATE_FILE), release("v0.29.0", false, false, UPDATE_FILE), release("v0.9.0", false, false, UPDATE_FILE), release("v0.28.0", false, false, UPDATE_FILE),
            release("v0.28.1", true, false, UPDATE_FILE), release("v0.28.2", false, true, UPDATE_FILE), release("v0.28.3", false, false, "setup.exe"), release("test", false, false, UPDATE_FILE),
        ].join(","));
        assert_eq!(previous(list(&all), "0.29.0"), Some(Version { version: "0.28.0".into(), notes: "notes v0.28.0".into() }));
        assert_eq!(previous(list(&all), "0.9.0"), None);
        assert_eq!(previous(Vec::new(), "0.29.0"), None);
        assert_eq!([numbers("1.2.3"), numbers("1.2"), numbers("1.2.3.4"), numbers("1.2.x"), numbers("1.2.3/..")], [Some([1, 2, 3]), None, None, None, None]);
    }
}
