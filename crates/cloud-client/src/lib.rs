//! Keeps text files on the cloud account of the user, in a place that belongs only to this application: the application folder of OneDrive
//! and Dropbox, and the folder `MasterHUB X` on Google Drive. The rest of the account cannot be seen with these permissions.
//! `sign_in` gets a token through the browser and `files` works with the files. Requests, secrets and the browser come from outside
//! through [`Outside`], so nothing here depends on Windows or on the UI.

mod files;
mod sign_in;

pub use files::{Cloud, Files};
pub use sign_in::sign_in;

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Service { OneDrive, GoogleDrive, Dropbox }

impl Service {
    pub const ALL: [Self; 3] = [Self::OneDrive, Self::GoogleDrive, Self::Dropbox];

    pub fn name(self) -> &'static str { match self { Self::OneDrive => "OneDrive", Self::GoogleDrive => "Google", Self::Dropbox => "Dropbox" } }

    fn tokens(self) -> &'static str {
        match self {
            Self::OneDrive => "https://login.microsoftonline.com/consumers/oauth2/v2.0/token",
            Self::GoogleDrive => "https://oauth2.googleapis.com/token",
            Self::Dropbox => "https://api.dropboxapi.com/oauth2/token",
        }
    }
}

/// The registration of this application at the service. Google gives desktop applications a `secret` as well, which by its own documentation is not one.
#[derive(Clone, Copy, Debug)]
pub struct App { pub id: &'static str, pub secret: Option<&'static str> }

/// Answer of a server, also of one that refuses.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Reply {
    pub status: u16,
    pub body: String,
    /// Where the server wants the next request.
    pub location: Option<String>,
    /// The answer was longer than the limit, or came too slowly.
    pub cut: bool,
}

/// What the client needs from the system.
pub trait Outside: Send + Sync {
    /// Headers as `Name: value`. An error means that no answer has come.
    fn send(&self, method: &str, headers: &[String], address: &str, body: &str) -> Result<Reply, String>;
    /// The token that signs in again without the browser.
    fn token(&self, service: Service) -> Result<Option<String>, String>;
    fn store_token(&self, service: Service, token: Option<&str>) -> Result<(), String>;
    /// Letters and digits that nobody can guess, at least 43 of them.
    fn random(&self) -> Result<String, String>;
    /// Opens a web page.
    fn open(&self, address: &str) -> Result<(), String>;
}

const FORM: &str = "Content-Type: application/x-www-form-urlencoded";

fn encoded(text: &str) -> String {
    text.bytes().map(|byte| if byte.is_ascii_alphanumeric() || b"-_.~".contains(&byte) { char::from(byte).to_string() } else { format!("%{byte:02X}") }).collect()
}

fn form(fields: &[(&str, &str)]) -> String { fields.iter().map(|(name, value)| format!("{name}={}", encoded(value))).collect::<Vec<_>>().join("&") }

/// Asks for tokens. The status and the answer.
fn ask_tokens(outside: &dyn Outside, service: Service, app: App, fields: &[(&str, &str)]) -> Result<(u16, Value), String> {
    let mut all = vec![("client_id", app.id)];
    all.extend(app.secret.map(|secret| ("client_secret", secret)));
    all.extend(fields);
    let reply = outside.send("POST", &[FORM.into()], service.tokens(), &form(&all))?;
    Ok((reply.status, serde_json::from_str(&reply.body).unwrap_or_default()))
}
