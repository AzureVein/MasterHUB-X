//! Which program the user works with.

use windows::core::{BOOL, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumChildWindows, EnumWindows, GetClassNameW, GetForegroundWindow, GetWindow, GetWindowLongW, GetWindowTextLengthW, GetWindowThreadProcessId, IsWindowVisible, GWL_EXSTYLE, GW_OWNER, WS_EX_TOOLWINDOW,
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

pub fn front() -> Front {
    // SAFETY: a plain call.
    let window = unsafe { GetForegroundWindow() };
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
    fn lists_programs_by_file_name() {
        for name in open_programs() { assert!(!name.contains('\\') && name == name.to_lowercase(), "{name}"); }
    }
}
