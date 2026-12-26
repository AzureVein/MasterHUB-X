//! Connects Home Assistant with the actions and the window.

use action_engine::HomeTask;
use action_executor_windows as executor;
use home_assistant::{Address, Entity, HomeLink, Snapshot};
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager, State};

pub struct Home {
    link: HomeLink,
    state: Mutex<Snapshot>,
    entities: Mutex<Vec<Entity>>,
    /// The address while the connection is turned on.
    address: Mutex<Option<String>>,
    /// Name of the token in Windows. A test build has its own one.
    secret: String,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> { mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

impl Home {
    pub fn start(app: AppHandle) -> Self {
        let secret = format!("{}/home-assistant", app.config().identifier);
        let listing = app.clone();
        let link = HomeLink::start(move |state| {
            // The thread may be faster than `manage`.
            if let Some(home) = app.try_state::<Self>() { *lock(&home.state) = state.clone(); }
            let _ = app.emit("home-state", state);
        }, move |all| {
            if let Some(home) = listing.try_state::<Self>() { *lock(&home.entities) = all.to_vec(); }
            let _ = listing.emit("home-entities", all);
        });
        Self { link, state: Mutex::default(), entities: Mutex::default(), address: Mutex::default(), secret }
    }

    pub fn perform(&self, task: HomeTask, done: impl FnOnce(Result<(), String>) + Send + 'static) { self.link.perform(task, done); }

    pub fn level(&self, entity: &str) -> Option<u8> { lock(&self.state).devices.get(entity).and_then(|device| device.level) }

    fn connect(&self) -> Result<(), String> {
        let address = lock(&self.address).clone();
        let Some(url) = address else { self.link.connect(None); return Ok(()); };
        // Without the token the connection still tells what is missing.
        let token = executor::read_secret(&self.secret);
        self.link.connect(Some(Address { url, token: token.clone().ok().flatten() }));
        token.map(|_| ())
    }
}

#[tauri::command]
pub fn get_home_state(home: State<'_, Home>) -> Snapshot { lock(&home.state).clone() }

/// The known list at once. A fresh one comes as the `home-entities` event.
#[tauri::command]
pub fn get_home_entities(home: State<'_, Home>) -> Vec<Entity> { home.link.list(); lock(&home.entities).clone() }

#[tauri::command(async)]
pub fn set_home_connection(home: State<'_, Home>, enabled: bool, address: String) -> Result<(), String> {
    *lock(&home.address) = enabled.then_some(address);
    home.connect()
}

/// Only these devices report their state.
#[tauri::command]
pub fn follow_home(home: State<'_, Home>, entities: Vec<String>) { home.link.follow(entities); }

#[tauri::command(async)]
pub fn has_home_token(home: State<'_, Home>) -> Result<bool, String> { executor::read_secret(&home.secret).map(|secret| secret.is_some()) }

/// The token goes only from the window to Windows. Nothing gives it back to the window.
#[tauri::command(async)]
pub fn set_home_token(home: State<'_, Home>, token: Option<String>) -> Result<(), String> {
    executor::store_secret(&home.secret, token.as_deref().map(str::trim))?;
    home.connect()
}
