//! Which program the user works with.

use std::collections::BTreeSet;
use windows::core::{BOOL, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumChildWindows, EnumWindows, GetClassNameW, GetForegroundWindow, GetWindow, GetWindowLongW, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible, GWL_EXSTYLE, GW_OWNER, WS_EX_TOOLWINDOW,
};

/// Parts of Windows that show up only for a moment on the way to another program: the taskbar, the list of windows, the Start menu.
const PASSING: [&str; 9] = [
    "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "XamlExplorerHostIslandWindow", "MultitaskingViewFrame", "TaskSwitcherWnd", "ForegroundStaging",
    "TopLevelWindowForOverflowXamlIsland", "NotifyIconOverflowWindow", "Windows.UI.Core.CoreWindow",
];
/// Shows the windows of the programs from the Microsoft Store.
const STORE_FRAME: &str = "applicationframehost.exe";

/// What is in front of the user.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Front {
    /// File name in lower case.
    Program(String),
    /// This application.
    Own,
    /// Nothing, a part of Windows shown for a moment, or a program that cannot be checked.
    Other,
}

pub fn front() -> Front { front_and_title().0 }

/// The title is empty for everything but a program.
pub fn front_and_title() -> (Front, String) {
    // SAFETY: a plain call.
    let window = unsafe { GetForegroundWindow() };
    let front = front_of(window);
    let title = if matches!(front, Front::Program(_)) { title_of(window) } else { String::new() };
    (front, title)
}

fn title_of(window: HWND) -> String {
    let mut title = [0u16; 512];
    // SAFETY: the buffer is valid for the call. Windows keeps the titles of other programs, so one that hangs does not block this.
    let length = unsafe { GetWindowTextW(window, &mut title) };
    String::from_utf16_lossy(&title[..length.max(0) as usize])
}

fn front_of(window: HWND) -> Front {
    if window.is_invalid() || PASSING.contains(&class_of(window).as_str()) { return Front::Other; }
    if process_of(window) == std::process::id() { return Front::Own; }
    program_of(window).map_or(Front::Other, Front::Program)
}

/// File names of the programs that have a window now.
pub fn open_programs() -> Vec<String> {
    let mut windows = Vec::new();
    // SAFETY: the vector outlives the enumeration.
    let _ = unsafe { EnumWindows(Some(add), LPARAM(&mut windows as *mut _ as isize)) };
    let mut names: Vec<String> = windows.into_iter().filter(|window| is_program_window(*window)).filter_map(program_of).collect();
    names.sort();
    names.dedup();
    names
}

/// File names of everything that runs now, also without a window. `None` when Windows did not tell.
pub fn running_programs() -> Option<BTreeSet<String>> {
    let mut names = BTreeSet::new();
    let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
    // SAFETY: the entry has the right size and outlives the calls, and the handle is closed.
    unsafe {
        let list = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
        let mut found = Process32FirstW(list, &mut entry).is_ok();
        while found {
            let length = entry.szExeFile.iter().position(|unit| *unit == 0).unwrap_or(entry.szExeFile.len());
            names.insert(String::from_utf16_lossy(&entry.szExeFile[..length]).to_lowercase());
            found = Process32NextW(list, &mut entry).is_ok();
        }
        let _ = CloseHandle(list);
    }
    (!names.is_empty()).then_some(names)
}

/// Full path of a running program with this file name in lower case.
pub fn path_of(name: &str) -> Option<String> {
    let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
    // SAFETY: as in `running_programs`.
    unsafe {
        let list = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
        let mut found = Process32FirstW(list, &mut entry).is_ok();
        let mut path = None;
        while found && path.is_none() {
            let length = entry.szExeFile.iter().position(|unit| *unit == 0).unwrap_or(entry.szExeFile.len());
            if String::from_utf16_lossy(&entry.szExeFile[..length]).to_lowercase() == name { path = process_file(entry.th32ProcessID); }
            found = Process32NextW(list, &mut entry).is_ok();
        }
        let _ = CloseHandle(list);
        path
    }
}

unsafe extern "system" fn add(window: HWND, list: LPARAM) -> BOOL {
    // SAFETY: `list` is the vector given to the enumeration.
    unsafe { (*(list.0 as *mut Vec<HWND>)).push(window) };
    true.into()
}

fn is_program_window(window: HWND) -> bool {
    let mut cloaked = 0u32;
    // SAFETY: a window that is gone only gives empty answers.
    unsafe {
        let _ = DwmGetWindowAttribute(window, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut _, size_of::<u32>() as u32);
        IsWindowVisible(window).as_bool() && cloaked == 0 && GetWindowTextLengthW(window) > 0
            && GetWindow(window, GW_OWNER).is_err() && GetWindowLongW(window, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 == 0
    }
}

fn class_of(window: HWND) -> String {
    let mut name = [0u16; 128];
    // SAFETY: the buffer is valid for the call.
    let length = unsafe { GetClassNameW(window, &mut name) };
    String::from_utf16_lossy(&name[..length.max(0) as usize])
}

fn process_of(window: HWND) -> u32 {
    let mut process = 0;
    // SAFETY: a valid place for the id.
    unsafe { GetWindowThreadProcessId(window, Some(&mut process)) };
    process
}

fn program_of(window: HWND) -> Option<String> {
    let process = process_of(window);
    if process == std::process::id() { return None; }
    let name = file_name(&process_file(process)?).to_string();
    if name != STORE_FRAME { return Some(name); }
    let mut children = Vec::new();
    // SAFETY: the vector outlives the enumeration.
    let _ = unsafe { EnumChildWindows(Some(window), Some(add), LPARAM(&mut children as *mut _ as isize)) };
    let inner = children.into_iter().map(process_of).find(|child| *child != process)?;
    Some(file_name(&process_file(inner)?).to_string())
}

pub fn file_name(path: &str) -> &str { path.rsplit('\\').next().unwrap_or(path) }

/// Full path in lower case.
pub fn process_file(process: u32) -> Option<String> {
    if process == 0 { return None; }
    let mut buffer = [0u16; 1024];
    let mut length = buffer.len() as u32;
    // SAFETY: the buffer and its length match, and the handle is closed.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process).ok()?;
        let result = QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, PWSTR(buffer.as_mut_ptr()), &mut length);
        let _ = CloseHandle(handle);
        result.ok()?;
    }
    Some(String::from_utf16_lossy(&buffer[..length as usize]).to_lowercase())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_file_of_a_process() {
        let own = process_file(std::process::id()).unwrap();
        assert!(own.ends_with(".exe"), "{own}");
        assert_eq!(process_file(0), None);
    }

    #[test]
    fn this_program_is_running() {
        let own = process_file(std::process::id()).unwrap();
        let running = running_programs().unwrap();
        assert!(running.contains(file_name(&own)) && !running.contains("no-such-program.exe"));
    }

    #[test]
    fn lists_programs_by_file_name() {
        for name in open_programs() { assert!(!name.contains('\\') && name == name.to_lowercase(), "{name}"); }
    }
}
