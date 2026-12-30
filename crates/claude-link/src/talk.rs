//! The conversation in the window. Claude Code runs without a window of its own, with the account of the user and with the tools of `mcp` only.

use crate::mcp::SERVER_NAME;
use serde::Serialize;
use serde_json::{json, Value};

const RULES: &str = include_str!("rules.txt");

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Event {
    /// A piece of the answer that is being written.
    Delta { text: String },
    /// A whole part of the answer. It replaces the pieces.
    Text { text: String },
    /// A tool is used now.
    Tool { name: String },
    /// `signIn` means that Claude Code has no account.
    #[serde(rename_all = "camelCase")]
    Failed { text: String, sign_in: bool },
    /// The answer has ended.
    End,
}

/// What the assistant is and how it works.
pub(crate) fn rules(language: &str) -> String { RULES.replace("{LANGUAGE}", language) }

/// Arguments of Claude Code. The user's own settings, instructions, hooks and tools are left out, and so are the tools that work with files and commands.
pub fn arguments(tools_file: &str, language: &str, session: Option<&str>) -> Vec<String> {
    let rules = rules(language);
    let allowed = format!("mcp__{SERVER_NAME}");
    let mut all: Vec<String> = [
        "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
        "--tools", "", "--mcp-config", tools_file, "--strict-mcp-config", "--allowedTools", &allowed,
        "--system-prompt", &rules, "--setting-sources", "local", "--disable-slash-commands",
    ].map(String::from).into();
    if let Some(id) = session { all.extend(["--resume".into(), id.into()]); }
    all
}

/// The file for `--mcp-config`.
pub fn tools_file(program: &str, arguments: &[&str]) -> String { json!({ "mcpServers": { SERVER_NAME: { "command": program, "args": arguments } } }).to_string() }

/// A message of the user as a line for Claude Code.
pub fn message_line(text: &str) -> String { json!({ "type": "user", "message": { "role": "user", "content": text } }).to_string() }

pub fn failure(text: &str) -> Event {
    let lower = text.to_lowercase();
    let sign_in = ["/login", "log in", "logged in", "authenticat", "oauth", "invalid api key"].iter().any(|word| lower.contains(word));
    Event::Failed { text: text.trim().chars().take(400).collect(), sign_in }
}

/// Reads a line of the answer. The first result is the id of the conversation.
pub fn read_line(line: &str) -> (Option<String>, Vec<Event>) {
    let Ok(value) = serde_json::from_str::<Value>(line) else { return (None, Vec::new()) };
    let events = match value["type"].as_str() {
        Some("stream_event") if value["event"]["delta"]["type"] == "text_delta" => value["event"]["delta"]["text"].as_str().filter(|text| !text.is_empty()).map(|text| Event::Delta { text: text.into() }).into_iter().collect(),
        // An error also comes as an answer. Its text is repeated by the result.
        Some("assistant") if value["error"].is_string() => Vec::new(),
        Some("assistant") => value["message"]["content"].as_array().into_iter().flatten().filter_map(|part| match part["type"].as_str()? {
            "text" => part["text"].as_str().map(str::trim).filter(|text| !text.is_empty()).map(|text| Event::Text { text: text.into() }),
            "tool_use" => part["name"].as_str().map(|name| Event::Tool { name: name.rsplit("__").next().unwrap_or(name).into() }),
            _ => None,
        }).collect(),
        Some("result") if value["is_error"] == true || value["subtype"].as_str().is_some_and(|kind| kind.starts_with("error")) =>
            vec![failure(value["result"].as_str().or_else(|| value["errors"][0].as_str()).unwrap_or_default()), Event::End],
        Some("result") => vec![Event::End],
        _ => Vec::new(),
    };
    (value["session_id"].as_str().map(String::from), events)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_code_gets_only_our_tools() {
        let all = arguments("C:/x/tools.json", "Polish", None);
        let after = |name: &str| all[all.iter().position(|item| item == name).unwrap() + 1].clone();
        assert_eq!((after("--tools"), after("--allowedTools"), after("--mcp-config")), (String::new(), "mcp__masterhub-x".into(), "C:/x/tools.json".into()));
        assert!(after("--system-prompt").contains("in Polish.") && all.contains(&"--strict-mcp-config".into()) && !all.contains(&"--resume".into()));
        assert_eq!(arguments("t", "English", Some("abc"))[all.len()..], ["--resume".to_string(), "abc".into()]);
        let file: Value = serde_json::from_str(&tools_file(r"C:\a b\x.exe", &["--claude-tools", "pipe"])).unwrap();
        assert_eq!(file["mcpServers"]["masterhub-x"], json!({ "command": r"C:\a b\x.exe", "args": ["--claude-tools", "pipe"] }));
        assert!(!message_line("a\nb").contains('\n'));
    }

    #[test]
    fn lines_become_events() {
        let read = |value: Value| read_line(&value.to_string()).1;
        assert_eq!(read_line(r#"{"type":"system","subtype":"init","session_id":"s1"}"#), (Some("s1".into()), vec![]));
        assert_eq!(read(json!({ "type": "stream_event", "event": { "type": "content_block_delta", "delta": { "type": "text_delta", "text": "Hi" } } })), [Event::Delta { text: "Hi".into() }]);
        assert_eq!(read(json!({ "type": "assistant", "message": { "content": [{ "type": "thinking", "thinking": "x" }, { "type": "text", "text": "Done. " }, { "type": "tool_use", "name": "mcp__masterhub-x__get_modules" }] } })), [Event::Text { text: "Done.".into() }, Event::Tool { name: "get_modules".into() }]);
        assert_eq!(read(json!({ "type": "result", "subtype": "success", "is_error": false, "result": "Done." })), [Event::End]);
        assert_eq!(read(json!({ "type": "result", "subtype": "success", "is_error": true, "result": "Not logged in · Please run /login" })), [Event::Failed { text: "Not logged in · Please run /login".into(), sign_in: true }, Event::End]);
        assert_eq!(read(json!({ "type": "result", "subtype": "error_during_execution", "errors": ["Limit reached"] })), [Event::Failed { text: "Limit reached".into(), sign_in: false }, Event::End]);
        assert_eq!(read_line("not json"), (None, vec![]));
        assert_eq!(serde_json::to_value(failure("OAuth token expired")).unwrap(), json!({ "type": "failed", "text": "OAuth token expired", "signIn": true }));
    }
}
