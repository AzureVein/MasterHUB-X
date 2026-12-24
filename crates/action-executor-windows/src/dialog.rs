use windows::core::{w, Interface, Result as WinResult, HSTRING, PCWSTR};
use windows::Win32::Foundation::{ERROR_CANCELLED, HWND};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
use windows::Win32::UI::Shell::{FileOpenDialog, FileSaveDialog, IFileDialog, IFileOpenDialog, IFileSaveDialog, FOS_FORCEFILESYSTEM, FOS_NODEREFERENCELINKS, FOS_PICKFOLDERS, SIGDN_FILESYSPATH};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PickKind { Program, Script, Sound, Folder, OpenProfiles, SaveProfiles }

/// Shows the system file dialog above the `owner` window. `None` means that the user cancelled.
/// `files` and `all_files` name the two entries of the file type list. `name` is proposed for a new file.
pub fn pick(kind: PickKind, files: String, all_files: String, name: String, owner: isize) -> Result<Option<String>, String> {
    // The dialog needs a single-threaded COM apartment, which a shared thread may not have.
    std::thread::spawn(move || {
        // SAFETY: COM is initialized and released on this thread only.
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
            let result = show(kind, &HSTRING::from(files), &HSTRING::from(all_files), &HSTRING::from(allowed_name(&name)), HWND(owner as *mut _));
            CoUninitialize();
            result
        }
    }).join().map_err(|_| "Okno wyboru zakończyło się błędem.".to_string())?
        .map_err(|error| format!("Nie udało się otworzyć okna wyboru: {error}"))
}

/// Without the characters that Windows does not allow in a name.
fn allowed_name(name: &str) -> String { name.chars().map(|letter| if letter.is_control() || r#"<>:"/\|?*"#.contains(letter) { '_' } else { letter }).collect() }

unsafe fn show(kind: PickKind, files: &HSTRING, all_files: &HSTRING, new_name: &HSTRING, owner: HWND) -> WinResult<Option<String>> {
    let dialog: IFileDialog = if kind == PickKind::SaveProfiles {
        CoCreateInstance::<_, IFileSaveDialog>(&FileSaveDialog, None, CLSCTX_INPROC_SERVER)?.cast()?
    } else {
        CoCreateInstance::<_, IFileOpenDialog>(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?.cast()?
    };
    let all = COMDLG_FILTERSPEC { pszName: PCWSTR(all_files.as_ptr()), pszSpec: w!("*.*") };
    // A shortcut is kept as it is, because it may carry its own arguments.
    let mut options = dialog.GetOptions()? | FOS_FORCEFILESYSTEM | FOS_NODEREFERENCELINKS;
    match kind {
        PickKind::Program => dialog.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: PCWSTR(files.as_ptr()), pszSpec: w!("*.exe;*.lnk;*.url") }, all])?,
        PickKind::Script => dialog.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: PCWSTR(files.as_ptr()), pszSpec: w!("*.ps1;*.bat;*.cmd;*.py;*.ahk") }, all])?,
        PickKind::Sound => dialog.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: PCWSTR(files.as_ptr()), pszSpec: w!("*.mp3;*.wav;*.m4a;*.aac;*.wma;*.flac;*.ogg;*.opus") }, all])?,
        PickKind::Folder => options |= FOS_PICKFOLDERS,
        // The other one is exported by the original program.
        PickKind::OpenProfiles => dialog.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: PCWSTR(files.as_ptr()), pszSpec: w!("*.json;*.mhz") }])?,
        PickKind::SaveProfiles => {
            dialog.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: PCWSTR(files.as_ptr()), pszSpec: w!("*.json") }])?;
            dialog.SetDefaultExtension(w!("json"))?;
            dialog.SetFileName(new_name)?;
        }
    }
    dialog.SetOptions(options)?;
    if let Err(error) = dialog.Show(Some(owner)) {
        return if error.code() == ERROR_CANCELLED.to_hresult() { Ok(None) } else { Err(error) };
    }
    let name = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
    let path = name.to_string().unwrap_or_default();
    CoTaskMemFree(Some(name.0 as *const _));
    Ok((!path.is_empty()).then_some(path))
}
