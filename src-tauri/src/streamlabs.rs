//! Connects Streamlabs Desktop with the actions and the window.

use action_engine::StreamlabsTask;
use action_executor_windows as executor;
use std::sync::{Mutex, MutexGuard};
use streamlabs_client::{Address, Snapshot, StreamlabsLink};
use tauri::{AppHandle, Emitter, Manager, State};

/// The remote control of the program always listens there.
const HOST: &str = "127.0.0.1";
const PORT: u16 = 59650;

pub struct Streamlabs {
    link: StreamlabsLink,
    state: Mutex<Snapshot>,
    enabled: Mutex<bool>,
    /// Name of the token in Windows. A test build has its own one.
    secret: String,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> { mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

impl Streamlabs {
    pub fn start(app: AppHandle) -> Self {
        let secret = format!("{}/streamlabs", app.config().identifier);
        let link = StreamlabsLink::start(move |state| {
            // The thread may be faster than `manage`.
            if let Some(streamlabs) = app.try_state::<Self>() { *lock(&streamlabs.state) = state.clone(); }
            let _ = app.emit("streamlabs-state", state);
        });
        Self { link, state: Mutex::default(), enabled: Mutex::default(), secret }
    }

    pub fn perform(&self, task: StreamlabsTask, done: impl FnOnce(Result<(), String>) + Send + 'static) { self.link.perform(task, done); }

    /// Volume of a source in percent. Muted sound counts as 0.
    pub fn level(&self, source: &str) -> Option<u8> { lock(&self.state).input(source).map(|input| if input.muted { 0 } else { input.level }) }

    fn connect(&self) -> Result<(), String> {
        if !*lock(&self.enabled) { self.link.connect(None); return Ok(()); }
        // Without the token the connection still tells what is wrong.
        let token = executor::read_secret(&self.secret);
        self.link.connect(Some(Address { host: HOST.into(), port: PORT, token: token.clone().unwrap_or_default() }));
        token.map(|_| ())
    }
}

#[tauri::command]
pub fn get_streamlabs_state(streamlabs: State<'_, Streamlabs>) -> Snapshot { lock(&streamlabs.state).clone() }

#[tauri::command(async)]
pub fn set_streamlabs_connection(streamlabs: State<'_, Streamlabs>, enabled: bool) -> Result<(), String> {
    *lock(&streamlabs.enabled) = enabled;
    streamlabs.connect()
}

#[tauri::command(async)]
pub fn has_streamlabs_token(streamlabs: State<'_, Streamlabs>) -> Result<bool, String> { executor::read_secret(&streamlabs.secret).map(|secret| secret.is_some()) }

/// The token goes only from the window to Windows. Nothing gives it back to the window.
#[tauri::command(async)]
pub fn set_streamlabs_token(streamlabs: State<'_, Streamlabs>, token: Option<String>) -> Result<(), String> {
    executor::store_secret(&streamlabs.secret, token.as_deref())?;
    streamlabs.connect()
}
