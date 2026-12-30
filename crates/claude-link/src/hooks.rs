//! Entries in the settings of Claude Code that start this program after its events, and what they send and print.

use crate::sessions::{QuestionKind, Report};
use crate::{ANSWER_ARG, EVENT_ARG, STATUS_ARG};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

/// Claude Code goes on without waiting for these.
const REPORTED: [&str; 8] = ["SessionStart", "UserPromptSubmit", "PostToolUse", "PostToolUseFailure", "Notification", "Stop", "StopFailure", "SessionEnd"];
/// The tool with which Claude asks the user to choose something.
const CHOICE_TOOL: &str = "AskUserQuestion";
/// Seconds that the modules have for an answer. Then Claude asks in its own window, as usual.
pub const ANSWER_TIME: u64 = 60;
/// Claude Code waits this long for the hook. Several questions come one after another and share the time.
const HOOK_TIME: u64 = 140;
/// A command takes longer to read.
pub const COMMAND_TIME: u64 = 60;
/// They run a command. The user has to turn this on separately and to see all of it on the dial.
const COMMAND_TOOLS: [&str; 2] = ["Bash", "PowerShell"];
/// Longer commands stay in the window of Claude.
const COMMAND_LIMIT: usize = 400;
/// Tools that only read files of the project or search. Changes in files do not fit on the dial, so these stay in the window of Claude.
const READING_TOOLS: [&str; 5] = ["Read", "Glob", "Grep", "LS", "WebSearch"];
/// Longer texts do not fit on the dial.
const TEXT_LIMIT: usize = 160;

/// What leaves the process of the hook. No prompt, no answer and no content of a file.
pub fn report_of(input: &Value) -> Report {
    let text = |name: &str| input[name].as_str().map(String::from);
    Report {
        session: text("session_id").unwrap_or_default(), event: text("hook_event_name").unwrap_or_default(), folder: text("cwd").unwrap_or_default(),
        notice: text("notification_type"), tool: text("tool_name"), agent: input["agent_id"].is_string(), interrupted: input["is_interrupt"] == true, ..Report::default()
    }
}

/// A question as the application gets it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Asked { pub kind: QuestionKind, pub text: String, pub options: Vec<String> }

/// Seconds for each of so many questions of one kind.
pub fn time_for(kind: QuestionKind, count: usize) -> u64 {
    let longest = if kind == QuestionKind::Command { COMMAND_TIME } else { ANSWER_TIME };
    longest.min((HOOK_TIME - 10) / count.max(1) as u64)
}

fn short(text: &str) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() <= TEXT_LIMIT { line } else { format!("{}…", line.chars().take(TEXT_LIMIT - 1).collect::<String>()) }
}

/// Characters that are not seen, or that change the order of the others. A command with them could look like another one.
fn is_hidden(letter: char) -> bool {
    letter.is_control() || matches!(letter, '\u{ad}' | '\u{34f}' | '\u{61c}' | '\u{115f}' | '\u{1160}' | '\u{17b4}' | '\u{17b5}' | '\u{180b}'..='\u{180f}' | '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202f}' | '\u{2060}'..='\u{206f}' | '\u{2800}' | '\u{3164}' | '\u{fe00}'..='\u{fe0f}' | '\u{feff}' | '\u{ffa0}' | '\u{fff0}'..='\u{fffb}' | '\u{e0000}'..='\u{e0fff}')
}

/// The whole command as it is shown, or nothing when the dial cannot show it faithfully. The description comes from Claude and says nothing certain, so it is not shown.
fn command_text(input: &Value) -> Option<String> {
    let known = input.as_object()?.iter().all(|(name, value)| matches!(name.as_str(), "command" | "description" | "timeout") || value == &Value::Bool(false));
    let command = input["command"].as_str()?.trim();
    let text = command.replace("\r\n", "\n").replace('\n', " ⏎ ").replace('\t', " ");
    (known && !text.is_empty() && text.chars().count() <= COMMAND_LIMIT && !text.chars().any(is_hidden)).then_some(text)
}

/// The questions of this event that the modules can answer. Empty when it has to be done in the window of Claude.
pub fn questions_of(input: &Value) -> Vec<Asked> {
    let tool = input["tool_name"].as_str().unwrap_or_default();
    match input["hook_event_name"].as_str() {
        Some("PermissionRequest") if READING_TOOLS.contains(&tool) => {
            let about = ["file_path", "pattern", "path", "query"].iter().find_map(|name| input["tool_input"][*name].as_str()).unwrap_or_default();
            vec![Asked { kind: QuestionKind::Permission, text: short(&format!("{tool} {about}")), options: Vec::new() }]
        }
        Some("PermissionRequest") if COMMAND_TOOLS.contains(&tool) => command_text(&input["tool_input"]).map(|text| Asked { kind: QuestionKind::Command, text, options: Vec::new() }).into_iter().collect(),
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
    if asked[0].kind != QuestionKind::Choice {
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
#[serde(rename_all = "camelCase")]
pub struct Connection {
    pub on: bool,
    pub answers: bool,
    /// The entries start a program in another place, for example from before a new installation.
    pub elsewhere: bool,
    /// The status line belongs to this program and tells the limits.
    pub limits: bool,
    /// The user has a status line of their own. It stays.
    pub other_line: bool,
}

/// Claude Code runs it with Git Bash or with PowerShell, and this form works in both without starting another shell.
/// PowerShell waits for a program with a window only in a pipeline, and `sort` passes the only line on.
pub fn status_command(program: &str, pipe: &str) -> String {
    let program = program.replace('\\', "/");
    match program.rsplit_once('/') {
        Some((folder, file)) if !program.contains('\'') && !file.contains(' ') => format!("cd '{folder}'; ./{file} {STATUS_ARG} {pipe} | sort"),
        // The two shells write an apostrophe inside quotes differently.
        _ => format!("powershell -NoProfile -Command \"& '{}' {STATUS_ARG} {pipe} | Write-Output\"", program.replace('\'', "''")),
    }
}

fn is_our_line(settings: &Value, pipe: &str) -> bool { settings["statusLine"]["command"].as_str().is_some_and(|command| command.contains(&format!(" {STATUS_ARG} {pipe} "))) }

/// The settings with the status line of this program, or without it. A line of the user is never replaced.
pub fn with_status_line(settings: Value, program: &str, pipe: &str, on: bool) -> Result<Value, String> {
    let ours = is_our_line(&settings, pipe);
    let mut settings = match settings { Value::Null => json!({}), settings if settings.is_object() => settings, _ => return Err(BROKEN.into()) };
    if on && !ours && !settings["statusLine"].is_null() { return Err("Claude Code ma już własną linię stanu, więc nic w niej nie zmieniono.".into()); }
    let root = settings.as_object_mut().ok_or(BROKEN)?;
    if on { root.insert("statusLine".into(), json!({ "type": "command", "command": status_command(program, pipe) })); } else if ours { root.shift_remove("statusLine"); }
    Ok(settings)
}

/// Another build of this application has another pipe, and other programs have other arguments.
fn is_ours(hook: &Value, pipe: &str) -> bool { hook["args"][0] == EVENT_ARG && hook["args"][1] == pipe }

fn all_hooks(settings: &Value) -> impl Iterator<Item = &Value> {
    settings["hooks"].as_object().into_iter().flat_map(Map::values).filter_map(Value::as_array).flatten().filter_map(|group| group["hooks"].as_array()).flatten()
}

pub fn connection(settings: &Value, program: &str, pipe: &str) -> Connection {
    let limits = is_our_line(settings, pipe);
    let moved = limits && settings["statusLine"]["command"].as_str().is_some_and(|command| !command.eq_ignore_ascii_case(&status_command(program, pipe)));
    let mut found = Connection { limits, other_line: !limits && !settings["statusLine"].is_null(), elsewhere: moved, ..Connection::default() };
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
            hook["timeout"] = if waits { HOOK_TIME } else { 5 }.into();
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
    fn changes_in_files_stay_in_the_window() {
        let ask = |tool: &str, input: Value| questions_of(&json!({ "hook_event_name": "PermissionRequest", "tool_name": tool, "tool_input": input }));
        assert_eq!(ask("Read", json!({ "file_path": "a.txt" })), [Asked { kind: QuestionKind::Permission, text: "Read a.txt".into(), options: vec![] }]);
        for tool in ["Edit", "Write", "WebFetch", "ExitPlanMode", "mcp__files__read"] { assert!(ask(tool, json!({ "command": "x" })).is_empty(), "{tool}"); }
        assert!(ask("Grep", json!({ "pattern": "x".repeat(500) }))[0].text.chars().count() <= TEXT_LIMIT);
    }

    #[test]
    fn a_command_is_shown_whole_or_not_at_all() {
        let ask = |input: Value| questions_of(&json!({ "hook_event_name": "PermissionRequest", "tool_name": "Bash", "tool_input": input }));
        assert_eq!(ask(json!({ "command": "npm test\nnpm run build", "description": "Harmless", "timeout": 5 })), [Asked { kind: QuestionKind::Command, text: "npm test ⏎ npm run build".into(), options: vec![] }]);
        assert_eq!(ask(json!({ "command": "x", "run_in_background": false })).len(), 1);
        for hidden in [json!({ "command": "x".repeat(COMMAND_LIMIT + 1) }), json!({ "command": "echo \u{202e}a" }), json!({ "command": "echo \u{200b}a" }), json!({ "command": "echo \u{1b}[8m" }), json!({ "command": "a\rb" }), json!({ "command": "x", "run_in_background": true }), json!({ "command": "x", "dangerouslyDisableSandbox": true }), json!({ "command": " " }), json!({})] {
            assert!(ask(hidden.clone()).is_empty(), "{hidden}");
        }
        let input = json!({ "hook_event_name": "PermissionRequest", "tool_name": "PowerShell", "tool_input": { "command": "dir" } });
        assert_eq!(answer(&input, &questions_of(&input), &[0]).unwrap()["hookSpecificOutput"]["decision"], json!({ "behavior": "allow" }));
        for (kind, count, seconds) in [(QuestionKind::Command, 1, COMMAND_TIME), (QuestionKind::Choice, 1, ANSWER_TIME), (QuestionKind::Choice, 4, 32)] { assert_eq!(time_for(kind, count), seconds); assert!(seconds * (count as u64) < HOOK_TIME); }
    }

    #[test]
    fn the_status_line_of_the_user_stays() {
        let on = with_status_line(json!({ "model": "x" }), PROGRAM, "p-claude", true).unwrap();
        assert_eq!(on["statusLine"]["command"], "cd 'C:/Program Files/MasterHUB X'; ./masterhub-x-app.exe --claude-status p-claude | sort");
        assert_eq!(connection(&on, PROGRAM, "p-claude"), Connection { limits: true, ..Connection::default() });
        assert!(connection(&on, r"D:\x.exe", "p-claude").elsewhere && connection(&on, PROGRAM, "p").other_line);
        assert_eq!(status_command(r"C:\a'b\x.exe", "p"), "powershell -NoProfile -Command \"& 'C:/a''b/x.exe' --claude-status p | Write-Output\"");
        assert_eq!(with_status_line(on, PROGRAM, "p-claude", false).unwrap(), json!({ "model": "x" }));
        let own = json!({ "statusLine": { "type": "command", "command": "mine" } });
        assert!(with_status_line(own.clone(), PROGRAM, "p", true).is_err() && connection(&own, PROGRAM, "p").other_line);
        assert_eq!(with_status_line(own.clone(), PROGRAM, "p", false).unwrap(), own);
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
        assert_eq!(connection(&on, PROGRAM, "pipe"), Connection { on: true, ..Connection::default() });
        assert_eq!((on["hooks"]["Stop"].as_array().unwrap().len(), &on["hooks"]["Stop"][0]), (2, &other["hooks"]["Stop"][0]));
        assert_eq!(on["hooks"]["Stop"][1]["hooks"][0], json!({ "type": "command", "command": PROGRAM, "args": [EVENT_ARG, "pipe"], "async": true, "timeout": 5 }));
        assert_eq!(on.as_object().unwrap().keys().collect::<Vec<_>>(), ["model", "hooks", "agent"], "the order stays");

        let answers = with_hooks(on, PROGRAM, "pipe", true, true).unwrap();
        assert_eq!(connection(&answers, PROGRAM, "pipe"), Connection { on: true, answers: true, ..Connection::default() });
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
