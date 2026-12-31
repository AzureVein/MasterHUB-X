//! The edition from the Microsoft Store. Windows keeps such a program in a package of its own: it installs and updates the package itself, gives the program
//! a private copy of the folder for application data, and starts it at sign-in in its own way.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use windows::core::{w, Result as Win, PWSTR};
use windows::ApplicationModel::Activation::ActivationKind;
use windows::ApplicationModel::{AppInstance, StartupTask, StartupTaskState};
use windows::Win32::Foundation::ERROR_SUCCESS;
use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFamilyName;

/// The same as in `src-tauri/msix/AppxManifest.xml`.
const START: windows::core::PCWSTR = w!("MasterHubXStart");
const START_OFF: &str = "Start z Windows jest wyłączony w Menedżerze zadań. Włącz go tam w zakładce Aplikacje autostartu.";
const START_KEPT: &str = "Start z Windows jest ustawiony przez administratora tego komputera.";

/// The name of the package without its version. `None` for the edition with its own installer.
fn family() -> Option<&'static str> {
    static FAMILY: OnceLock<Option<String>> = OnceLock::new();
    FAMILY.get_or_init(|| {
        let mut name = [0u16; 256];
        let mut length = name.len() as u32;
        // SAFETY: the buffer has the length that the call gets, together with the zero at the end.
        let code = unsafe { GetCurrentPackageFamilyName(&mut length, Some(PWSTR(name.as_mut_ptr()))) };
        (code == ERROR_SUCCESS).then(|| String::from_utf16_lossy(&name[..(length as usize).saturating_sub(1)]))
    }).as_deref()
}

pub fn is_from_store() -> bool { family().is_some() }

/// Where the private copy of a file in the folder for application data really lies.
fn private_copy(path: &Path, roaming: &Path, local: &Path, family: &str) -> Option<PathBuf> {
    let cache = local.join("Packages").join(family).join("LocalCache");
    path.strip_prefix(roaming).map(|rest| cache.join("Roaming").join(rest)).or_else(|_| path.strip_prefix(local).map(|rest| cache.join("Local").join(rest))).ok()
}

/// The path under which other programs, such as the Explorer, find a file of this application.
pub fn path_for_others(path: PathBuf) -> PathBuf {
    let folder = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let (Some(family), Some(roaming), Some(local)) = (family(), folder("APPDATA"), folder("LOCALAPPDATA")) else { return path };
    private_copy(&path, &roaming, &local, family).filter(|copy| copy.exists()).unwrap_or(path)
}

/// The path under which other programs can start this one. That of the package has the version in it, so the settings of other programs would lose it after an update.
pub fn program_for_others() -> std::io::Result<PathBuf> {
    let program = std::env::current_exe()?;
    let (Some(family), Some(local), Some(name)) = (family(), std::env::var_os("LOCALAPPDATA"), program.file_name()) else { return Ok(program) };
    // Two editions may have the same short name, but not in this folder.
    let alias = PathBuf::from(local).join(r"Microsoft\WindowsApps").join(family).join(name);
    // The file is a link that only Windows can follow, so it does not look like a usual one.
    Ok(if alias.symlink_metadata().is_ok() { alias } else { program })
}

/// Whether Windows started this process at sign-in.
pub fn started_at_sign_in() -> bool {
    static STARTED: OnceLock<bool> = OnceLock::new();
    *STARTED.get_or_init(|| is_from_store() && AppInstance::GetActivatedEventArgs().and_then(|start| start.Kind()).is_ok_and(|kind| kind == ActivationKind::StartupTask))
}

fn start() -> Win<StartupTask> { crate::init_thread(); StartupTask::GetAsync(&unsafe { START.to_hstring() })?.join() }

fn is_on(state: StartupTaskState) -> bool { state == StartupTaskState::Enabled || state == StartupTaskState::EnabledByPolicy }

pub fn starts_at_sign_in() -> bool { start().and_then(|start| start.State()).is_ok_and(is_on) }

/// The user can turn the start off in the Task Manager, and then only the user can turn it on again.
pub fn set_start_at_sign_in(on: bool) -> Result<(), String> {
    let change = || -> Win<StartupTaskState> {
        let start = start()?;
        if on { return start.RequestEnableAsync()?.join(); }
        start.Disable()?;
        start.State()
    };
    match change().map_err(|error| error.message())? {
        state if is_on(state) == on => Ok(()),
        StartupTaskState::DisabledByUser => Err(START_OFF.into()),
        _ => Err(START_KEPT.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn others_find_files_in_the_private_copy() {
        let (roaming, local) = (Path::new(r"C:\Users\Anna\AppData\Roaming"), Path::new(r"C:\Users\Anna\AppData\Local"));
        let copy = |path: &str| private_copy(Path::new(path), roaming, local, "Name_id");
        assert_eq!(copy(r"C:\Users\Anna\AppData\Roaming\app\logs"), Some(r"C:\Users\Anna\AppData\Local\Packages\Name_id\LocalCache\Roaming\app\logs".into()));
        assert_eq!(copy(r"C:\Users\Anna\AppData\Local\app"), Some(r"C:\Users\Anna\AppData\Local\Packages\Name_id\LocalCache\Local\app".into()));
        assert_eq!(copy(r"C:\Users\Anna\Documents\a.txt"), None);
    }

    #[test]
    fn a_program_outside_a_package_stays_as_it_was() {
        assert!(!is_from_store() && !started_at_sign_in());
        assert_eq!(path_for_others(PathBuf::from(r"C:\a")), PathBuf::from(r"C:\a"));
        assert_eq!(program_for_others().unwrap(), std::env::current_exe().unwrap());
    }
}
