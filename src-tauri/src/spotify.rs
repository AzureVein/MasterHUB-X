//! Connects Spotify with the actions and the window.

use action_engine::{SpotifyTask, Task};
use action_executor_windows as executor;
use spotify_client::{sign_in, Device, Outside, Playlist, Reply, Snapshot, SpotifyLink, Wanted, REDIRECT};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager, State};

/// Lists of playlists are the longest answers.
const ANSWER_LIMIT: usize = 4 * 1024 * 1024;

/// Requests, secrets and the browser of Windows.
struct Windows { secret: String }

impl Outside for Windows {
    fn send(&self, method: &str, headers: &[String], address: &str, body: &str) -> Result<Reply, String> {
        let answer = executor::exchange(method, headers, address, body, ANSWER_LIMIT)?;
        Ok(Reply { status: answer.status, retry_after: answer.retry_after, body: String::from_utf8_lossy(&answer.content).into_owned() })
    }
    fn token(&self) -> Result<Option<String>, String> { executor::read_secret(&self.secret) }
    fn store_token(&self, token: Option<&str>) -> Result<(), String> { executor::store_secret(&self.secret, token) }
    fn random(&self) -> Result<String, String> { executor::random_token() }
    fn open(&self, address: &str) -> Result<(), String> { executor::perform(&Task::Open { target: address.into(), arguments: String::new() }) }
}

pub struct Spotify {
    link: SpotifyLink,
    outside: Arc<Windows>,
    state: Mutex<Snapshot>,
    client_id: Mutex<String>,
    /// Ends the sign-in that waits for the browser.
    stop: Mutex<Arc<AtomicBool>>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> { mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

impl Spotify {
    pub fn start(app: AppHandle) -> Self {
        // A test build has its own secret.
        let outside = Arc::new(Windows { secret: format!("{}/spotify", app.config().identifier) });
        let link = SpotifyLink::start(outside.clone(), move |state| {
            // The thread may be faster than `manage`.
            if let Some(spotify) = app.try_state::<Self>() { *lock(&spotify.state) = state.clone(); }
            let _ = app.emit("spotify-state", state);
        });
        Self { link, outside, state: Mutex::default(), client_id: Mutex::default(), stop: Mutex::default() }
    }

    pub fn perform(&self, task: SpotifyTask, done: impl FnOnce(Result<(), String>) + Send + 'static) { self.link.perform(task, done); }

    /// Percent, of the device that plays.
    pub fn level(&self) -> Option<u8> { lock(&self.state).device.as_ref()?.volume }

    fn set_up(&self) { self.link.setup(lock(&self.client_id).clone()); }
}

#[tauri::command]
pub fn get_spotify_state(spotify: State<'_, Spotify>) -> Snapshot { lock(&spotify.state).clone() }

/// The address that the user has to give to the app at Spotify.
#[tauri::command]
pub fn spotify_redirect() -> &'static str { REDIRECT }

#[tauri::command]
pub fn set_spotify_client(spotify: State<'_, Spotify>, client_id: String) {
    *lock(&spotify.client_id) = client_id;
    spotify.set_up();
}

/// Answers after the user has finished in the browser. A second call replaces the first one.
#[tauri::command(async)]
pub fn sign_in_spotify(spotify: State<'_, Spotify>) -> Result<(), String> {
    let stop = Arc::new(AtomicBool::new(false));
    std::mem::replace(&mut *lock(&spotify.stop), stop.clone()).store(true, Ordering::Relaxed);
    let client_id = lock(&spotify.client_id).clone();
    sign_in(&*spotify.outside, &client_id, &stop)?;
    spotify.set_up();
    Ok(())
}

#[tauri::command]
pub fn stop_spotify_sign_in(spotify: State<'_, Spotify>) { lock(&spotify.stop).store(true, Ordering::Relaxed); }

#[tauri::command(async)]
pub fn sign_out_spotify(spotify: State<'_, Spotify>) -> Result<(), String> {
    spotify.outside.store_token(None)?;
    spotify.set_up();
    Ok(())
}

/// What the screens show from Spotify.
#[tauri::command]
pub fn watch_spotify(spotify: State<'_, Spotify>, wanted: Wanted) { spotify.link.watch(wanted); }

#[tauri::command]
pub fn spotify_track_changed(spotify: State<'_, Spotify>) { spotify.link.track_changed(); }

/// Computers, phones and speakers where Spotify is open.
#[tauri::command(async)]
pub fn spotify_devices(spotify: State<'_, Spotify>) -> Result<Vec<Device>, String> {
    let (sender, devices) = mpsc::channel();
    spotify.link.devices(move |all| { let _ = sender.send(all); });
    devices.recv().map_err(|error| error.to_string())?
}

#[tauri::command(async)]
pub fn spotify_playlists(spotify: State<'_, Spotify>) -> Result<Vec<Playlist>, String> {
    let (sender, lists) = mpsc::channel();
    spotify.link.playlists(move |all| { let _ = sender.send(all); });
    lists.recv().map_err(|error| error.to_string())?
}
