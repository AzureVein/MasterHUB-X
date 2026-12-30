//! Where the user is: a page in a browser, a folder or a program. It is read once, when an empty key is held, and stays on this computer.
//!
//! The way of reading and of coming back is based on `place.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::claude::bring;
use crate::installed::{installed_programs, Installed};
use crate::programs::{file_name, is_own, is_part_of_windows, owner_path, program_of, title_of};
use crate::tabs::{self, automation};
use serde::Serialize;
use std::thread;
use std::time::{Duration, Instant};
use windows::core::{w, Interface, Result as Win, BSTR, PCWSTR};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, IServiceProvider, CLSCTX_ALL};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::{
    IUIAutomation, IUIAutomationElement, IUIAutomationValuePattern, TreeScope_Descendants, UIA_ClassNamePropertyId, UIA_ControlTypePropertyId, UIA_DocumentControlTypeId,
    UIA_EditControlTypeId, UIA_ValuePatternId,
};
use windows::Win32::UI::Shell::{IFolderView, IPersistFolder2, IShellBrowser, IShellWindows, SHGetPathFromIDListW, SID_STopLevelBrowser, ShellWindows};
use windows::Win32::UI::WindowsAndMessaging::{FindWindowExW, GetAncestor, GetForegroundWindow, GA_ROOT};

/// The page itself tells its address there.
const GECKO: [&str; 2] = ["firefox.exe", "zen.exe"];
/// Firefox begins to answer only after the first question.
const ANSWERS_WITHIN: Duration = Duration::from_millis(900);
const LOOK_EVERY: Duration = Duration::from_millis(60);
const EXPLORER: &str = "explorer.exe";
const NOWHERE: &str = "Najpierw przejdź do strony, folderu albo programu, a potem przytrzymaj pusty przycisk.";
const NAME: usize = 60;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Place {
    Page { address: String, title: String },
    Folder { path: String },
    /// What starts the program, as in the list of programs.
    Program { start: String, name: String },
}

pub fn place_in_front() -> Result<Place, String> {
    // SAFETY: a plain call.
    let window = unsafe { GetForegroundWindow() };
    if window.is_invalid() || is_own(window) || is_part_of_windows(window) { return Err(NOWHERE.into()); }
    let program = program_of(window).ok_or(NOWHERE)?;
    if tabs::is_browser(&program) {
        if is_private(window) { return Err("To okno jest prywatne, więc jego strona nie zostaje na przycisku.".into()); }
        return page(window, &program).map(|(address, title)| Place::Page { address, title }).ok_or_else(|| "Przeglądarka nie podała adresu tej strony.".into());
    }
    if program == EXPLORER { return folder(window).map(|path| Place::Folder { path }).ok_or_else(|| "Ten folder nie ma ścieżki, więc nie da się do niego wrócić.".into()); }
    let path = owner_path(window).ok_or(NOWHERE)?;
    Ok(program_place(&path, &installed_programs(false).unwrap_or_default()))
}

fn is_private(window: HWND) -> bool {
    // SAFETY: a window that is gone only gives an error.
    automation().and_then(|ui| Ok(tabs::is_private_window(&ui, &unsafe { ui.ElementFromHandle(window) }?))).unwrap_or(false)
}

/// The entry of the Start menu has the name that people know. A program from the Store cannot be started without it.
fn program_place(path: &str, installed: &[Installed]) -> Place {
    let file = file_name(path);
    let is_whole = |item: &&Installed| item.start.trim_start_matches('"').to_lowercase().starts_with(path);
    let entry = installed.iter().find(is_whole).or_else(|| installed.iter().find(|item| item.program.as_deref() == Some(file)));
    match entry {
        Some(entry) => Place::Program { start: entry.start.clone(), name: entry.name.clone() },
        None => Place::Program { start: path.into(), name: file.trim_end_matches(".exe").into() },
    }
}

/// The address and the title of the page that the window shows.
fn page(window: HWND, program: &str) -> Option<(String, String)> {
    let ui = automation().ok()?;
    let start = Instant::now();
    loop {
        if let Some(address) = address(&ui, window, program) { return Some((address, tabs::open_title(&ui, window).map_or_else(|| title_of_page(&title_of(window)), |title| short(&title)))); }
        if start.elapsed() > ANSWERS_WITHIN { return None; }
        thread::sleep(LOOK_EVERY);
    }
}

fn address(ui: &IUIAutomation, window: HWND, program: &str) -> Option<String> {
    // SAFETY: calls on counted objects. An element or a window that is gone only gives an error.
    unsafe {
        let element = ui.ElementFromHandle(window).ok()?;
        if GECKO.contains(&program) {
            let found = element.FindAll(TreeScope_Descendants, &ui.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(UIA_DocumentControlTypeId.0)).ok()?).ok()?;
            return (0..found.Length().ok()?).filter_map(|index| found.GetElement(index).ok())
                .filter(|document| !document.CurrentIsOffscreen().is_ok_and(|away| away.as_bool())).filter_map(|document| value(&document))
                .find(|address| address.starts_with("http")).and_then(|address| whole(&address));
        }
        let bar = element.FindFirst(TreeScope_Descendants, &ui.CreatePropertyCondition(UIA_ClassNamePropertyId, &VARIANT::from(BSTR::from("OmniboxViewViews"))).ok()?);
        if let Ok(bar) = bar { return value(&bar).and_then(|text| whole(&text)); }
        // Opera has a bar of its own: the first field with something that is an address.
        let fields = element.FindAll(TreeScope_Descendants, &ui.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(UIA_EditControlTypeId.0)).ok()?).ok()?;
        (0..fields.Length().ok()?).filter_map(|index| fields.GetElement(index).ok()).find_map(|field| whole(&value(&field)?))
    }
}

fn value(element: &IUIAutomationElement) -> Option<String> {
    // SAFETY: as above.
    unsafe { element.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId).ok()?.CurrentValue().ok().map(|text| text.to_string()) }
}

/// Without the name of the browser, which comes last.
fn title_of_page(title: &str) -> String {
    let end = [" - ", " — ", " – "].iter().filter_map(|mark| title.rfind(mark)).max();
    short(&tabs::clean(end.map_or(title, |at| &title[..at])))
}

fn short(title: &str) -> String { uncounted(title).chars().take(NAME).collect::<String>().trim().into() }

/// The number of new messages before a title comes and goes.
fn uncounted(title: &str) -> &str {
    title.strip_prefix('(').and_then(|rest| rest.split_once(')')).filter(|(count, _)| !count.is_empty() && count.chars().all(|sign| sign.is_ascii_digit() || sign == '+')).map_or(title, |(_, rest)| rest.trim_start())
}

/// Browsers leave out the beginning of an address. Nothing when it is not a page to come back to: a new tab, a page of the browser, words to search for.
fn whole(shown: &str) -> Option<String> {
    let shown = shown.trim();
    if shown.is_empty() || shown.contains(char::is_control) { return None; }
    let lower = shown.to_lowercase();
    let host = host_of(&lower);
    // A password in an address has no place on a key.
    if host.contains('@') { return None; }
    if lower.starts_with("http://") || lower.starts_with("https://") { return Some(shown.replace(' ', "%20")); }
    let (name, port) = host.split_once(':').map_or((host, None), |(name, port)| (name, Some(port)));
    if lower.contains("://") || port.is_some_and(|port| port.is_empty() || !port.chars().all(|sign| sign.is_ascii_digit())) || name.contains(' ') { return None; }
    let number = name.contains('.') && name.chars().all(|sign| sign.is_ascii_digit() || sign == '.');
    let near = number || name == "localhost" || name.ends_with(".local") || name.ends_with(".lan");
    if !near && !name.trim_matches('.').contains('.') { return None; }
    Some(format!("{}://{}", if near { "http" } else { "https" }, shown.replace(' ', "%20")))
}

fn host_of(address: &str) -> &str { let rest = address.split_once("://").map_or(address, |(_, rest)| rest); rest.split(['/', '?', '#']).next().unwrap_or_default() }

/// The same for one page however it is written.
fn key(address: &str) -> String {
    let rest = address.trim().split_once("://").map_or(address.trim(), |(_, rest)| rest);
    let (page, part) = rest.split_once('#').unwrap_or((rest, ""));
    let (host, path) = page.find(['/', '?']).map_or((page, ""), |at| page.split_at(at));
    let host = host.to_lowercase();
    // Many applications in a browser keep their page after this sign.
    format!("{}{}{}", host.strip_prefix("www.").unwrap_or(&host), path.trim_end_matches('/'), if part.starts_with(['/', '!']) { format!("#{part}") } else { String::new() })
}

/// Goes to a tab that has this page. `false` when no window has it.
pub(crate) fn show_page(wanted: &str, title: &str) -> bool {
    let Ok(ui) = automation() else { return false };
    let is_there = |window: HWND, program: &str| address(&ui, window, program).is_some_and(|address| key(&address) == key(wanted));
    let windows = tabs::browser_windows();
    if let Some((window, _)) = windows.iter().find(|(window, program)| is_there(*window, program)) { return bring(*window); }
    if title.is_empty() { return false; }
    for (window, program) in windows {
        if tabs::turn_to(&ui, window, |name| uncounted(name).starts_with(title), || is_there(window, &program)) { return bring(window); }
    }
    false
}

/// The folder in the open tab of this window.
fn folder(window: HWND) -> Option<String> {
    let id = window.0 as isize;
    // The objects of the Explorer need a thread of their own kind.
    crate::installed::on_shell_thread(move || folders().map_err(|error| error.message())).ok()?.into_iter().filter(|(owner, ..)| *owner == id).collect::<Vec<_>>()
        .into_iter().max_by_key(|(_, tab, _)| Some(*tab) == tab_in_front(id)).map(|(_, _, path)| path)
}

fn tab_in_front(window: isize) -> Option<isize> {
    // SAFETY: a plain call.
    unsafe { FindWindowExW(Some(HWND(window as *mut _)), None, w!("ShellTabWindowClass"), PCWSTR::null()) }.ok().map(|tab| tab.0 as isize)
}

/// The window, its tab and the path. A window such as This PC has no path.
fn folders() -> Win<Vec<(isize, isize, String)>> {
    let mut found = Vec::new();
    // SAFETY: valid COM objects used on the thread that created them. The list of the parts of a folder is freed.
    unsafe {
        let open: IShellWindows = CoCreateInstance(&ShellWindows, None, CLSCTX_ALL)?;
        for index in 0..open.Count()? {
            let one = || -> Win<Option<(isize, isize, String)>> {
                let browser: IShellBrowser = open.Item(&VARIANT::from(index))?.cast::<IServiceProvider>()?.QueryService(&SID_STopLevelBrowser)?;
                let tab = browser.GetWindow()?;
                let parts = browser.QueryActiveShellView()?.cast::<IFolderView>()?.GetFolder::<IPersistFolder2>()?.GetCurFolder()?;
                let mut path = [0u16; 260];
                let real = SHGetPathFromIDListW(parts, &mut path).as_bool();
                CoTaskMemFree(Some(parts.cast()));
                let length = path.iter().position(|unit| *unit == 0).unwrap_or(path.len());
                Ok((real && length > 0).then(|| (GetAncestor(tab, GA_ROOT).0 as isize, tab.0 as isize, String::from_utf16_lossy(&path[..length]))))
            };
            if let Ok(Some(folder)) = one() { found.push(folder); }
        }
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_a_bar_shows_becomes_an_address() {
        let known = [
            ("https://example.com/a", Some("https://example.com/a")), ("example.com/a b?q=1", Some("https://example.com/a%20b?q=1")), ("127.0.0.1:8123/map", Some("http://127.0.0.1:8123/map")),
            ("localhost:8123", Some("http://localhost:8123")), ("home.local:8123/start", Some("http://home.local:8123/start")), ("about:newtab", None), ("chrome://settings", None),
            ("file:///C:/a.html", None), ("weather tomorrow", None), ("weather", None), ("", None), ("https://me:word@example.com/", None),
        ];
        for (shown, address) in known { assert_eq!(whole(shown).as_deref(), address, "{shown}"); }
    }

    #[test]
    fn one_page_is_the_same_however_it_is_written() {
        assert_eq!(key("https://www.example.com/a/"), key("http://Example.com/a#part"));
        assert_ne!(key("https://example.com/w?v=1"), key("https://example.com/w?v=2"));
        assert_ne!(key("https://app.example.com/#/bills"), key("https://app.example.com/#/map"));
    }

    #[test]
    fn a_title_has_neither_the_browser_nor_the_count() {
        assert_eq!(["(3) Inbox - Mail - Google Chrome", "Map — Mozilla Firefox", "Map"].map(title_of_page), ["Inbox - Mail", "Map", "Map"]);
    }

    #[test]
    fn a_program_is_started_as_from_the_start_menu() {
        let installed = [
            Installed { name: "Music".into(), start: r"shell:AppsFolder\Maker.Music_1!App".into(), program: Some("music.exe".into()) },
            Installed { name: "Paint 2".into(), start: r#""C:\Paint 2\paint.exe" --new"#.into(), program: Some("paint.exe".into()) },
            Installed { name: "Paint 3".into(), start: r"C:\Paint 3\paint.exe".into(), program: Some("paint.exe".into()) },
        ];
        let of = |path| match program_place(path, &installed) { Place::Program { start, name } => (start, name), other => panic!("{other:?}") };
        assert_eq!(of(r"c:\paint 3\paint.exe"), (r"C:\Paint 3\paint.exe".into(), "Paint 3".into()));
        assert_eq!(of("music.exe").0, r"shell:AppsFolder\Maker.Music_1!App");
        assert_eq!(of(r"c:\own\tool.exe"), (r"c:\own\tool.exe".into(), "tool".into()));
    }

    /// Opens nothing: it reads the windows that the test itself has started.
    #[test]
    #[ignore = "needs a browser or a folder made for the test in front"]
    fn real_place() {
        let start = Instant::now();
        let place = place_in_front();
        println!("{} ms", start.elapsed().as_millis());
        let wanted = std::env::var("PLACE").expect("a part of the address or of the path");
        assert!(format!("{:?}", place.as_ref().unwrap()).contains(&wanted));
        if let Place::Page { address, title } = place.unwrap() { assert!(show_page(&address, &title)); }
    }
}
