#![forbid(unsafe_code)]
//! The local API. Programs on this computer can start macros and profiles that the user has already configured, and nothing else.
//! It listens only on 127.0.0.1, wants a token and refuses every request sent by a web page. The commands are described in `docs/api.md`.

mod http;
mod routes;
mod server;

pub use routes::{Host, Named, StartError};
pub use server::Server;
