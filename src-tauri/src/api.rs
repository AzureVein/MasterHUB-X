//! Connects the local API with the actions and the profiles. It is off until the user turns it on.

use crate::actions::ActionRunner;
use crate::background::TrayProfiles;
use action_executor_windows as executor;
use local_api::{Host, Named, Server, StartError};
use std::io::ErrorKind;
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager, State};

pub struct LocalApi {
    app: AppHandle,
    macros: Mutex<Vec<Named>>,
    running: Mutex<Vec<String>>,
    /// The port while the API is turned on, and the server when it works. One lock, so changes come one after another.
    server: Mutex<(Option<u16>, Option<Server>)>,
    /// Name of the token in Windows. A test build has its own one.
    secret: String,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> { mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

struct Application(AppHandle);

impl Host for Application {
    fn version(&self) -> String { self.0.package_info().version.to_string() }
    fn macros(&self) -> Vec<Named> { lock(&self.0.state::<LocalApi>().macros).clone() }
    fn running_macros(&self) -> Vec<String> { lock(&self.0.state::<LocalApi>().running).clone() }
    fn profiles(&self) -> Vec<Named> { self.0.state::<TrayProfiles>().list().0 }
    fn active_profile(&self) -> String { self.0.state::<TrayProfiles>().list().1 }
    fn start_macro(&self, id: &str) -> Result<bool, StartError> { self.0.state::<ActionRunner>().start_macro(id.into()) }
    fn stop_macro(&self, id: &str) { self.0.state::<ActionRunner>().stop_macro(id.into()); }
    fn activate_profile(&self, id: &str) -> Result<(), StartError> { self.0.emit("action-switch-profile", id).map_err(|_| StartError::Unavailable) }
}

impl LocalApi {
    pub fn new(app: AppHandle) -> Self {
        let secret = format!("{}/local-api", app.config().identifier);
        Self { app, macros: Mutex::default(), running: Mutex::default(), server: Mutex::default(), secret }
    }

    pub fn set_running(&self, macros: &[String]) { *lock(&self.running) = macros.to_vec(); }

    fn new_token(&self) -> Result<String, String> {
        let token = executor::random_token()?;
        executor::store_secret(&self.secret, Some(&token))?;
        Ok(token)
    }

    /// The first time it makes the token.
    fn token(&self) -> Result<String, String> {
        match executor::read_secret(&self.secret)? { Some(token) => Ok(token), None => self.new_token() }
    }

    fn restart(&self, (port, server): &mut (Option<u16>, Option<Server>)) -> Result<(), String> {
        // First the old one, because it may hold the same port.
        *server = None;
        let Some(port) = *port else { return Ok(()) };
        let token = self.token()?;
        *server = Some(Server::start(port, token, Arc::new(Application(self.app.clone()))).map_err(|error| match error.kind() {
            ErrorKind::AddrInUse | ErrorKind::PermissionDenied => format!("Port {port} jest zajęty. Wybierz inny."),
            _ => format!("Nie udało się włączyć lokalnego API: {error}"),
        })?);
        Ok(())
    }
}

#[tauri::command(async)]
pub fn set_api(api: State<'_, LocalApi>, enabled: bool, port: u16) -> Result<(), String> {
    let mut server = lock(&api.server);
    server.0 = enabled.then_some(port);
    api.restart(&mut server)
}

/// What can be started. Only names and ids: the steps stay in the application.
#[tauri::command]
pub fn set_api_macros(api: State<'_, LocalApi>, macros: Vec<Named>) { *lock(&api.macros) = macros; }

/// Only for copying, when the user asks for it.
#[tauri::command(async)]
pub fn get_api_token(api: State<'_, LocalApi>) -> Result<String, String> {
    let _changes = lock(&api.server);
    api.token()
}

/// The previous token stops working at once.
#[tauri::command(async)]
pub fn renew_api_token(api: State<'_, LocalApi>) -> Result<(), String> {
    let mut server = lock(&api.server);
    api.new_token()?;
    api.restart(&mut server)
}
