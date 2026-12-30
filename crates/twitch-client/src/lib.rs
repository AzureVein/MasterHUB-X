//! Follows the channel of the user on Twitch and controls it through the Helix API, with an app that the user has registered at Twitch.
//! `sign_in` gets a token with a code that the user types on the page of Twitch, and `link` sends the commands. Requests, secrets and the
//! browser come from outside through [`Outside`], so nothing here depends on Windows or on the UI.
//!
//! The requests follow `twitch.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

mod link;
mod sign_in;

pub use link::{Live, Modes, Phase, Snapshot, TwitchLink, Wanted};
pub use sign_in::{sign_in, Code};

/// Answer of a server, also of one that refuses.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Reply { pub status: u16, pub body: String }

/// What the client needs from the system.
pub trait Outside: Send + Sync {
    /// Headers as `Name: value`. An error means that no answer has come.
    fn send(&self, method: &str, headers: &[String], address: &str, body: &str) -> Result<Reply, String>;
    /// The token that signs in again without the user. It works once, and a new one comes with each answer.
    fn token(&self) -> Result<Option<String>, String>;
    fn store_token(&self, token: Option<&str>) -> Result<(), String>;
    /// Opens a web page.
    fn open(&self, address: &str) -> Result<(), String>;
    /// Puts a text into the clipboard.
    fn copy(&self, text: &str) -> Result<(), String>;
}

const TOKENS: &str = "https://id.twitch.tv/oauth2/token";
const FORM: &str = "Content-Type: application/x-www-form-urlencoded";

fn encoded(text: &str) -> String {
    text.bytes().map(|byte| if byte.is_ascii_alphanumeric() || b"-_.~".contains(&byte) { char::from(byte).to_string() } else { format!("%{byte:02X}") }).collect()
}

fn form(fields: &[(&str, &str)]) -> String { fields.iter().map(|(name, value)| format!("{name}={}", encoded(value))).collect::<Vec<_>>().join("&") }

/// The status and the answer to a request for a new access token.
fn renew(outside: &dyn Outside, client_id: &str, token: &str) -> Result<(u16, serde_json::Value), String> {
    let reply = outside.send("POST", &[FORM.into()], TOKENS, &form(&[("grant_type", "refresh_token"), ("refresh_token", token), ("client_id", client_id)]))?;
    Ok((reply.status, serde_json::from_str(&reply.body).unwrap_or_default()))
}
