//! Controls OBS Studio through its built-in WebSocket server (protocol 5) and follows its state.
//! `state` knows what the messages mean and `link` keeps the connection. Nothing here depends on Windows or on the UI.

mod link;
mod state;

pub use link::{Address, ObsLink};
pub use state::{Filter, Filtered, Input, Network, Output, Phase, Scene, Snapshot, Source, Special, SpecialKind, Stats};
