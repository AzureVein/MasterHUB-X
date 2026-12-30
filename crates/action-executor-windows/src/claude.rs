//! Processes and windows of Claude Code.

use crate::programs::{title_of, windows_of_programs};
use crate::{shell, text};
use std::collections::HashMap;
use std::path::Path;
use std::thread;
use std::time::Duration;
use windows::Win32::Foundation::{CloseHandle, FILETIME, HWND};
use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows::Win32::System::Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_MOUSE};
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId, IsIconic, SetForegroundWindow, ShowWindowAsync, SW_RESTORE};

/// A chain of processes that started each other is never longer.
const DEPTH: usize = 16;
/// Every window belongs to this one in the end, so it says nothing.
const DESKTOP: &str = "explorer.exe";

/// The parent and the file name in lower case of everything that runs.
fn processes() -> HashMap<u32, (u32, String)> {
    let mut all = HashMap::new();
    let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
    // SAFETY: the entry has the right size and outlives the calls, and the handle is closed.
    unsafe {
        let Ok(list) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return all };
        let mut found = Process32FirstW(list, &mut entry).is_ok();
        while found {
            let length = entry.szExeFile.iter().position(|unit| *unit == 0).unwrap_or(entry.szExeFile.len());
            all.insert(entry.th32ProcessID, (entry.th32ParentProcessID, String::from_utf16_lossy(&entry.szExeFile[..length]).to_lowercase()));
            found = Process32NextW(list, &mut entry).is_ok();
        }
        let _ = CloseHandle(list);
    }
    all
}

fn started(process: u32) -> Option<u64> {
    let (mut from, mut other) = (FILETIME::default(), [FILETIME::default(); 3]);
    // SAFETY: the times outlive the call and the handle is closed.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process).ok()?;
        let [exit, kernel, user] = &mut other;
        let read = GetProcessTimes(handle, &mut from, exit, kernel, user);
        let _ = CloseHandle(handle);
        read.ok()?;
    }
    // A handle of somebody else keeps an ended process known.
    (other[0] == FILETIME::default()).then_some(u64::from(from.dwHighDateTime) << 32 | u64::from(from.dwLowDateTime))
}

/// The ones that started this process, the nearest first. An id may have been given to a newer process, which cannot be a parent.
fn above(process: u32, all: &HashMap<u32, (u32, String)>) -> Vec<u32> {
    let (mut chain, mut at) = (Vec::new(), process);
    while chain.len() < DEPTH {
        let Some((parent, _)) = all.get(&at) else { break };
        if *parent == 0 || chain.contains(parent) || !all.contains_key(parent) || started(*parent).zip(started(at)).is_some_and(|(older, newer)| older > newer) { break; }
        chain.push(*parent);
        at = *parent;
    }
    chain
}

/// The process of the AI program that has started this one, and when it began. Installed with npm it may run as Node.
pub fn ai_process(programs: &[&str]) -> Option<(u32, u64)> {
    let all = processes();
    let id = above(std::process::id(), &all).into_iter().find(|id| { let name = &all[id].1; programs.iter().any(|program| name.starts_with(program)) || name == "node.exe" })?;
    Some((id, started(id)?))
}

/// Whether it is still the same process, and not another one with the same id.
pub fn is_running(process: u32, from: u64) -> bool { started(process) == Some(from) }

/// The window that a session runs in: the terminal, the editor or the application of Claude.
fn session_window(process: Option<u32>, project: &str) -> Option<HWND> {
    let all = processes();
    let windows: Vec<(HWND, u32, String)> = windows_of_programs().into_iter().map(|window| {
        let mut owner = 0;
        // SAFETY: the number outlives the call.
        unsafe { GetWindowThreadProcessId(window, Some(&mut owner)) };
        (window, owner, title_of(window).to_lowercase())
    }).collect();
    let project = project.to_lowercase();
    let named = |title: &str| !project.is_empty() && title.contains(&project);
    let chain = process.map(|id| std::iter::once(id).chain(above(id, &all)).filter(|id| all.get(id).is_some_and(|(_, name)| name != DESKTOP)).collect::<Vec<_>>()).unwrap_or_default();
    let of = |id: &u32| {
        let own: Vec<_> = windows.iter().filter(|(_, owner, _)| owner == id).collect();
        own.iter().find(|(.., title)| named(title)).or(own.first()).map(|(window, ..)| *window)
    };
    // A terminal may have been started by Windows and not by the shell. Then the title is all that is known.
    chain.iter().find_map(of).or_else(|| windows.iter().find(|(.., title)| named(title)).map(|(window, ..)| *window))
}

/// Brings the window of a session to the front.
pub fn show_session(process: Option<u32>, project: &str) -> Result<(), String> { show(session_window(process, project).ok_or("Nie znaleziono okna tej sesji.")?) }

/// The application of Claude, and also its copy of Claude Code, which has no window.
const APPLICATION: &str = "claude.exe";
/// The message box gets the keyboard a moment after its window.
const SETTLE: Duration = Duration::from_millis(250);

/// Writes a text into the message box of the application of Claude. It shows one conversation at a time, which may be another one, so the user sends it.
pub fn write_in_application(process: Option<u32>, project: &str, words: &str) -> Result<(), String> {
    let window = session_window(process, project).ok_or("Nie znaleziono okna tej sesji.")?;
    let mut owner = 0;
    // SAFETY: the number outlives the call.
    unsafe { GetWindowThreadProcessId(window, Some(&mut owner)) };
    if processes().get(&owner).is_none_or(|(_, name)| name != APPLICATION) { return Err("Do tej sesji nie da się wpisać polecenia. Działa to w terminalu i w aplikacji Claude.".into()); }
    show(window)?;
    thread::sleep(SETTLE);
    // SAFETY: a plain call.
    if unsafe { GetForegroundWindow() } != window { return Err("Windows nie pozwolił pokazać okna tej sesji.".into()); }
    text::type_plain(words)
}

/// Every byte that is not a plain letter or a digit.
pub(crate) fn encode(text: &str) -> String { text.bytes().map(|byte| if byte.is_ascii_alphanumeric() || b"-._~".contains(&byte) { char::from(byte).to_string() } else { format!("%{byte:02X}") }).collect() }

fn session_link(folder: &str, words: &str) -> String {
    let prompt = if words.is_empty() { String::new() } else { format!("&q={}", encode(words)) };
    format!("claude://code/new?folder={}{prompt}", encode(folder))
}

fn folder_of(path: &str) -> Result<&Path, String> { Some(Path::new(path)).filter(|folder| folder.is_dir()).ok_or_else(|| format!("Nie ma takiego folderu: {path}")) }

/// Opens a new session in the application of Claude. It asks about the folder, and the user sends the prompt.
pub fn new_session(folder: &str, words: &str) -> Result<(), String> {
    folder_of(folder)?;
    shell::execute(&session_link(folder, words), "", None).map_err(|_| "Nie udało się otworzyć aplikacji Claude. Sprawdź, czy jest zainstalowana, albo wybierz terminal.".into())
}

/// One argument in quotes, as programs for Windows read it.
fn quoted(text: &str) -> String {
    let (mut out, mut slashes) = (String::from("\""), 0);
    for letter in text.chars() {
        if letter == '\\' { slashes += 1; continue; }
        out.push_str(&"\\".repeat(if letter == '"' { slashes * 2 + 1 } else { slashes }));
        slashes = 0;
        out.push(letter);
    }
    out + &"\\".repeat(slashes * 2) + "\""
}

/// Starts Claude Code in a new terminal. The prompt is sent at once.
pub fn new_session_in_terminal(program: &Path, folder: &str, words: &str) -> Result<(), String> {
    // A prompt must not become an option of the program.
    let prompt = if words.is_empty() { String::new() } else { quoted(&if words.starts_with('-') { format!(" {words}") } else { words.into() }) };
    shell::execute(&program.to_string_lossy(), &prompt, Some(folder_of(folder)?))
}

/// Whether the user looks at the session already.
pub fn session_in_front(process: Option<u32>, project: &str) -> bool {
    // SAFETY: a plain call.
    session_window(process, project).is_some_and(|window| window == unsafe { GetForegroundWindow() })
}

fn show(window: HWND) -> Result<(), String> { if bring(window) { Ok(()) } else { Err("Windows nie pozwolił pokazać okna tej sesji.".into()) } }

/// Puts a window in front of the others and tells whether it is there.
pub(crate) fn bring(window: HWND) -> bool {
    // SAFETY: plain calls. Those on a window that is gone fail. Windows lets a program show a window only after some input of its own, and an empty one is enough.
    unsafe {
        if IsIconic(window).as_bool() { let _ = ShowWindowAsync(window, SW_RESTORE); }
        SendInput(&[INPUT { r#type: INPUT_MOUSE, ..Default::default() }], size_of::<INPUT>() as i32);
        let _ = SetForegroundWindow(window);
        for _ in 0..15 {
            if GetForegroundWindow() == window { return true; }
            thread::sleep(Duration::from_millis(20));
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_prompt_keeps_its_letters() {
        assert_eq!(session_link(r"C:\a b", "zażółć & \"x\""), "claude://code/new?folder=C%3A%5Ca%20b&q=za%C5%BC%C3%B3%C5%82%C4%87%20%26%20%22x%22");
        assert_eq!(session_link("C:/x", ""), "claude://code/new?folder=C%3A%2Fx");
        assert_eq!([quoted("a b"), quoted(r#"say "hi""#), quoted(r"C:\x\"), quoted(r#"\""#)], [r#""a b""#, r#""say \"hi\"""#, r#""C:\x\\""#, r#""\\\"""#]);
        assert!(new_session(r"C:\no such folder", "").is_err() && new_session_in_terminal(Path::new("x"), r"C:\no such folder", "").is_err());
    }

    #[test]
    fn processes_are_told_apart() {
        let own = std::process::id();
        let from = started(own).unwrap();
        assert!(is_running(own, from) && !is_running(own, from + 1) && !is_running(0, 1));
        let all = processes();
        let chain = above(own, &all);
        assert!(!chain.is_empty() && !chain.contains(&own));
    }
}
