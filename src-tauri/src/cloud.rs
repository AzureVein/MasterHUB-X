//! Files of profiles and of the settings on the cloud account of the user.
//! What to take and what to write is decided by the window (`shared.ts`).

use action_engine::Task;
use action_executor_windows as executor;
use cloud_client::{sign_in, App, Cloud, Files, Outside, Reply, Service};
use serde::Serialize;
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::{AppHandle, State};

/// A profile with pictures and animations.
const FILE_LIMIT: usize = 100 * 1024 * 1024;
/// The settings and the rules.
const COMMON: &str = "settings";

/// The registration of MasterHUB X at each service. The numbers are public. While one is empty, its sign-in is not available.
/// How to get them: docs/releasing.md.
fn app(service: Service) -> App {
    match service {
        Service::OneDrive => App { id: "b6035a6e-fec8-493b-8ceb-f222846eb194", secret: None },
        // Google does not treat this secret as one, but services that look for leaked passwords do, so it comes from the build.
        Service::GoogleDrive => App { id: "537502964388-s1nbl347uobvt2fq6vva9c8289q4o99c.apps.googleusercontent.com", secret: option_env!("MASTERHUB_X_GOOGLE_SECRET") },
        Service::Dropbox => App { id: "0jm8p465mfh3uvi", secret: None },
    }
}

/// Requests, secrets and the browser of Windows. A test build has its own secrets.
struct Windows { identifier: String }

impl Windows { fn secret(&self, service: Service) -> String { format!("{}/cloud-{}", self.identifier, service.name().to_lowercase()) } }

impl Outside for Windows {
    fn send(&self, method: &str, headers: &[String], address: &str, body: &str) -> Result<Reply, String> {
        let answer = executor::exchange_file(method, headers, address, body, FILE_LIMIT)?;
        Ok(Reply { status: answer.status, body: String::from_utf8_lossy(&answer.content).into_owned(), location: answer.location, cut: answer.cut })
    }
    fn token(&self, service: Service) -> Result<Option<String>, String> { executor::read_secret(&self.secret(service)) }
    fn store_token(&self, service: Service, token: Option<&str>) -> Result<(), String> { executor::store_secret(&self.secret(service), token) }
    fn random(&self) -> Result<String, String> { executor::random_token() }
    fn open(&self, address: &str) -> Result<(), String> { executor::perform(&Task::Open { target: address.into(), arguments: String::new() }) }
}

/// Google does not let a desktop application in without its secret, which only official builds have.
fn is_ready(service: Service) -> bool {
    let App { id, secret } = app(service);
    !id.is_empty() && (service != Service::GoogleDrive || secret.is_some_and(|secret| !secret.is_empty()))
}

pub struct Clouds {
    outside: Arc<Windows>,
    /// One request at a time for each account.
    accounts: BTreeMap<Service, Mutex<Cloud>>,
    /// Ends the sign-in that waits for the browser.
    stop: Mutex<Arc<AtomicBool>>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> { mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

impl Clouds {
    pub fn new(handle: &AppHandle) -> Self {
        let outside = Arc::new(Windows { identifier: handle.config().identifier.clone() });
        let accounts = Service::ALL.map(|service| (service, Mutex::new(Cloud::new(outside.clone(), service, app(service))))).into();
        Self { outside, accounts, stop: Mutex::default() }
    }
    fn account(&self, service: Service) -> MutexGuard<'_, Cloud> { lock(&self.accounts[&service]) }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Account { service: Service, /** This version can sign in there. */ ready: bool, signed_in: bool }

#[tauri::command(async)]
pub fn list_clouds(clouds: State<'_, Clouds>) -> Vec<Account> {
    Service::ALL.map(|service| Account { service, ready: is_ready(service), signed_in: matches!(clouds.outside.token(service), Ok(Some(_))) }).into()
}

/// Answers after the user has agreed in the browser. A second call replaces the first one.
#[tauri::command(async)]
pub fn sign_in_cloud(clouds: State<'_, Clouds>, service: Service) -> Result<(), String> {
    if !is_ready(service) { return Err(format!("W tej wersji nie ma jeszcze logowania: {}.", service.name())); }
    let stop = Arc::new(AtomicBool::new(false));
    std::mem::replace(&mut *lock(&clouds.stop), stop.clone()).store(true, Ordering::Relaxed);
    sign_in(&*clouds.outside, service, app(service), &stop)?;
    clouds.account(service).forget();
    Ok(())
}

#[tauri::command]
pub fn stop_cloud_sign_in(clouds: State<'_, Clouds>) { lock(&clouds.stop).store(true, Ordering::Relaxed); }

#[tauri::command(async)]
pub fn sign_out_cloud(clouds: State<'_, Clouds>, service: Service) -> Result<(), String> { clouds.account(service).sign_out() }

/// Names that the window makes.
fn is_name(name: &str) -> bool {
    name == COMMON || name.strip_prefix("profile-").or_else(|| name.strip_prefix("gone-"))
        .is_some_and(|id| (1..=80).contains(&id.len()) && id.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-'))
}

fn check<'a>(mut names: impl Iterator<Item = &'a String>) -> Result<(), String> { if names.all(|name| is_name(name)) { Ok(()) } else { Err("Nieznana nazwa pliku.".into()) } }

/// Names with a mark that changes together with the file.
#[tauri::command(async)]
pub fn list_shared(clouds: State<'_, Clouds>, service: Service) -> Result<Files, String> {
    let mut files = clouds.account(service).list()?;
    files.retain(|name, _| is_name(name));
    Ok(files)
}

#[tauri::command(async)]
pub fn read_shared(clouds: State<'_, Clouds>, service: Service, name: String) -> Result<String, String> {
    check([&name].into_iter())?;
    clouds.account(service).read(&name)
}

#[tauri::command(async)]
pub fn change_shared(clouds: State<'_, Clouds>, service: Service, files: BTreeMap<String, String>, removed: Vec<String>) -> Result<(), String> {
    check(files.keys().chain(&removed))?;
    let mut account = clouds.account(service);
    for (name, content) in &files { account.write(name, content)?; }
    for name in &removed { account.remove(name)?; }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_to_its_own_files() {
        for name in ["settings", "profile-a1", "gone-a1-b"] { assert!(is_name(name), "{name}"); }
        for name in ["list", "settings2", "../profile-a", "profile-", "profile-a/b", "profile-A", "profile-a1 (1)", ""] { assert!(!is_name(name), "{name}"); }
    }
}
