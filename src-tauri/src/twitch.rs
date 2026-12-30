//! Connects Twitch with the actions and the window.

use action_engine::{Task, TwitchTask};
use action_executor_windows as executor;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager, State};
use twitch_client::{sign_in, Outside, Reply, Snapshot, TwitchLink, Wanted};

const ANSWER_LIMIT: usize = 1024 * 1024;

/// Requests, secrets, the browser and the clipboard of Windows.
struct Windows { secret: String }

impl Outside for Windows {
    fn send(&self, method: &str, headers: &[String], address: &str, body: &str) -> Result<Reply, String> {
        let answer = executor::exchange(method, headers, address, body, ANSWER_LIMIT)?;
        Ok(Reply { status: answer.status, body: String::from_utf8_lossy(&answer.content).into_owned() })
    }
    fn token(&self) -> Result<Option<String>, String> { executor::read_secret(&self.secret) }
    fn store_token(&self, token: Option<&str>) -> Result<(), String> { executor::store_secret(&self.secret, token) }
    fn open(&self, address: &str) -> Result<(), String> { executor::perform(&Task::Open { target: address.into(), arguments: String::new() }) }
    fn copy(&self, text: &str) -> Result<(), String> { executor::perform(&Task::CopyText(text.into())) }
}

pub struct Twitch {
    app: AppHandle,
    link: TwitchLink,
    outside: Arc<Windows>,
    state: Mutex<Snapshot>,
    client_id: Mutex<String>,
    /// Ends the sign-in that waits for the browser.
    stop: Mutex<Arc<AtomicBool>>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> { mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

impl Twitch {
    pub fn start(app: AppHandle) -> Self {
        // A test build has its own secret.
        let outside = Arc::new(Windows { secret: format!("{}/twitch", app.config().identifier) });
        let own = app.clone();
        let link = TwitchLink::start(outside.clone(), move |state| {
            // The thread may be faster than `manage`.
            if let Some(twitch) = app.try_state::<Self>() { *lock(&twitch.state) = state.clone(); }
            let _ = app.emit("twitch-state", state);
        });
        Self { app: own, link, outside, state: Mutex::default(), client_id: Mutex::default(), stop: Mutex::default() }
    }

    pub fn perform(&self, task: TwitchTask, done: impl FnOnce(Result<(), String>) + Send + 'static) { self.link.perform(task, done); }

    fn set_up(&self) { self.link.setup(lock(&self.client_id).clone()); }
}

#[tauri::command]
pub fn get_twitch_state(twitch: State<'_, Twitch>) -> Snapshot { lock(&twitch.state).clone() }

#[tauri::command]
pub fn set_twitch_client(twitch: State<'_, Twitch>, client_id: String) {
    *lock(&twitch.client_id) = client_id;
    twitch.set_up();
}

/// The code for the page of Twitch comes with the `twitch-code` event. Answers after the user has agreed there. A second call replaces the first one.
#[tauri::command(async)]
pub fn sign_in_twitch(twitch: State<'_, Twitch>) -> Result<(), String> {
    let stop = Arc::new(AtomicBool::new(false));
    std::mem::replace(&mut *lock(&twitch.stop), stop.clone()).store(true, Ordering::Relaxed);
    let client_id = lock(&twitch.client_id).clone();
    sign_in(&*twitch.outside, &client_id, &stop, |code| { let _ = twitch.app.emit("twitch-code", code); })?;
    twitch.set_up();
    Ok(())
}

#[tauri::command]
pub fn stop_twitch_sign_in(twitch: State<'_, Twitch>) { lock(&twitch.stop).store(true, Ordering::Relaxed); }

#[tauri::command(async)]
pub fn sign_out_twitch(twitch: State<'_, Twitch>) -> Result<(), String> {
    twitch.outside.store_token(None)?;
    twitch.set_up();
    Ok(())
}

/// What the screens show from Twitch.
#[tauri::command]
pub fn watch_twitch(twitch: State<'_, Twitch>, wanted: Wanted) { twitch.link.watch(wanted); }

/// Names of categories with this text.
#[tauri::command(async)]
pub fn twitch_categories(twitch: State<'_, Twitch>, text: String) -> Result<Vec<String>, String> {
    let (sender, names) = mpsc::channel();
    twitch.link.categories(text, move |found| { let _ = sender.send(found); });
    names.recv().map_err(|error| error.to_string())?
}
