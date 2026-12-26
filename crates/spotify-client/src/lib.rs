//! Likes tracks, changes and plays playlists through the Spotify Web API, with an app that the user has registered at Spotify.
//! `sign_in` gets a token through the browser and `link` sends the commands. Requests, secrets and the browser come from
//! outside through [`Outside`], so nothing here depends on Windows or on the UI.

mod link;
mod sign_in;

pub use link::{Device, Phase, Playlist, Snapshot, SpotifyLink, Upcoming, Wanted};
pub use sign_in::{sign_in, REDIRECT};

/// Answer of a server, also of one that refuses.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Reply {
    pub status: u16,
    pub body: String,
    /// How long the server wants to be left alone, in seconds.
    pub retry_after: Option<u64>,
}

/// What the client needs from the system.
pub trait Outside: Send + Sync {
    /// Headers as `Name: value`. An error means that no answer has come.
    fn send(&self, method: &str, headers: &[String], address: &str, body: &str) -> Result<Reply, String>;
    /// The token that signs in again without the browser.
    fn token(&self) -> Result<Option<String>, String>;
    fn store_token(&self, token: Option<&str>) -> Result<(), String>;
    /// Letters and digits that nobody can guess, at least 43 of them.
    fn random(&self) -> Result<String, String>;
    /// Opens a web page or a Spotify address.
    fn open(&self, address: &str) -> Result<(), String>;
}

const TOKENS: &str = "https://accounts.spotify.com/api/token";
const FORM: &str = "Content-Type: application/x-www-form-urlencoded";

fn encoded(text: &str) -> String {
    text.bytes().map(|byte| if byte.is_ascii_alphanumeric() || b"-_.~".contains(&byte) { char::from(byte).to_string() } else { format!("%{byte:02X}") }).collect()
}

fn form(fields: &[(&str, &str)]) -> String { fields.iter().map(|(name, value)| format!("{name}={}", encoded(value))).collect::<Vec<_>>().join("&") }
