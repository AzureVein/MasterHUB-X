//! Controls Streamlabs Desktop through its remote control (JSON-RPC over a WebSocket) and follows its state. `state` knows what the messages
//! mean and `link` keeps the connection. Nothing here depends on Windows or on the UI.
//!
//! The messages follow `streamlabs.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md) and the
//! documentation of the interface (<https://github.com/streamlabs/streamlabs-desktop-api-docs>).

mod link;
mod state;

pub use link::{Address, StreamlabsLink};
pub use state::{Input, Output, Phase, Scene, Snapshot, Source};
