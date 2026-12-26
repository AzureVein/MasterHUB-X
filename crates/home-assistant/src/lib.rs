//! Controls devices of Home Assistant through its WebSocket API and follows the ones that the user has chosen.
//! `state` knows what the messages mean and `link` keeps the connection. Nothing here depends on the UI.

mod link;
mod state;

pub use link::{Address, HomeLink};
pub use state::{Device, Entity, Phase, Snapshot};
