//! Connects OBS Studio with the actions and the window. Without a connection everything else works as usual.

use crate::rules::RuleWatcher;
use action_engine::ObsTask;
use action_executor_windows as executor;
use obs_client::{Address, ObsLink, Snapshot};
use std::sync::{Mutex, MutexGuard};
use system_readings_windows::local_stamp;
use tauri::{AppHandle, Emitter, Manager, State};

pub struct Obs {
    link: ObsLink,
    state: Mutex<Snapshot>,
    /// Host and port while the connection is turned on.
    address: Mutex<Option<(String, u16)>>,
    /// Name of the password in Windows. A test build has its own one.
    secret: String,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> { mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

impl Obs {
    pub fn start(app: AppHandle) -> Self {
        let secret = format!("{}/obs-websocket", app.config().identifier);
        let link = ObsLink::start(move |state| {
            // The thread may be faster than `manage`.
            if let Some(obs) = app.try_state::<Self>() { *lock(&obs.state) = state.clone(); }
            if let Some(rules) = app.try_state::<RuleWatcher>() { rules.obs_changed(&state); }
            let _ = app.emit("obs-state", state);
        });
        Self { link, state: Mutex::default(), address: Mutex::default(), secret }
    }

    pub fn snapshot(&self) -> Snapshot { lock(&self.state).clone() }

    pub fn perform(&self, task: ObsTask, done: impl FnOnce(Result<(), String>) + Send + 'static) {
        self.link.perform(match task {
            ObsTask::Shot { source, .. } => ObsTask::Shot { source, name: format!("OBS {}.png", local_stamp().replace(':', "-")) },
            task => task,
        }, done);
    }

    /// Volume of a source in percent. Muted sound counts as 0.
    pub fn level(&self, input: &str) -> Option<u8> { lock(&self.state).input(input).map(|input| if input.muted { 0 } else { input.level }) }

    fn connect(&self) -> Result<(), String> {
        let address = lock(&self.address).clone();
        let Some((host, port)) = address else { self.link.connect(None); return Ok(()); };
        // Without the password the connection still tells what is wrong.
        let password = executor::read_secret(&self.secret);
        self.link.connect(Some(Address { host, port, password: password.clone().unwrap_or_default() }));
        password.map(|_| ())
    }
}

#[tauri::command]
pub fn get_obs_state(obs: State<'_, Obs>) -> Snapshot { obs.snapshot() }

#[tauri::command(async)]
pub fn set_obs_connection(obs: State<'_, Obs>, enabled: bool, host: String, port: u16) -> Result<(), String> {
    *lock(&obs.address) = enabled.then_some((host, port));
    obs.connect()
}

#[tauri::command(async)]
pub fn has_obs_password(obs: State<'_, Obs>) -> Result<bool, String> { executor::read_secret(&obs.secret).map(|secret| secret.is_some()) }

/// The password goes only from the window to Windows. Nothing gives it back to the window.
#[tauri::command(async)]
pub fn set_obs_password(obs: State<'_, Obs>, password: Option<String>) -> Result<(), String> {
    executor::store_secret(&obs.secret, password.as_deref())?;
    obs.connect()
}
