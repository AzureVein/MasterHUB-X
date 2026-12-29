use crate::{claude, games, installed, programs};
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use windows::core::{w, HSTRING, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE};
use windows::Win32::System::Environment::ExpandEnvironmentStringsW;
use windows::Win32::System::Threading::{CreateProcessW, CREATE_NEW_CONSOLE, CREATE_UNICODE_ENVIRONMENT, PROCESS_INFORMATION, STARTUPINFOW};
use windows::Win32::UI::Input::KeyboardAndMouse::IsWindowEnabled;
use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SHELLEXECUTEINFOW};
use windows::Win32::UI::WindowsAndMessaging::{GetAncestor, GetForegroundWindow, IsIconic, ShowWindowAsync, GA_ROOTOWNER, SW_MINIMIZE, SW_SHOWNORMAL};

/// The variable with the command line of a batch file.
const BATCH: &str = "MASTERHUBX_BATCH";

/// Opens a program, a shortcut, a file or a web address, as a double click would.
pub fn open(target: &str, arguments: &str) -> Result<(), String> {
    let path = Path::new(target);
    if path.is_absolute() && !path.exists() { return Err(format!("Nie ma takiego pliku: {target}")); }
    if path.is_absolute() && path.extension().is_some_and(|kind| kind.eq_ignore_ascii_case("bat") || kind.eq_ignore_ascii_case("cmd")) {
        return in_console(path, &format!("cmd.exe /c %{BATCH}:~0%"), Some(format!("\"{target}\" {}", expanded(arguments)).trim_end()));
    }
    // Some programs, OBS among them, start only from their own folder.
    execute(target, arguments, path.parent().filter(|folder| folder.is_absolute()))
}

/// Goes to the window of a program that already runs. One that has no window, also one that hides next to the clock, is opened.
/// With `again`, a program that is already in front shows its next window, or puts its only one away.
pub fn show_or_open(target: &str, arguments: &str, again: bool) -> Result<(), String> {
    let windows = installed::program_file(target, arguments).map(|file| programs::windows_of(&file)).unwrap_or_default();
    if windows.is_empty() { open(target, arguments) } else { show(&windows, again) }
}

/// Goes to a game that already runs, or starts it. A game has only one window worth showing, so another press never hides it.
pub fn show_or_start_game(start: &str) -> Result<(), String> {
    let windows = games::find(start).map(|game| programs::windows_with(|file| games::is_part(&game, file))).unwrap_or_default();
    if !windows.is_empty() { return show(&windows, false); }
    if Path::new(start).is_absolute() || !start.contains("://") { return open(start, ""); }
    execute(start, "", None).map_err(|error| if error.is_empty() { "Nie udało się uruchomić gry. Sprawdź, czy jej sklep jest zainstalowany.".into() } else { error })
}

fn show(windows: &[HWND], again: bool) -> Result<(), String> {
    let nearest = windows[0];
    // SAFETY: plain calls. A dialog counts as the window that it belongs to.
    let front = unsafe { GetAncestor(GetForegroundWindow(), GA_ROOTOWNER) };
    // A window that has just been put away stays in front for a moment.
    // SAFETY: a plain call.
    let in_front = again && windows.contains(&front) && !unsafe { IsIconic(front) }.as_bool();
    let shown = match following(&windows.iter().map(|window| window.0 as isize).collect::<Vec<_>>(), front.0 as isize) {
        _ if !in_front => nearest,
        Some(next) => HWND(next as *mut _),
        None => return put_away(front),
    };
    if claude::bring(shown) { Ok(()) } else { Err("Windows nie pozwolił pokazać okna tego programu.".into()) }
}

/// The window after the current one. The order does not change when windows go to the front, so each of them gets its turn. `None` for the only one.
pub(crate) fn following(windows: &[isize], current: isize) -> Option<isize> {
    let others = || windows.iter().copied().filter(|window| *window != current);
    others().filter(|window| *window > current).min().or_else(|| others().min())
}

fn put_away(window: HWND) -> Result<(), String> {
    // SAFETY: plain calls. Those on a window that is gone fail.
    unsafe {
        // An open dialog waits for an answer, and it would disappear together with the window.
        if !IsWindowEnabled(window).as_bool() { return Ok(()); }
        let _ = ShowWindowAsync(window, SW_MINIMIZE);
        for _ in 0..15 {
            if IsIconic(window).as_bool() { return Ok(()); }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
    }
    Err("Windows nie pozwolił schować okna tego programu.".into())
}

/// The text with values in place of names such as `%USERNAME%`.
fn expanded(text: &str) -> String {
    let text = HSTRING::from(text);
    // SAFETY: the second call writes only into `letters`, which has the size that the first one asked for.
    unsafe {
        let mut letters = vec![0u16; ExpandEnvironmentStringsW(&text, None) as usize];
        let length = ExpandEnvironmentStringsW(&text, Some(&mut letters)) as usize;
        String::from_utf16_lossy(&letters[..length.min(letters.len()).saturating_sub(1)])
    }
}

/// Starts a script in the folder of its file. Windows Terminal loses a script that starts while its last window is closing,
/// and Windows reports a success, so the script gets a console window of its own.
/// `batch` is for `cmd`. The console changes quotes in its arguments, so it goes through a variable. The console also replaces
/// plain variables, but it does not know `:~0`, which means the whole value.
fn in_console(script: &Path, command: &str, batch: Option<&str>) -> Result<(), String> {
    let windows = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
    let console = HSTRING::from(format!(r"{windows}\System32\conhost.exe"));
    let mut line: Vec<u16> = format!("conhost.exe {command}\0").encode_utf16().collect();
    let folder = script.parent().map(|folder| HSTRING::from(folder.as_os_str()));
    let mut variables: Vec<u16> = Vec::new();
    for (name, value) in std::env::vars_os().chain(batch.map(|batch| (BATCH.into(), batch.into()))) {
        variables.extend(name.encode_wide().chain([u16::from(b'=')]).chain(value.encode_wide()).chain([0]));
    }
    variables.push(0);
    let start = STARTUPINFOW { cb: size_of::<STARTUPINFOW>() as u32, ..Default::default() };
    let mut process = PROCESS_INFORMATION::default();
    // SAFETY: all buffers outlive the call, the list of variables ends with an empty one, and both handles are closed once.
    unsafe {
        CreateProcessW(&console, Some(PWSTR(line.as_mut_ptr())), None, None, false, CREATE_UNICODE_ENVIRONMENT | CREATE_NEW_CONSOLE, Some(variables.as_ptr().cast()), folder.as_ref().map_or(PCWSTR::null(), |folder| PCWSTR(folder.as_ptr())), &start, &mut process)
            .map_err(|error| format!("Nie udało się uruchomić skryptu: {error}"))?;
        let _ = CloseHandle(process.hThread);
        let _ = CloseHandle(process.hProcess);
    }
    Ok(())
}

pub(crate) fn execute(target: &str, arguments: &str, folder: Option<&Path>) -> Result<(), String> {
    let folder = folder.map(|folder| HSTRING::from(folder.as_os_str()));
    let (file, parameters) = (HSTRING::from(target), HSTRING::from(arguments));

    let mut info = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        // The thread ends right after the call, so the program has to be started before it returns.
        fMask: SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI,
        lpVerb: w!("open"),
        lpFile: PCWSTR(file.as_ptr()),
        lpParameters: PCWSTR(parameters.as_ptr()),
        lpDirectory: folder.as_ref().map_or(PCWSTR::null(), |folder| PCWSTR(folder.as_ptr())),
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };
    // SAFETY: the strings outlive the call; COM is initialized only for this call on this thread.
    let code = unsafe {
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        // The reason of a failure is in `hInstApp`.
        let _ = ShellExecuteExW(&mut info);
        if com.is_ok() { CoUninitialize(); }
        info.hInstApp.0 as usize
    };
    match code {
        33.. => Ok(()),
        2 | 3 => Err(format!("Nie znaleziono: {target}")),
        5 => Err(format!("Windows nie pozwolił otworzyć: {target}")),
        31 => Err(format!("Żaden program nie otwiera takich plików: {target}")),
        code => Err(format!("Nie udało się otworzyć: {target} (kod {code})")),
    }
}

pub fn open_folder(path: &str) -> Result<(), String> {
    if !Path::new(path).is_dir() { return Err(format!("Nie ma takiego folderu: {path}")); }
    open(path, "")
}

/// RemoteSigned applies to this one process: own scripts run, unsigned downloaded ones do not.
pub fn run_powershell(path: &str) -> Result<(), String> {
    let script = Path::new(path);
    if !script.is_file() { return Err(format!("Nie ma takiego pliku: {path}")); }
    in_console(script, &format!("powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File \"{path}\""), None)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Folder names with spaces and signs that `cmd` treats in a special way.
    #[test]
    fn scripts_run_in_their_folder_with_their_arguments() {
        let folder = std::env::temp_dir().join(format!("masterhub x & (test) {}", std::process::id()));
        std::fs::create_dir(&folder).unwrap();
        std::fs::write(folder.join("a b.bat"), "@echo \"%~1-%~2-%~3\">bat.txt\r\n").unwrap();
        std::fs::write(folder.join("c d.ps1"), "'ok' | Set-Content ps.txt\r\n").unwrap();
        open(folder.join("a b.bat").to_str().unwrap(), "\"x & y\" z %OS%").unwrap();
        run_powershell(folder.join("c d.ps1").to_str().unwrap()).unwrap();
        let read = |name: &str| {
            for _ in 0..200 {
                if let Some(text) = std::fs::read_to_string(folder.join(name)).ok().filter(|text| text.ends_with('\n')) { return text.trim().to_string(); }
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            String::new()
        };
        let results = (read("bat.txt"), read("ps.txt"));
        // The console leaves the folder a moment after the script has ended.
        for _ in 0..40 { if std::fs::remove_dir_all(&folder).is_ok() { break; } std::thread::sleep(std::time::Duration::from_millis(50)); }
        assert_eq!(results, ("\"x & y-z-Windows_NT\"".into(), "ok".into()));
    }

    #[test]
    fn every_window_of_a_program_gets_its_turn() {
        assert_eq!(following(&[7], 7), None);
        let mut windows = [30, 10, 20];
        let mut current = 30;
        let seen = [(); 4].map(|()| { current = following(&windows, current).unwrap(); windows.sort_by_key(|window| *window != current); current });
        assert_eq!(seen, [10, 20, 30, 10]);
    }

    #[test]
    fn missing_files_are_reported_without_starting_anything() {
        assert!(open(r"C:\brak\takiego\programu.exe", "").unwrap_err().contains("Nie ma takiego pliku"));
        assert!(open_folder(r"C:\brak\takiego").unwrap_err().contains("Nie ma takiego folderu"));
        assert!(run_powershell(r"C:\brak\skryptu.ps1").unwrap_err().contains("Nie ma takiego pliku"));
    }
}
