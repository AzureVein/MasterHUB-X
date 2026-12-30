#![forbid(unsafe_code)]
//! Everything about Claude that does not need Windows: the states of the sessions of Claude Code (`Sessions`), the entries in its
//! settings that report them (`hooks`), the MCP server with which Claude builds profiles (`mcp`), the limits of the subscription (`Limits`) and the conversation in the
//! window (`talk`). The programs of other providers are in `others`. The states, the entries and the way of answering follow HubDeck (see THIRD_PARTY_NOTICES.md).

pub mod hooks;
pub mod mcp;
pub mod others;
mod sessions;
mod limits;
pub mod talk;

pub use limits::{Limit, Limits};
pub use others::Provider;
pub use sessions::{Question, QuestionKind, Report, Running, Session, Sessions, State};

/// First argument of the program when Claude Code reports an event. The name of the pipe follows.
pub const EVENT_ARG: &str = "--claude-event";
/// First argument of the program when it is started as an MCP server. The name of the pipe follows.
pub const MCP_ARG: &str = "--claude-tools";
/// First argument of the program when Claude Code asks for its status line. The name of the pipe follows.
pub const STATUS_ARG: &str = "--claude-status";
/// First argument of the program when it interrupts a session in a terminal. The id of the process follows.
pub const STOP_ARG: &str = "--claude-stop";
/// First argument of the program when it writes a text into the console of a session. The id of the process follows.
pub const TYPE_ARG: &str = "--claude-type";
/// Third argument: the application may answer the question.
pub const ANSWER_ARG: &str = "--answer";
