//! The programs of other providers: Codex of OpenAI and Antigravity of Google, as commands and as applications. Their hooks, their conversation and their limits, as their documentation describes them.
//! Codex takes the hooks of Claude Code with small differences. Antigravity has its own names of the events and does not tell when it asks for a permission.

use crate::hooks::{report_of, Connection};
use crate::limits::{Limit, Limits};
use crate::mcp::SERVER_NAME;
use crate::sessions::Report;
use crate::talk::{failure, rules, Event};
use crate::{ANSWER_ARG, EVENT_ARG};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Provider { #[default] Claude, Codex, Gemini }

impl Provider {
    pub const OTHERS: [Self; 2] = [Self::Codex, Self::Gemini];
    /// As in the arguments of the hooks and in the window.
    pub fn id(self) -> &'static str { match self { Self::Claude => "claude", Self::Codex => "codex", Self::Gemini => "gemini" } }
    pub fn read(id: &str) -> Option<Self> { [Self::Claude, Self::Codex, Self::Gemini].into_iter().find(|one| one.id() == id) }
    /// The file of its program, without the ending.
    pub fn program(self) -> &'static str { match self { Self::Claude => "claude", Self::Codex => "codex", Self::Gemini => "agy" } }
    /// How the files of the processes begin that run a session. The application of Antigravity has another one than its command.
    pub fn processes(self) -> &'static [&'static str] { match self { Self::Claude => &["claude"], Self::Codex => &["codex"], Self::Gemini => &["agy", "language_server"] } }
    /// What messages call the program.
    pub fn name(self) -> &'static str { match self { Self::Claude => "Claude Code", Self::Codex => "Codex", Self::Gemini => "Antigravity" } }
}

/// Codex goes on without waiting for these. The last two have at most three seconds, and the end of a session cannot be told in the background.
const CODEX_EVENTS: [&str; 6] = ["SessionStart", "UserPromptSubmit", "PostToolUse", "Stop", "Interrupt", "SessionEnd"];
/// Longer than the time in which the modules answer.
const WAITS: u64 = 140;
const GEMINI_EVENTS: [&str; 4] = ["SessionStart", "PreInvocation", "PostToolUse", "Stop"];
/// The name of the entry in the file of Antigravity.
fn entry(pipe: &str) -> String { format!("masterhub-x ({pipe})") }

/// All of them run one line with `cmd.exe`.
fn command(provider: Provider, program: &str, pipe: &str, answers: bool) -> String {
    format!("\"{program}\" {EVENT_ARG} {pipe} {}{}", provider.id(), if answers { format!(" {ANSWER_ARG}") } else { String::new() })
}

fn is_ours(hook: &Value, provider: Provider, pipe: &str) -> bool {
    let end = format!("\" {EVENT_ARG} {pipe} {}", provider.id());
    hook["command"].as_str().is_some_and(|command| command.trim_end_matches(&format!(" {ANSWER_ARG}")).ends_with(&end))
}

fn broken(provider: Provider) -> String { format!("Nie da się odczytać ustawień programu {}, więc nic w nich nie zmieniono.", provider.name()) }

fn hooks_in(file: &Value, provider: Provider, pipe: &str) -> Vec<Value> {
    let events = if provider == Provider::Gemini { &file[entry(pipe)] } else { &file["hooks"] };
    let groups = events.as_object().into_iter().flat_map(Map::values).filter_map(Value::as_array).flatten();
    groups.flat_map(|group| group["hooks"].as_array().cloned().unwrap_or_else(|| vec![group.clone()])).filter(|hook| is_ours(hook, provider, pipe)).collect()
}

pub fn connection(file: &Value, provider: Provider, program: &str, pipe: &str) -> Connection {
    let hooks = hooks_in(file, provider, pipe);
    let starts = |hook: &Value| hook["command"].as_str().is_some_and(|command| command.to_lowercase().starts_with(&format!("\"{}\"", program.to_lowercase())));
    Connection {
        on: !hooks.is_empty() && !(provider == Provider::Gemini && file[entry(pipe)]["enabled"] == false),
        answers: hooks.iter().any(|hook| hook["command"].as_str().is_some_and(|command| command.ends_with(ANSWER_ARG))),
        elsewhere: !hooks.iter().all(starts), ..Connection::default()
    }
}

/// The file with the entries of this program, or without them. Everything else stays as it was.
pub fn with_hooks(file: Value, provider: Provider, program: &str, pipe: &str, on: bool, answers: bool) -> Result<Value, String> {
    let mut file = match file { Value::Null => json!({}), file if file.is_object() => file, _ => return Err(broken(provider)) };
    let root = file.as_object_mut().ok_or_else(|| broken(provider))?;
    let line = |answers| command(provider, program, pipe, answers);
    if provider == Provider::Gemini {
        root.shift_remove(&entry(pipe));
        if on {
            let mut events = Map::from_iter([("enabled".to_string(), true.into())]);
            for event in GEMINI_EVENTS {
                let hook = json!({ "type": "command", "command": line(false), "timeout": 5 });
                events.insert(event.into(), if event == "PostToolUse" { json!([{ "matcher": "*", "hooks": [hook] }]) } else { json!([hook]) });
            }
            root.insert(entry(pipe), Value::Object(events));
        }
        return Ok(file);
    }
    let hooks = root.entry("hooks").or_insert_with(|| json!({})).as_object_mut().ok_or_else(|| broken(provider))?;
    for groups in hooks.values_mut().filter_map(Value::as_array_mut) {
        groups.retain_mut(|group| {
            let Some(list) = group["hooks"].as_array_mut() else { return true };
            let before = list.len();
            list.retain(|hook| !is_ours(hook, provider, pipe));
            before == list.len() || !list.is_empty()
        });
    }
    if on {
        let mut add = |event: &str, hook: Value| -> Result<(), String> {
            hooks.entry(event).or_insert_with(|| json!([])).as_array_mut().ok_or_else(|| broken(provider))?.push(json!({ "hooks": [hook] }));
            Ok(())
        };
        for event in CODEX_EVENTS {
            let mut hook = json!({ "type": "command", "command": line(false), "timeout": if matches!(event, "Interrupt" | "SessionEnd") { 3 } else { 5 } });
            if event != "SessionEnd" { hook["async"] = true.into(); }
            add(event, hook)?;
        }
        let mut asks = json!({ "type": "command", "command": line(answers), "timeout": if answers { WAITS } else { 5 } });
        if !answers { asks["async"] = true.into(); }
        add("PermissionRequest", asks)?;
    }
    hooks.retain(|_, groups| groups.as_array().is_none_or(|groups| !groups.is_empty()));
    if hooks.is_empty() { root.shift_remove("hooks"); }
    Ok(file)
}

/// What a hook of any provider tells, in the words of Claude Code. No prompt, no answer and no content of a file.
pub fn read_report(provider: Provider, input: &Value) -> Report {
    if provider != Provider::Gemini { return Report { provider, ..report_of(input) }; }
    let text = |value: &Value| value.as_str().unwrap_or_default().to_string();
    let event = match input["hookEventName"].as_str() { Some("PreInvocation") => "UserPromptSubmit", Some(event @ ("SessionStart" | "PostToolUse" | "Stop")) => event, _ => "" };
    let folder = if input["workspacePaths"][0].is_string() { &input["workspacePaths"][0] } else { &input["cwd"] };
    Report { provider, session: text(&input["conversationId"]), event: event.into(), folder: text(folder), tool: input["toolCall"]["name"].as_str().map(String::from), ..Report::default() }
}

/// How a program is started for the assistant.
pub struct Start { pub arguments: Vec<String>, /** Goes to its input, and then the input is closed. */ pub input: String }

fn first_message(text: &str, language: &str, session: Option<&str>) -> String {
    if session.is_some() { text.into() } else { format!("{}\n\nThe first message of the user:\n{text}", rules(language)) }
}

/// Every message is one process, which goes on with the same conversation. Commands and changes in files are off, and only the tools of this program are there.
pub fn start(provider: Provider, text: &str, language: &str, session: Option<&str>, program: &str, tools: &[&str]) -> Start {
    if provider == Provider::Gemini {
        let settings = json!({ "permissions": { "allow": [format!("mcp({SERVER_NAME}/*)")], "deny": ["command(*)", "write_file(*)"] } }).to_string();
        let mut arguments: Vec<String> = ["--input-format", "stream-json", "--output-format", "stream-json", "--settings", &settings].map(String::from).into();
        if let Some(id) = session { arguments.extend(["--conversation".into(), id.into()]); }
        return Start { arguments, input: format!("{}\n", json!({ "event": "user", "message": { "content": first_message(text, language, session) } })) };
    }
    // Strings and lists of strings look the same in JSON and in TOML.
    let set = |name: &str, value: Value| ["-c".to_string(), format!("{name}={value}")];
    let server = format!("mcp_servers.{SERVER_NAME}");
    let mut arguments: Vec<String> = ["exec", "--json", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules", "--sandbox", "read-only"].map(String::from).into();
    arguments.extend([set(&format!("{server}.command"), program.into()), set(&format!("{server}.args"), json!(tools)), set(&format!("{server}.default_tools_approval_mode"), "approve".into()),
        set("features.shell_tool", false.into()), set("developer_instructions", rules(language).into())].concat());
    if let Some(id) = session { arguments.extend(["resume".into(), id.into()]); }
    arguments.push("-".into());
    Start { arguments, input: text.into() }
}

/// Antigravity reads the tools from a file in the folder in which it is started.
pub fn tools_folder_file() -> &'static str { ".agents/mcp_config.json" }

fn tool_name(name: &str) -> String { name.rsplit(['/', '.']).next().unwrap_or(name).rsplit("__").next().unwrap_or(name).to_string() }

/// Reads a line of the answer. The first result is the id of the conversation.
pub fn read_line(provider: Provider, line: &str) -> (Option<String>, Vec<Event>) {
    let Ok(value) = serde_json::from_str::<Value>(line) else { return (None, Vec::new()) };
    let text = |text: &Value| text.as_str().map(str::trim).filter(|text| !text.is_empty()).map(String::from);
    if provider == Provider::Gemini {
        let name = value["event"].as_str().unwrap_or_default();
        let body = &value[name];
        let events = match name {
            "step_update" if body["step_type"] == "agent_response" => body["text_delta"].as_str().filter(|text| !text.is_empty()).map(|text| Event::Delta { text: text.into() }).into_iter().collect(),
            "step_update" if body["step_type"] == "tool" && body["state"] == "ACTIVE" => text(&body["tool_info"]["name"]).map(|name| Event::Tool { name: tool_name(&name) }).into_iter().collect(),
            "result" if body["status"] == "SUCCESS" => text(&body["response"]).map(|text| Event::Text { text }).into_iter().chain([Event::End]).collect(),
            "result" => vec![failure(body["error"].as_str().or_else(|| body["error"]["message"].as_str()).unwrap_or_default()), Event::End],
            _ => Vec::new(),
        };
        return (body["conversation_id"].as_str().map(String::from), events);
    }
    let item = &value["item"];
    let events = match (value["type"].as_str().unwrap_or_default(), item["type"].as_str()) {
        ("item.completed", Some("agent_message")) => text(&item["text"]).map(|text| Event::Text { text }).into_iter().collect(),
        ("item.started", Some("mcp_tool_call")) => text(&item["tool"]).map(|name| Event::Tool { name: tool_name(&name) }).into_iter().collect(),
        ("turn.completed", _) => vec![Event::End],
        ("turn.failed", _) => vec![failure(value["error"]["message"].as_str().unwrap_or_default()), Event::End],
        // Codex also tells in this way that it tries again, so the conversation goes on.
        _ => Vec::new(),
    };
    (value["thread_id"].as_str().map(String::from), events)
}

/// The argument that starts the server which Codex has for editors.
pub const SERVER: &str = "app-server";

/// Asks for the limits and for nothing else. It opens no session.
pub fn limit_question(version: &str) -> String {
    let first = json!({ "id": 1, "method": "initialize", "params": { "clientInfo": { "name": "masterhub_x", "title": "MasterHUB X", "version": version } } });
    [first, json!({ "method": "initialized" }), json!({ "id": 2, "method": "account/rateLimits/read" })].iter().map(|line| format!("{line}\n")).collect()
}

/// The limits from the lines of the server. `None` when it ends without an answer, and empty limits when it was refused.
pub fn limits_from(mut lines: impl Iterator<Item = String>) -> Option<Limits> { lines.find_map(|line| read_limits(&line)) }

/// `None` for every line without the limits.
fn read_limits(line: &str) -> Option<Limits> {
    let value: Value = serde_json::from_str(line).ok()?;
    if value["id"] != 2 { return None; }
    let mut limits = Limits::default();
    for name in ["primary", "secondary"] {
        let window = &value["result"]["rateLimits"][name];
        let (Some(used), Some(resets)) = (window["usedPercent"].as_f64(), window["resetsAt"].as_f64()) else { continue };
        let limit = Some(Limit::new(used, resets));
        // Shorter than a day is the limit of the hours.
        if window["windowDurationMins"].as_u64().map_or(name == "primary", |minutes| minutes < 24 * 60) { limits.hours = limit; } else { limits.week = limit; }
    }
    Some(limits)
}

#[cfg(test)]
mod tests {
    use super::*;

    const PROGRAM: &str = r"C:\Program Files\MasterHUB X\masterhub-x-app.exe";

    #[test]
    fn entries_are_added_and_removed_without_touching_the_others() {
        let codex = json!({ "hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": "other.exe" }] }] } });
        let gemini = json!({ "mine": { "Stop": [{ "type": "command", "command": "other.exe" }] } });
        for (provider, own) in [(Provider::Codex, codex), (Provider::Gemini, gemini)] {
            let on = with_hooks(own.clone(), provider, PROGRAM, "p-claude", true, false).unwrap();
            assert_eq!(connection(&on, provider, PROGRAM, "p-claude"), Connection { on: true, ..Connection::default() });
            assert!(connection(&on, provider, r"D:\x.exe", "p-claude").elsewhere && !connection(&on, provider, PROGRAM, "p").on);
            assert_eq!(with_hooks(on.clone(), provider, PROGRAM, "p-claude", true, false).unwrap(), on, "nothing twice");
            assert_eq!(with_hooks(on, provider, PROGRAM, "p-claude", false, false).unwrap(), own);
            assert!(!connection(&own, provider, PROGRAM, "p-claude").on && !connection(&Value::Null, provider, PROGRAM, "p").elsewhere);
            assert!(with_hooks(json!([]), provider, PROGRAM, "p", true, false).is_err());
        }
    }

    #[test]
    fn entries_have_the_form_of_their_programs() {
        let codex = with_hooks(Value::Null, Provider::Codex, PROGRAM, "p", true, true).unwrap();
        assert_eq!(codex["hooks"]["Stop"][0]["hooks"][0], json!({ "type": "command", "command": format!("\"{PROGRAM}\" --claude-event p codex"), "timeout": 5, "async": true }));
        assert_eq!(codex["hooks"]["PermissionRequest"][0]["hooks"][0], json!({ "type": "command", "command": format!("\"{PROGRAM}\" --claude-event p codex --answer"), "timeout": 140 }));
        assert!(codex["hooks"]["SessionEnd"][0]["hooks"][0]["async"].is_null() && connection(&codex, Provider::Codex, PROGRAM, "p").answers);
        let gemini = with_hooks(Value::Null, Provider::Gemini, PROGRAM, "p", true, false).unwrap();
        let ours = &gemini["masterhub-x (p)"];
        assert_eq!((ours["Stop"][0]["type"].as_str(), ours["PostToolUse"][0]["matcher"].as_str()), (Some("command"), Some("*")));
        let mut off = gemini.clone();
        off["masterhub-x (p)"]["enabled"] = false.into();
        assert!(!connection(&off, Provider::Gemini, PROGRAM, "p").on, "the user has turned it off there");
    }

    #[test]
    fn reports_use_the_words_of_claude_code() {
        let gemini = |event: &str| read_report(Provider::Gemini, &json!({ "conversationId": "c", "hookEventName": event, "workspacePaths": [r"C:\work\shop"], "cwd": "C:\\", "toolCall": { "name": "run_command", "args": { "x": "secret" } } }));
        assert_eq!(["SessionStart", "PreInvocation", "PostToolUse", "Stop", "PostInvocation"].map(|event| gemini(event).event), ["SessionStart", "UserPromptSubmit", "PostToolUse", "Stop", ""]);
        assert_eq!((gemini("Stop").session.as_str(), gemini("Stop").folder.as_str(), gemini("Stop").provider), ("c", r"C:\work\shop", Provider::Gemini));
        assert!(!serde_json::to_string(&gemini("PostToolUse")).unwrap().contains("secret"));
        let codex = read_report(Provider::Codex, &json!({ "session_id": "s", "hook_event_name": "Interrupt", "cwd": "C:\\x" }));
        assert_eq!((codex.session.as_str(), codex.event.as_str(), codex.provider), ("s", "Interrupt", Provider::Codex));
    }

    #[test]
    fn the_assistant_has_only_our_tools() {
        let first = start(Provider::Codex, "Hi", "Polish", None, PROGRAM, &["--claude-tools", "p", "key"]);
        assert!(first.arguments.contains(&r#"mcp_servers.masterhub-x.command="C:\\Program Files\\MasterHUB X\\masterhub-x-app.exe""#.into()));
        assert!(first.arguments.contains(&r#"mcp_servers.masterhub-x.args=["--claude-tools","p","key"]"#.into()) && first.arguments.contains(&"features.shell_tool=false".into()));
        assert_eq!((first.input.as_str(), first.arguments.last().map(String::as_str)), ("Hi", Some("-")));
        let next = start(Provider::Codex, "Hi", "Polish", Some("t1"), PROGRAM, &[]);
        assert_eq!(next.arguments[next.arguments.len() - 3..], ["resume", "t1", "-"]);
        let gemini = start(Provider::Gemini, "Hi\nthere", "Polish", None, PROGRAM, &[]);
        assert!(gemini.input.contains("in Polish.") && gemini.input.lines().count() == 1 && gemini.arguments.last().unwrap().contains("mcp(masterhub-x/*)"));
        let next = start(Provider::Gemini, "Hi", "Polish", Some("c1"), PROGRAM, &[]);
        assert!(!next.input.contains("in Polish.") && next.arguments.ends_with(&["--conversation".into(), "c1".into()]));
    }

    #[test]
    fn lines_become_events() {
        let codex = |value: Value| read_line(Provider::Codex, &value.to_string());
        assert_eq!(codex(json!({ "type": "thread.started", "thread_id": "t1" })), (Some("t1".into()), vec![]));
        assert_eq!(codex(json!({ "type": "item.started", "item": { "type": "mcp_tool_call", "server": "masterhub-x", "tool": "get_modules" } })).1, [Event::Tool { name: "get_modules".into() }]);
        assert_eq!(codex(json!({ "type": "item.completed", "item": { "type": "agent_message", "text": "Done." } })).1, [Event::Text { text: "Done.".into() }]);
        assert_eq!(codex(json!({ "type": "turn.completed", "usage": {} })).1, [Event::End]);
        assert_eq!(codex(json!({ "type": "turn.failed", "error": { "message": "Not logged in" } })).1, [Event::Failed { text: "Not logged in".into(), sign_in: true }, Event::End]);
        assert_eq!(codex(json!({ "type": "error", "message": "Reconnecting" })).1, []);
        let gemini = |value: Value| read_line(Provider::Gemini, &value.to_string());
        assert_eq!(gemini(json!({ "event": "step_update", "step_update": { "conversation_id": "c", "state": "ACTIVE", "step_type": "agent_response", "text_delta": "Hi " } })), (Some("c".into()), vec![Event::Delta { text: "Hi ".into() }]));
        assert_eq!(gemini(json!({ "event": "step_update", "step_update": { "state": "ACTIVE", "step_type": "tool", "tool_info": { "name": "masterhub-x/get_modules" } } })).1, [Event::Tool { name: "get_modules".into() }]);
        assert_eq!(gemini(json!({ "event": "result", "result": { "status": "SUCCESS", "response": "Done." } })).1, [Event::Text { text: "Done.".into() }, Event::End]);
        assert_eq!(gemini(json!({ "event": "result", "result": { "status": "ERROR", "error": "Please log in" } })).1, [Event::Failed { text: "Please log in".into(), sign_in: true }, Event::End]);
        assert_eq!(read_line(Provider::Gemini, "text").1, []);
    }

    #[test]
    fn limits_of_codex_are_read() {
        let answer = json!({ "id": 2, "result": { "rateLimits": { "primary": { "usedPercent": 12, "windowDurationMins": 300, "resetsAt": 1_800_000_000 }, "secondary": { "usedPercent": 40.5, "windowDurationMins": 10080, "resetsAt": 1_800_100_000 } } } });
        let limits = read_limits(&answer.to_string()).unwrap();
        assert_eq!((limits.hours, limits.week), (Some(Limit { used: 12.0, resets: 1_800_000_000_000 }), Some(Limit { used: 40.5, resets: 1_800_100_000_000 })));
        assert_eq!(read_limits(&json!({ "id": 2, "error": { "message": "x" } }).to_string()), Some(Limits::default()));
        assert_eq!((read_limits(&json!({ "id": 1, "result": {} }).to_string()), read_limits("x")), (None, None));
        assert_eq!(limit_question("1").lines().count(), 3);
        let noise = json!({ "method": "x", "params": {} }).to_string();
        assert_eq!(limits_from([noise.clone(), answer.to_string()].into_iter()), Some(limits));
        assert_eq!(limits_from([noise].into_iter()), None);
    }
}
