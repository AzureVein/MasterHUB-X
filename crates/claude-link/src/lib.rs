#![forbid(unsafe_code)]
//! Everything about Claude that does not need Windows: the states of the sessions of Claude Code (`Sessions`), the entries in its
//! settings that report them (`hooks`), the MCP server with which Claude builds profiles (`mcp`) and the conversation in the
//! window (`talk`). The states, the entries and the way of answering follow HubDeck (see THIRD_PARTY_NOTICES.md).

pub mod hooks;
pub mod mcp;
mod sessions;
pub mod talk;

pub use sessions::{Question, QuestionKind, Report, Session, Sessions, State};

/// First argument of the program when Claude Code reports an event. The name of the pipe follows.
pub const EVENT_ARG: &str = "--claude-event";
/// First argument of the program when it is started as an MCP server. The name of the pipe follows.
pub const MCP_ARG: &str = "--claude-tools";
/// Third argument: the application may answer the question.
pub const ANSWER_ARG: &str = "--answer";
