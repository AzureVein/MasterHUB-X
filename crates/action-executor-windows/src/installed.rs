//! Programs of the Start menu, also those from the Microsoft Store, and their icons.
//!
//! Windows keeps both kinds in one virtual folder, so shortcuts are not searched on the disk.

use crate::programs;
use std::path::Path;
use std::sync::{Mutex, PoisonError};
use windows::core::{Interface, GUID, HSTRING, PCWSTR, PWSTR};
use windows::Win32::Foundation::{PROPERTYKEY, SIZE};
use windows::Win32::Graphics::Gdi::{CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP};
use windows::Win32::Storage::FileSystem::SearchPathW;
use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, CoUninitialize, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::{
    BHID_EnumItems, FOLDERID_AppsFolder, IEnumShellItems, IShellItem, IShellItem2, IShellItemImageFactory, SHCreateItemFromParsingName, SHGetKnownFolderItem, KF_FLAG_DEFAULT,
    SIGDN_NORMALDISPLAY, SIGDN_PARENTRELATIVEPARSING, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY,
};

const LINK_TARGET: PROPERTYKEY = PROPERTYKEY { fmtid: GUID::from_u128(0xb9b4b3fc_2b51_4a42_b5d8_324146afcf25), pid: 2 };
const LINK_ARGUMENTS: PROPERTYKEY = PROPERTYKEY { fmtid: GUID::from_u128(0x436f2667_14e2_4feb_b30a_146c53b5b674), pid: 100 };
const PACKAGE_FOLDER: PROPERTYKEY = PROPERTYKEY { fmtid: GUID::from_u128(0x9f4c2855_9f79_4b39_a8d0_e1d42de1d5f3), pid: 15 };
const STORE_PREFIX: &str = r"shell:AppsFolder\";
/// Nobody puts these on a key.
const SKIPPED: [&str; 14] = ["uninstall", "unins0", "odinstaluj", "readme", "documentation", "dokumentacja", "website", "release notes", "license", "check for updates", "administrative tools", "odbc", "recovery drive", "crash report"];
const ICON_SIDE: i32 = 96;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Installed {
    pub name: String,
    /// What the action for starting a program needs.
    pub start: String,
    /// File name in lower case, when it is known.
    pub program: Option<String>,
}

/// Pixels as RGBA, without the premultiplied alpha.
#[derive(Clone, Debug)]
pub struct Icon { pub width: u32, pub height: u32, pub pixels: Vec<u8> }

static FOUND: Mutex<Option<Vec<Installed>>> = Mutex::new(None);

/// By name. Remembered until `again` asks for a new search.
pub fn installed_programs(again: bool) -> Result<Vec<Installed>, String> {
    let mut found = FOUND.lock().unwrap_or_else(PoisonError::into_inner);
    if again || found.is_none() {
        *found = Some(on_shell_thread(|| search().map_err(|error| format!("Nie udało się odczytać listy programów: {error}")))?);
    }
    Ok(found.clone().unwrap_or_default())
}

/// `source` is a path, an entry of the Start menu, or only a file name of a program.
pub fn program_icon(source: &str) -> Option<Icon> {
    let source = source.to_string();
    on_shell_thread(move || Ok::<_, String>(icon_of(&source).or_else(|| {
        if source.contains('\\') { return None; }
        let name = source.to_lowercase();
        let known = programs::path_of(&name).or_else(|| on_path(&name));
        // The list may wait for its first search, which takes a moment. Closed programs need it.
        known.and_then(|path| icon_of(&path)).or_else(|| {
            let entry = installed_programs(false).ok()?.into_iter().find(|item| item.program.as_deref() == Some(&name))?;
            icon_of(entry.start.strip_prefix('"').and_then(|rest| rest.split('"').next()).unwrap_or(&entry.start))
        })
    }))).ok().flatten()
}

/// File name of the program that a command starts, in lower case. A path with arguments has quotes.
pub fn command_file(command: &str) -> Option<String> {
    let command = command.trim();
    let (target, arguments) = command.strip_prefix('"').and_then(|rest| rest.split_once('"')).unwrap_or((command, ""));
    program_file(target, arguments).map(|file| file.rsplit('\\').next().unwrap_or_default().to_string())
}

/// The file that runs after this command: a full path, or only a name when the place is not known. In lower case.
pub(crate) fn program_file(target: &str, arguments: &str) -> Option<String> {
    if target.contains("://") { return crate::games::find(target)?.program; }
    let file = if target.starts_with(STORE_PREFIX) {
        installed_programs(false).ok()?.into_iter().find(|item| item.start.eq_ignore_ascii_case(target))?.program?
    } else if target.to_lowercase().ends_with(".lnk") {
        let link = target.to_string();
        // SAFETY: valid COM objects used on this thread; the text is released by `take`.
        on_shell_thread(move || unsafe {
            let item: IShellItem2 = SHCreateItemFromParsingName(&HSTRING::from(link), None).map_err(|error| error.to_string())?;
            item.GetString(&LINK_TARGET).map(take).map_err(|error| error.to_string())
        }).ok()?
    } else { target.to_string() }.to_lowercase();
    if !file.ends_with(".exe") { return None; }
    // Some programs start through their updater, which names the real one.
    let mut words = arguments.split_whitespace().skip_while(|word| !word.eq_ignore_ascii_case("--processStart")).skip(1);
    Some(match (words.next(), file.rfind('\\')) {
        (Some(name), Some(end)) => format!("{}\\{}", &file[..end], name.trim_matches('"').to_lowercase()),
        _ => file,
    })
}

/// The shell needs a single-threaded COM apartment, which a shared thread may not have.
pub(crate) fn on_shell_thread<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    std::thread::spawn(move || {
        // SAFETY: COM is initialized and released on this thread only, after everything that uses it is gone.
        unsafe {
            let started = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
            let result = work();
            if started { CoUninitialize(); }
            result
        }
    }).join().map_err(|_| "Nie udało się odczytać listy programów.".to_string())?
}

fn take(text: PWSTR) -> String {
    // SAFETY: the shell gives a text that ends with zero, and it is released here.
    unsafe {
        let copy = text.to_string().unwrap_or_default();
        CoTaskMemFree(Some(text.0 as *const _));
        copy
    }
}

fn search() -> windows::core::Result<Vec<Installed>> {
    let mut programs = Vec::new();
    // SAFETY: valid COM objects used on the thread that created them.
    unsafe {
        let folder: IShellItem = SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None)?;
        let items: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems)?;
        loop {
            let mut item = [None];
            let mut fetched = 0;
            if items.Next(&mut item, Some(&mut fetched)).is_err() || fetched == 0 { break; }
            if let Some(program) = item[0].take().and_then(|item| read(&item)) { programs.push(program); }
        }
    }
    programs.sort_by_key(|program| program.name.to_lowercase());
    programs.dedup_by(|a, b| a.name == b.name && (a.program == b.program || a.start == b.start));
    Ok(programs)
}

fn read(item: &IShellItem) -> Option<Installed> {
    // SAFETY: valid COM objects; the texts are released by `take`.
    let (name, id, target, arguments, folder) = unsafe {
        let details: IShellItem2 = item.cast().ok()?;
        let detail = |key: &PROPERTYKEY| details.GetString(key).map(take).unwrap_or_default();
        (take(item.GetDisplayName(SIGDN_NORMALDISPLAY).ok()?), take(item.GetDisplayName(SIGDN_PARENTRELATIVEPARSING).ok()?), detail(&LINK_TARGET), detail(&LINK_ARGUMENTS), detail(&PACKAGE_FOLDER))
    };
    let described = format!("{name} {target}").to_lowercase();
    if name.trim().is_empty() || SKIPPED.iter().any(|word| described.contains(word)) { return None; }
    if target.to_lowercase().ends_with(".exe") {
        if !Path::new(&target).is_file() { return None; }
        let start = if arguments.trim().is_empty() { target.clone() } else { format!("\"{target}\" {}", arguments.trim()) };
        return Some(Installed { name, start, program: Some(programs::file_name(&target).to_lowercase()) });
    }
    // Entries of the Store have the name of the package and of the application. Others are documents and settings.
    let (_, application) = id.split_once('!')?;
    let program = std::fs::read_to_string(Path::new(&folder).join("AppxManifest.xml")).ok().and_then(|manifest| executable_of(&manifest, application));
    Some(Installed { name, start: format!("{STORE_PREFIX}{id}"), program })
}

/// File name in lower case from the manifest of a Store application.
fn executable_of(manifest: &str, application: &str) -> Option<String> {
    let tag = manifest.split("<Application ").skip(1).filter_map(|rest| rest.split('>').next()).find(|tag| attribute(tag, "Id") == Some(application))?;
    let file = attribute(tag, "Executable")?.rsplit(['\\', '/']).next()?.to_lowercase();
    file.ends_with(".exe").then_some(file)
}

pub(crate) fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let start = tag.match_indices(name).find(|(at, _)| (*at == 0 || tag.as_bytes()[at - 1].is_ascii_whitespace()) && tag[at + name.len()..].starts_with("=\""))?.0 + name.len() + 2;
    tag[start..].split('"').next()
}

fn on_path(name: &str) -> Option<String> {
    let mut buffer = [0u16; 1024];
    // SAFETY: the name ends with zero and the buffer is valid for the call.
    let length = unsafe { SearchPathW(PCWSTR::null(), &HSTRING::from(name), PCWSTR::null(), Some(&mut buffer), None) } as usize;
    (length > 0 && length < buffer.len()).then(|| String::from_utf16_lossy(&buffer[..length]))
}

fn icon_of(source: &str) -> Option<Icon> {
    // Anything without a folder is not a place, and the shell could take it for something else.
    if !source.contains('\\') { return None; }
    // SAFETY: valid COM objects used on this thread, and the picture is released.
    unsafe {
        let factory: IShellItemImageFactory = SHCreateItemFromParsingName(&HSTRING::from(source), None).ok()?;
        let picture = factory.GetImage(SIZE { cx: ICON_SIDE, cy: ICON_SIDE }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK).ok()?;
        let icon = pixels_of(picture);
        let _ = DeleteObject(picture.into());
        icon
    }
}

/// # Safety
/// `picture` has to be a valid bitmap.
unsafe fn pixels_of(picture: HBITMAP) -> Option<Icon> {
    let mut size = BITMAP::default();
    // SAFETY: the caller gives a valid bitmap, and every buffer has the size that is told to Windows.
    unsafe {
        if GetObjectW(picture.into(), size_of::<BITMAP>() as i32, Some(&mut size as *mut _ as *mut _)) == 0 { return None; }
        let (width, height) = (size.bmWidth, size.bmHeight.abs());
        if !(1..=1024).contains(&width) || !(1..=1024).contains(&height) { return None; }
        // A negative height puts the first row at the top.
        let mut info = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: width, biHeight: -height, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() }, ..Default::default() };
        let mut pixels = vec![0u8; (width * height * 4) as usize];
        let screen = CreateCompatibleDC(None);
        let rows = GetDIBits(screen, picture, 0, height as u32, Some(pixels.as_mut_ptr() as *mut _), &mut info, DIB_RGB_COLORS);
        let _ = DeleteDC(screen);
        if rows == 0 { return None; }
        to_rgba(&mut pixels);
        Some(Icon { width: width as u32, height: height as u32, pixels })
    }
}

/// Windows gives blue first and colors already multiplied by the alpha. Old icons have no alpha at all.
fn to_rgba(pixels: &mut [u8]) {
    let opaque = pixels.chunks_exact(4).all(|pixel| pixel[3] == 0);
    for pixel in pixels.chunks_exact_mut(4) {
        if opaque { pixel[3] = 255; }
        let alpha = u32::from(pixel[3]);
        if alpha > 0 { for color in &mut pixel[..3] { *color = (u32::from(*color) * 255 / alpha).min(255) as u8; } }
        pixel.swap(0, 2);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_real_program_is_found_behind_a_command() {
        assert_eq!(program_file(r"C:\Apps\Chat\Update.exe", "--processStart Chat.exe").as_deref(), Some(r"c:\apps\chat\chat.exe"));
        assert_eq!(program_file("Notepad.exe", "a.txt").as_deref(), Some("notepad.exe"));
        assert_eq!(program_file(r"C:\a.pdf", ""), None);
    }

    #[test]
    fn the_program_of_a_store_application_comes_from_its_manifest() {
        let manifest = r#"<Applications><Application Id="Helper" Executable="a\Helper.exe"/><Application OtherId="App" Id="App" Executable="app\Spotify.EXE" EntryPoint="x">"#;
        assert_eq!(executable_of(manifest, "App").as_deref(), Some("spotify.exe"));
        assert_eq!(executable_of(manifest, "Helper").as_deref(), Some("helper.exe"));
        assert_eq!(executable_of(manifest, "None"), None);
    }

    #[test]
    fn pixels_lose_the_premultiplied_alpha() {
        let mut pixels = [10, 20, 40, 128, 0, 0, 0, 0];
        to_rgba(&mut pixels);
        assert_eq!(pixels, [79, 39, 19, 128, 0, 0, 0, 0]);
        let mut old = [1, 2, 3, 0];
        to_rgba(&mut old);
        assert_eq!(old, [3, 2, 1, 255]);
    }

    #[test]
    fn windows_programs_have_icons() {
        let icon = program_icon("explorer.exe").unwrap();
        assert!(icon.width >= 32 && icon.pixels.len() == (icon.width * icon.height * 4) as usize);
        assert!(icon.pixels.chunks_exact(4).any(|pixel| pixel[3] > 0));
        assert!(program_icon("no-such-program.exe").is_none());
    }

    #[test]
    #[ignore = "prints what is installed on this computer"]
    fn lists_installed_programs() {
        let started = std::time::Instant::now();
        let programs = installed_programs(true).unwrap();
        println!("{} programs in {:?}, {} from the Store, {} without a file name", programs.len(), started.elapsed(), programs.iter().filter(|item| item.start.starts_with(STORE_PREFIX)).count(), programs.iter().filter(|item| item.program.is_none()).count());
        let started = std::time::Instant::now();
        let without = programs.iter().filter(|item| program_icon(item.start.strip_prefix('"').and_then(|rest| rest.split('"').next()).unwrap_or(&item.start)).is_none()).count();
        println!("icons in {:?}, {without} missing", started.elapsed());
        assert!(programs.len() > 10 && without * 10 < programs.len());
    }
}
