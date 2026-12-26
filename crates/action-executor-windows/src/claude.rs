//! Processes and windows of Claude Code.

use crate::programs::{title_of, windows_of_programs};
use std::collections::HashMap;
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

/// The process of Claude Code that has started this one, and when it began. Installed with npm it runs as Node.
pub fn claude_process() -> Option<(u32, u64)> {
    let all = processes();
    let id = above(std::process::id(), &all).into_iter().find(|id| { let name = &all[id].1; name.starts_with("claude") || name == "node.exe" })?;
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
pub fn show_session(process: Option<u32>, project: &str) -> Result<(), String> { bring(session_window(process, project).ok_or("Nie znaleziono okna tej sesji.")?) }

/// Whether the user looks at the session already.
pub fn session_in_front(process: Option<u32>, project: &str) -> bool {
    // SAFETY: a plain call.
    session_window(process, project).is_some_and(|window| window == unsafe { GetForegroundWindow() })
}

fn bring(window: HWND) -> Result<(), String> {
    // SAFETY: plain calls. Those on a window that is gone fail. Windows lets a program show a window only after some input of its own, and an empty one is enough.
    unsafe {
        if IsIconic(window).as_bool() { let _ = ShowWindowAsync(window, SW_RESTORE); }
        SendInput(&[INPUT { r#type: INPUT_MOUSE, ..Default::default() }], size_of::<INPUT>() as i32);
        let _ = SetForegroundWindow(window);
        for _ in 0..15 {
            if GetForegroundWindow() == window { return Ok(()); }
            thread::sleep(Duration::from_millis(20));
        }
    }
    Err("Windows nie pozwolił pokazać okna tej sesji.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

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
