//! Entries in the settings of Claude Code that start this program after its events, and what they send and print.

use crate::sessions::{QuestionKind, Report};
use crate::{ANSWER_ARG, EVENT_ARG};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

/// Claude Code goes on without waiting for these.
const REPORTED: [&str; 7] = ["SessionStart", "UserPromptSubmit", "PostToolUse", "PostToolUseFailure", "Notification", "Stop", "SessionEnd"];
/// The tool with which Claude asks the user to choose something.
const CHOICE_TOOL: &str = "AskUserQuestion";
/// Seconds that the modules have for an answer. Then Claude asks in its own window, as usual.
pub const ANSWER_TIME: u64 = 30;
/// Tools that only read files of the project or search. A key has no room for a command or for changes in a file, so these stay in the window of Claude.
const READING_TOOLS: [&str; 5] = ["Read", "Glob", "Grep", "LS", "WebSearch"];
/// Longer texts do not fit on the dial.
const TEXT_LIMIT: usize = 160;

/// What leaves the process of the hook. No prompt, no answer and no content of a file.
pub fn report_of(input: &Value) -> Report {
    let text = |name: &str| input[name].as_str().map(String::from);
    Report {
        session: text("session_id").unwrap_or_default(), event: text("hook_event_name").unwrap_or_default(), folder: text("cwd").unwrap_or_default(),
        notice: text("notification_type"), tool: text("tool_name"), agent: input["agent_id"].is_string(), process: None,
    }
}

/// A question as the application gets it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Asked { pub kind: QuestionKind, pub text: String, pub options: Vec<String> }

fn short(text: &str) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() <= TEXT_LIMIT { line } else { format!("{}…", line.chars().take(TEXT_LIMIT - 1).collect::<String>()) }
}

/// The questions of this event that the modules can answer. Empty when it has to be done in the window of Claude.
pub fn questions_of(input: &Value) -> Vec<Asked> {
    let tool = input["tool_name"].as_str().unwrap_or_default();
    match input["hook_event_name"].as_str() {
        Some("PermissionRequest") if READING_TOOLS.contains(&tool) => {
            let about = ["file_path", "pattern", "path", "query"].iter().find_map(|name| input["tool_input"][*name].as_str()).unwrap_or_default();
            vec![Asked { kind: QuestionKind::Permission, text: short(&format!("{tool} {about}")), options: Vec::new() }]
        }
        Some("PreToolUse") if tool == CHOICE_TOOL => {
            let read = |question: &Value| -> Option<Asked> {
                if question["multiSelect"].as_bool() == Some(true) { return None; }
                let options: Vec<String> = question["options"].as_array()?.iter().map(|option| option["label"].as_str().map(String::from)).collect::<Option<_>>()?;
                (2..=4).contains(&options.len()).then_some(Asked { kind: QuestionKind::Choice, text: question["question"].as_str()?.to_string(), options })
            };
            // One question that the modules cannot show takes all of them to the window.
            input["tool_input"]["questions"].as_array().and_then(|all| all.iter().map(read).collect::<Option<Vec<_>>>()).unwrap_or_default()
        }
        _ => Vec::new(),
    }
}

/// What the hook prints. `chosen` has one number for every question. Nothing means that Claude Code asks by itself.
pub fn answer(input: &Value, asked: &[Asked], chosen: &[usize]) -> Option<Value> {
    if asked.is_empty() || asked.len() != chosen.len() { return None; }
    if asked[0].kind == QuestionKind::Permission {
        let decision = match chosen[0] { 0 => json!({ "behavior": "allow" }), 1 => json!({ "behavior": "deny", "message": "The user refused it on the control modules." }), _ => return None };
        return Some(json!({ "hookSpecificOutput": { "hookEventName": "PermissionRequest", "decision": decision } }));
    }
    let answers = asked.iter().zip(chosen).map(|(question, index)| Some((question.text.clone(), Value::from(question.options.get(*index)?.clone())))).collect::<Option<Map<_, _>>>()?;
    let mut updated = input["tool_input"].as_object()?.clone();
    updated.insert("answers".into(), Value::Object(answers));
    Some(json!({ "hookSpecificOutput": { "hookEventName": "PreToolUse", "permissionDecision": "allow", "updatedInput": updated } }))
}

/// How the settings of Claude Code are connected with this program.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Connection {
    pub on: bool,
    pub answers: bool,
    /// The entries start a program in another place, for example from before a new installation.
    pub elsewhere: bool,
}

/// Another build of this application has another pipe, and other programs have other arguments.
fn is_ours(hook: &Value, pipe: &str) -> bool { hook["args"][0] == EVENT_ARG && hook["args"][1] == pipe }

fn all_hooks(settings: &Value) -> impl Iterator<Item = &Value> {
    settings["hooks"].as_object().into_iter().flat_map(Map::values).filter_map(Value::as_array).flatten().filter_map(|group| group["hooks"].as_array()).flatten()
}

pub fn connection(settings: &Value, program: &str, pipe: &str) -> Connection {
    let mut found = Connection::default();
    for hook in all_hooks(settings).filter(|hook| is_ours(hook, pipe)) {
        found.on = true;
        found.answers |= hook["args"][2] == ANSWER_ARG;
        found.elsewhere |= !hook["command"].as_str().is_some_and(|command| command.eq_ignore_ascii_case(program));
    }
    found
}

/// The settings with the entries of this program, or without them. Everything else stays as it was.
pub fn with_hooks(settings: Value, program: &str, pipe: &str, on: bool, answers: bool) -> Result<Value, String> {
    let mut settings = match settings { Value::Null => json!({}), settings if settings.is_object() => settings, _ => return Err(BROKEN.into()) };
    let root = settings.as_object_mut().ok_or(BROKEN)?;
    let hooks = root.entry("hooks").or_insert_with(|| json!({})).as_object_mut().ok_or(BROKEN)?;
    for groups in hooks.values_mut().filter_map(Value::as_array_mut) {
        // Only a group that becomes empty because of this goes away.
        groups.retain_mut(|group| {
            let Some(list) = group["hooks"].as_array_mut() else { return true };
            let before = list.len();
            list.retain(|hook| !is_ours(hook, pipe));
            before == list.len() || !list.is_empty()
        });
    }
    if on {
        let mut add = |event: &str, matcher: Option<&str>, waits: bool| -> Result<(), String> {
            let mut hook = json!({ "type": "command", "command": program, "args": [EVENT_ARG, pipe] });
            if waits { hook["args"].as_array_mut().ok_or(BROKEN)?.push(ANSWER_ARG.into()); } else { hook["async"] = true.into(); }
            // Several questions come one after another.
            hook["timeout"] = if waits { (ANSWER_TIME + 5) * 4 } else { 5 }.into();
            let mut group = json!({});
            if let Some(matcher) = matcher { group["matcher"] = matcher.into(); }
            group["hooks"] = json!([hook]);
            hooks.entry(event).or_insert_with(|| json!([])).as_array_mut().ok_or(BROKEN)?.push(group);
            Ok(())
        };
        for event in REPORTED { add(event, None, false)?; }
        add("PreToolUse", Some(CHOICE_TOOL), answers)?;
        add("PermissionRequest", None, answers)?;
    }
    hooks.retain(|_, groups| groups.as_array().is_none_or(|groups| !groups.is_empty()));
    if hooks.is_empty() { root.shift_remove("hooks"); }
    Ok(settings)
}

const BROKEN: &str = "Nie da się odczytać ustawień Claude Code, więc nic w nich nie zmieniono.";

/// Reads the text of the settings. An empty or a missing file has no settings.
pub fn read_settings(text: Option<&str>) -> Result<Value, String> {
    match text.map(|text| text.trim_start_matches('\u{feff}').trim()) {
        None | Some("") => Ok(Value::Null),
        Some(text) => serde_json::from_str(text).map_err(|_| BROKEN.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PROGRAM: &str = r"C:\Program Files\MasterHUB X\masterhub-x-app.exe";

    #[test]
    fn a_report_has_no_content_of_the_work() {
        let input = json!({ "session_id": "s", "hook_event_name": "PostToolUse", "cwd": r"C:\work\shop", "tool_name": "Edit", "prompt": "secret", "tool_input": { "new_string": "secret" }, "tool_response": "secret", "transcript_path": "secret" });
        let sent = serde_json::to_string(&report_of(&input)).unwrap();
        assert!(!sent.contains("secret") && sent.contains("Edit"));
        assert!(report_of(&json!({ "agent_id": "a" })).agent);
    }

    #[test]
    fn only_reading_can_be_allowed_with_a_key() {
        let ask = |tool: &str, input: Value| questions_of(&json!({ "hook_event_name": "PermissionRequest", "tool_name": tool, "tool_input": input }));
        assert_eq!(ask("Read", json!({ "file_path": "a.txt" })), [Asked { kind: QuestionKind::Permission, text: "Read a.txt".into(), options: vec![] }]);
        for tool in ["Bash", "PowerShell", "Edit", "Write", "WebFetch", "ExitPlanMode", "mcp__files__read"] { assert!(ask(tool, json!({ "command": "x" })).is_empty(), "{tool}"); }
        assert!(ask("Grep", json!({ "pattern": "x".repeat(500) }))[0].text.chars().count() <= TEXT_LIMIT);
    }

    #[test]
    fn answers_have_the_form_that_claude_code_reads() {
        let input = json!({ "hook_event_name": "PermissionRequest", "tool_name": "Read", "tool_input": { "file_path": "a" } });
        let asked = questions_of(&input);
        assert_eq!(answer(&input, &asked, &[0]).unwrap()["hookSpecificOutput"]["decision"], json!({ "behavior": "allow" }));
        assert_eq!(answer(&input, &asked, &[1]).unwrap()["hookSpecificOutput"]["decision"]["behavior"], "deny");
        assert!(answer(&input, &asked, &[]).is_none() && answer(&input, &asked, &[2]).is_none() && answer(&input, &[], &[]).is_none());

        let question = |text: &str, many: bool| json!({ "question": text, "header": "H", "multiSelect": many, "options": [{ "label": "React", "description": "d" }, { "label": "Vue" }] });
        let input = json!({ "hook_event_name": "PreToolUse", "tool_name": "AskUserQuestion", "tool_input": { "questions": [question("Which one?", false), question("Sure?", false)] } });
        let asked = questions_of(&input);
        assert_eq!((asked.len(), asked[0].options.as_slice()), (2, ["React".to_string(), "Vue".to_string()].as_slice()));
        let output = answer(&input, &asked, &[1, 0]).unwrap();
        assert_eq!(output["hookSpecificOutput"]["permissionDecision"], "allow");
        assert_eq!(output["hookSpecificOutput"]["updatedInput"], json!({ "questions": input["tool_input"]["questions"], "answers": { "Which one?": "Vue", "Sure?": "React" } }));
        assert!(answer(&input, &asked, &[1]).is_none() && answer(&input, &asked, &[1, 7]).is_none());
        let many = json!({ "hook_event_name": "PreToolUse", "tool_name": "AskUserQuestion", "tool_input": { "questions": [question("a", false), question("b", true)] } });
        assert!(questions_of(&many).is_empty(), "several answers are chosen in the window");
        assert!(questions_of(&json!({ "hook_event_name": "PreToolUse", "tool_name": "AskUserQuestion" })).is_empty());
    }

    #[test]
    fn entries_are_added_and_removed_without_touching_the_others() {
        let other = json!({ "model": "opus", "hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": "other.exe", "args": ["--claude-hook"] }] }], "PreToolUse": [{ "matcher": "Bash", "hooks": [] }] }, "agent": 1 });
        let on = with_hooks(other.clone(), PROGRAM, "pipe", true, false).unwrap();
        assert_eq!(connection(&on, PROGRAM, "pipe"), Connection { on: true, answers: false, elsewhere: false });
        assert_eq!((on["hooks"]["Stop"].as_array().unwrap().len(), &on["hooks"]["Stop"][0]), (2, &other["hooks"]["Stop"][0]));
        assert_eq!(on["hooks"]["Stop"][1]["hooks"][0], json!({ "type": "command", "command": PROGRAM, "args": [EVENT_ARG, "pipe"], "async": true, "timeout": 5 }));
        assert_eq!(on.as_object().unwrap().keys().collect::<Vec<_>>(), ["model", "hooks", "agent"], "the order stays");

        let answers = with_hooks(on, PROGRAM, "pipe", true, true).unwrap();
        assert_eq!(connection(&answers, PROGRAM, "pipe"), Connection { on: true, answers: true, elsewhere: false });
        assert_eq!(answers["hooks"]["PermissionRequest"].as_array().unwrap().len(), 1, "nothing twice");
        let waiting = &answers["hooks"]["PermissionRequest"][0]["hooks"][0];
        assert!(waiting["async"].is_null() && waiting["timeout"].as_u64() > Some(ANSWER_TIME));
        assert!(connection(&answers, r"D:\x.exe", "pipe").elsewhere && !connection(&answers, PROGRAM, "another").on);
        assert_eq!(with_hooks(answers, PROGRAM, "pipe", false, false).unwrap(), other);
        assert_eq!(with_hooks(with_hooks(Value::Null, PROGRAM, "p", true, true).unwrap(), PROGRAM, "p", false, false).unwrap(), json!({}));
    }

    #[test]
    fn unreadable_settings_stay_as_they_are() {
        assert_eq!(read_settings(None), Ok(Value::Null));
        assert_eq!(read_settings(Some("\u{feff} {} ")), Ok(json!({})));
        assert!(read_settings(Some("{ // comment")).is_err());
        for broken in [json!([]), json!({ "hooks": [] }), json!({ "hooks": { "Stop": {} } })] { assert!(with_hooks(broken, PROGRAM, "p", true, false).is_err()); }
    }
}
