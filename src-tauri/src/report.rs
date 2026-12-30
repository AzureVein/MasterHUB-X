//! What a report of a problem needs from the log, without anything that says who the user is. Nothing is sent from here: the user reads it first.
//!
//! The rules for what stays out are based on `diagnostics.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::journal;
use serde::Serialize;
use tauri::AppHandle;

const LINES: usize = 15;
const LENGTH: usize = 180;
/// Serial numbers and keys are at least this long.
const SECRET: usize = 16;
pub const CRASH: &str = "[CRASH]";

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Problems { /** The last ones, from the oldest. */ lines: Vec<String>, /** The application broke before this start. */ crashed: bool }

/// The path of the user's own folder, however it is written.
fn without_home(line: &str, home: &str) -> String {
    let mut line = line.to_string();
    if home.len() <= 3 { return line; }
    for way in [home.replace('\\', "\\\\"), home.to_string(), home.replace('\\', "/")] {
        let wanted = way.to_ascii_lowercase();
        while let Some(at) = line.to_ascii_lowercase().find(&wanted) { line.replace_range(at..at + way.len(), "~"); }
    }
    line
}

fn is_private(word: &str) -> bool {
    let address = |mark: char, parts: usize| { let all: Vec<&str> = word.split(mark).collect(); all.len() == parts && all.iter().all(|part| !part.is_empty() && part.chars().all(|sign| sign.is_ascii_digit())) };
    word.contains('@') || address('.', 4)
}

/// Long words with digits are serial numbers and keys. Their last signs are enough to tell two modules apart.
fn shortened(text: &str) -> String {
    text.split_inclusive(|sign: char| !sign.is_ascii_alphanumeric()).map(|part| {
        let word = part.trim_end_matches(|sign: char| !sign.is_ascii_alphanumeric());
        if word.len() < SECRET || !word.chars().any(|sign| sign.is_ascii_digit()) { return part.to_string(); }
        format!("…{}{}", &word[word.len() - 4..], &part[word.len()..])
    }).collect()
}

fn scrub(line: &str, home: &str) -> String {
    let mut hides = false;
    let words: Vec<String> = without_home(line, home).split(' ').map(|word| {
        let hidden = std::mem::replace(&mut hides, word.eq_ignore_ascii_case("bearer"));
        let bare = word.split(':').next().unwrap_or(word).trim_matches(|sign: char| !sign.is_ascii_alphanumeric());
        // Other people have folders on this computer too.
        if hidden || word.contains("://") || is_private(bare) || word.contains('@') || word.to_ascii_lowercase().contains("\\users\\") { "(hidden)".into() } else { shortened(word) }
    }).collect();
    words.join(" ").chars().take(LENGTH).collect()
}

fn is_problem(line: &str) -> bool { ["ERROR]", CRASH, "GAVE-UP]", "RESTART]", "PROCESS-EXIT]", "[HELD]"].iter().any(|mark| line.contains(mark)) }

fn read(log: &str, home: &str) -> Problems {
    let lines: Vec<&str> = log.lines().collect();
    let problems: Vec<String> = lines.iter().filter(|line| is_problem(line)).map(|line| scrub(line, home)).collect();
    // The last start is the current one.
    let before = lines.iter().rposition(|line| line.contains("[START]")).unwrap_or(0);
    let previous = lines[..before].iter().rposition(|line| line.contains("[START]")).unwrap_or(0);
    Problems { crashed: lines[previous..before].iter().any(|line| line.contains(CRASH)), lines: problems[problems.len().saturating_sub(LINES)..].to_vec() }
}

#[tauri::command(async)]
pub fn read_problems(app: AppHandle) -> Problems { read(&journal::text(&app), &std::env::var("USERPROFILE").unwrap_or_default()) }

/// An error of the window. Its text may come from any library, so it is cleaned before it is written.
#[tauri::command(async)]
pub fn note_window_error(app: AppHandle, message: String) { journal::write(&app, &format!("{CRASH} window: {}", scrub(&message, &std::env::var("USERPROFILE").unwrap_or_default()))); }

/// Writes to the log what has broken and where, and then does what it did before.
pub fn watch_crashes(app: &AppHandle) {
    let (app, before) = (app.clone(), std::panic::take_hook());
    std::panic::set_hook(Box::new(move |info| {
        // Without the text, because it may hold what was being worked on.
        let place = info.location().map(|place| format!("{}:{}", place.file().rsplit(['\\', '/']).next().unwrap_or_default(), place.line())).unwrap_or_default();
        journal::write(&app, &format!("{CRASH} {place}"));
        before(info);
    }));
}

#[cfg(test)]
mod tests {
    use super::*;
    const HOME: &str = "C:\\Users\\Anna B";

    #[test]
    fn nothing_says_who_the_user_is() {
        assert_eq!(scrub("open C:\\Users\\Anna B\\x and c:/users/anna b/y", HOME), "open ~\\x and ~/y");
        assert_eq!(scrub("in \"C:\\\\Users\\\\Anna B\\\\x\" and D:\\Users\\Jan\\y", HOME), "in \"~\\\\x\" and (hidden)");
        assert_eq!(scrub("GET https://a.example/x?key=1 Bearer abc for me@example.com at 192.168.1.5:80, v 0.39.0", HOME), "GET (hidden) Bearer (hidden) for (hidden) at (hidden) v 0.39.0");
        assert_eq!(scrub("keys MHKD15AA431251603100: failed", HOME), "keys …3100: failed");
        assert_eq!(scrub("[HARDWARE-TRANSPORT-ERROR] Zażółć", ""), "[HARDWARE-TRANSPORT-ERROR] Zażółć");
    }

    #[test]
    fn only_the_last_problems_are_there() {
        let mut log = String::from("1 [START] MasterHUB X 1\n1 [CRASH] a.rs:1\n2 [START] MasterHUB X 1\n2 [POWER] Resumed\n");
        for number in 0..30 { log += &format!("3 [POWER-ERROR] {number}\n"); }
        let found = read(&log, HOME);
        assert_eq!((found.lines.len(), found.lines[0].as_str(), found.lines[14].as_str(), found.crashed), (15, "3 [POWER-ERROR] 15", "3 [POWER-ERROR] 29", true));
        assert_eq!(read(&(log + "4 [START] MasterHUB X 1\n"), HOME).crashed, false);
        assert_eq!(read("", HOME), Problems { lines: Vec::new(), crashed: false });
    }
}
