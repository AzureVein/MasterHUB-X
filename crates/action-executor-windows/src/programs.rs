//! Which program the user works with.

use std::collections::{BTreeSet, HashMap};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use windows::core::{BOOL, PWSTR};
use windows::Win32::Foundation::{CloseHandle, FILETIME, HWND, LPARAM, RECT};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows::Win32::System::Threading::{GetProcessTimes, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumChildWindows, EnumWindows, GetClassNameW, GetForegroundWindow, GetWindow, GetWindowLongW, GetWindowTextLengthW, GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, GWL_EXSTYLE, GW_OWNER, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
};

/// Parts of Windows that show up only for a moment on the way to another program: the taskbar, the list of windows, the Start menu.
const PASSING: [&str; 9] = [
    "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "XamlExplorerHostIslandWindow", "MultitaskingViewFrame", "TaskSwitcherWnd", "ForegroundStaging",
    "TopLevelWindowForOverflowXamlIsland", "NotifyIconOverflowWindow", "Windows.UI.Core.CoreWindow",
];
/// The desktop belongs to the same program as the windows of folders.
const DESKTOP: [&str; 2] = ["Progman", "WorkerW"];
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

pub(crate) fn title_of(window: HWND) -> String {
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

/// A window of a program, also of this one.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Window { pub id: isize, pub program: String, pub minimized: bool }

/// From the front to the back.
pub(crate) fn window_list() -> Vec<Window> {
    let mut windows = Vec::new();
    // SAFETY: the vector outlives the enumeration.
    let _ = unsafe { EnumWindows(Some(add), LPARAM(&mut windows as *mut _ as isize)) };
    windows.into_iter().filter(|window| is_program_window(*window) && !PASSING.contains(&class_of(*window).as_str())).filter_map(|window| {
        // SAFETY: a window that is gone only gives an empty answer.
        let minimized = unsafe { IsIconic(window) }.as_bool();
        let own = || Some(file_name(&process_file(process_of(window))?).to_string());
        Some(Window { id: window.0 as isize, program: program_of(window).or_else(own)?, minimized })
    }).collect()
}

/// From the front to the back.
pub(crate) fn windows_of_programs() -> Vec<HWND> {
    let mut windows = Vec::new();
    // SAFETY: the vector outlives the enumeration.
    let _ = unsafe { EnumWindows(Some(add), LPARAM(&mut windows as *mut _ as isize)) };
    windows.into_iter().filter(|window| is_program_window(*window)).collect()
}

/// Whether a running file belongs to the wanted one, both in lower case. Two versions of a program have the same name in different folders,
/// and some programs keep the real file deeper than the one that starts them. Files of Windows start programs that are kept elsewhere.
fn is_same(running: &str, wanted: &str, system: &str) -> bool {
    let (Some(end), name) = (wanted.rfind('\\'), file_name(wanted)) else { return file_name(running) == wanted };
    file_name(running) == name && (running.starts_with(&wanted[..=end]) || wanted.starts_with(system))
}

/// Windows of a program from the front to the back. The program is given as `installed::program_file` tells.
pub(crate) fn windows_of(wanted: &str) -> Vec<HWND> {
    let system = format!("{}\\", std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into())).to_lowercase();
    // Only the name of a program inside the frame is known.
    windows_with(|file| if file.contains('\\') { is_same(file, wanted, &system) } else { file == file_name(wanted) })
}

/// The same for programs whose files, in lower case, are the wanted ones.
pub(crate) fn windows_with(wanted: impl Fn(&str) -> bool) -> Vec<HWND> {
    windows_of_programs().into_iter().filter(|window| {
        let class = class_of(*window);
        !PASSING.contains(&class.as_str()) && !DESKTOP.contains(&class.as_str()) && can_be_shown(*window)
    }).filter(|window| {
        let Some(file) = process_file(process_of(*window)) else { return false };
        let file = if file_name(&file) == STORE_FRAME { program_of(*window).unwrap_or_default() } else { file };
        wanted(&file)
    }).collect()
}

/// Some programs keep an empty window, or one that is never meant to be used.
pub(crate) fn can_be_shown(window: HWND) -> bool {
    let mut area = RECT::default();
    // SAFETY: a valid place for the area; a window that is gone only gives empty answers.
    unsafe {
        GetWindowLongW(window, GWL_EXSTYLE) as u32 & WS_EX_NOACTIVATE.0 == 0
            && (IsIconic(window).as_bool() || GetWindowRect(window, &mut area).is_ok() && area.right > area.left && area.bottom > area.top)
    }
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

pub(crate) fn is_own(window: HWND) -> bool { process_of(window) == std::process::id() }

/// The desktop, the taskbar and the like, which nobody moves.
pub(crate) fn is_part_of_windows(window: HWND) -> bool { let class = class_of(window); PASSING.contains(&class.as_str()) || DESKTOP.contains(&class.as_str()) }

/// Full path of the program of a window. Only the name of a program from the Microsoft Store is known.
pub(crate) fn owner_path(window: HWND) -> Option<String> {
    let file = process_file(process_of(window))?;
    if file_name(&file) == STORE_FRAME { program_of(window) } else { Some(file) }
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

pub(crate) fn program_of(window: HWND) -> Option<String> {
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

/// Shows the pages of programs such as WhatsApp or Teams, and also plays and records for them.
const PAGE_PROCESS: &str = "msedgewebview2.exe";

/// Like `process_file`, but a process that only shows the pages of another program gives the file of that program.
pub(crate) fn owner_file(process: u32) -> Option<String> {
    // A moving fader asks many times a second.
    const REMEMBERED: Duration = Duration::from_secs(5);
    static OWNERS: Mutex<Option<HashMap<u32, (Instant, String)>>> = Mutex::new(None);
    let file = process_file(process)?;
    if file_name(&file) != PAGE_PROCESS { return Some(file); }
    let mut owners = OWNERS.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let owners = owners.get_or_insert_default();
    owners.retain(|_, (at, _)| at.elapsed() < REMEMBERED);
    if let Some((_, owner)) = owners.get(&process) { return Some(owner.clone()); }
    let owner = find_owner(process).unwrap_or(file);
    owners.insert(process, (Instant::now(), owner.clone()));
    Some(owner)
}

fn find_owner(mut process: u32) -> Option<String> {
    const DEEPEST: usize = 8;
    let parents = parents()?;
    for _ in 0..DEEPEST {
        let parent = *parents.get(&process)?;
        // Windows gives the number of a process that has ended to a new one.
        if started(parent)? > started(process)? { return None; }
        let file = process_file(parent)?;
        if file_name(&file) != PAGE_PROCESS { return Some(file); }
        process = parent;
    }
    None
}

fn parents() -> Option<HashMap<u32, u32>> {
    let mut parents = HashMap::new();
    let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
    // SAFETY: as in `running_programs`.
    unsafe {
        let list = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
        let mut found = Process32FirstW(list, &mut entry).is_ok();
        while found {
            parents.insert(entry.th32ProcessID, entry.th32ParentProcessID);
            found = Process32NextW(list, &mut entry).is_ok();
        }
        let _ = CloseHandle(list);
    }
    Some(parents)
}

fn started(process: u32) -> Option<u64> {
    let [mut start, mut end, mut kernel, mut user] = [FILETIME::default(); 4];
    // SAFETY: valid places for the times, and the handle is closed.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process).ok()?;
        let result = GetProcessTimes(handle, &mut start, &mut end, &mut kernel, &mut user);
        let _ = CloseHandle(handle);
        result.ok()?;
    }
    Some(u64::from(start.dwHighDateTime) << 32 | u64::from(start.dwLowDateTime))
}

/// Titles of all windows of a program, given by its file name in lower case.
pub(crate) fn titles_of(program: &str) -> Vec<String> {
    let mut windows = Vec::new();
    // SAFETY: the vector outlives the enumeration.
    let _ = unsafe { EnumWindows(Some(add), LPARAM(&mut windows as *mut _ as isize)) };
    windows.into_iter().filter(|window| is_program_window(*window) && program_of(*window).as_deref() == Some(program)).map(title_of).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_running_program_is_told_from_another_version() {
        let same = |running, wanted| is_same(running, wanted, r"c:\windows\");
        assert!(same(r"c:\apps\chat\app-1.0\chat.exe", r"c:\apps\chat\chat.exe") && same(r"d:\x\notepad.exe", "notepad.exe"));
        assert!(same(r"c:\program files\windowsapps\notepad\notepad.exe", r"c:\windows\system32\notepad.exe"));
        assert!(!same(r"c:\photo 2025\photo.exe", r"c:\photo 2024\photo.exe") && !same(r"c:\apps\chat\update.exe", r"c:\apps\chat\chat.exe"));
    }

    #[test]
    #[ignore = "prints the programs that show pages on this computer"]
    fn owners_of_pages() {
        let mut owners: Vec<_> = parents().unwrap().into_keys().filter(|process| process_file(*process).is_some_and(|file| file_name(&file) == PAGE_PROCESS)).filter_map(owner_file).map(|file| file_name(&file).to_string()).collect();
        owners.sort();
        owners.dedup();
        println!("{owners:?}");
    }

    #[test]
    fn a_process_that_is_not_a_page_owns_itself() {
        let own = std::process::id();
        assert_eq!(owner_file(own), process_file(own));
        assert!(started(own).unwrap() >= started(*parents().unwrap().get(&own).unwrap()).unwrap());
    }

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
