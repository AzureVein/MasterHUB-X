use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;
use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE};
use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SHELLEXECUTEINFOW};
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

/// Opens a program, a shortcut, a file or a web address, as a double click would.
pub fn open(target: &str, arguments: &str) -> Result<(), String> {
    let path = Path::new(target);
    if path.is_absolute() && !path.exists() { return Err(format!("Nie ma takiego pliku: {target}")); }
    // Some programs, OBS among them, start only from their own folder.
    let folder = path.parent().filter(|folder| folder.is_absolute()).map(|folder| HSTRING::from(folder.as_os_str()));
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
    const CREATE_NEW_CONSOLE: u32 = 0x10;
    let path = Path::new(path);
    if !path.is_file() { return Err(format!("Nie ma takiego pliku: {}", path.display())); }
    let mut command = Command::new("powershell.exe");
    command.args(["-NoProfile", "-ExecutionPolicy", "RemoteSigned", "-File"]).arg(path).creation_flags(CREATE_NEW_CONSOLE);
    if let Some(folder) = path.parent().filter(|folder| folder.is_dir()) { command.current_dir(folder); }
    command.spawn().map(|_| ()).map_err(|error| format!("Nie udało się uruchomić skryptu: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_files_are_reported_without_starting_anything() {
        assert!(open(r"C:\brak\takiego\programu.exe", "").unwrap_err().contains("Nie ma takiego pliku"));
        assert!(open_folder(r"C:\brak\takiego").unwrap_err().contains("Nie ma takiego folderu"));
        assert!(run_powershell(r"C:\brak\skryptu.ps1").unwrap_err().contains("Nie ma takiego pliku"));
    }
}
