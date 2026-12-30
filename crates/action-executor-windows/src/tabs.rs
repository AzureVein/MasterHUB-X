//! Tabs of web browsers, read the way programs for people who do not see the screen read them. Nothing of it is written anywhere.
//!
//! The way of choosing a tab is based on `place.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::claude::bring;
use crate::input;
use crate::programs::{program_of, windows_of_programs};
use action_engine::parse_shortcut;
use std::thread;
use std::time::Duration;
use windows::core::{AgileReference, Result as Win};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_INPROC_SERVER, SAFEARRAY};
use windows::Win32::System::Ole::SafeArrayDestroy;
use windows::Win32::UI::Accessibility::{
    CUIAutomation, IUIAutomation, IUIAutomationElement, IUIAutomationInvokePattern, IUIAutomationSelectionItemPattern, TreeScope_Children, UIA_ButtonControlTypeId,
    UIA_DocumentControlTypeId, UIA_InvokePatternId, UIA_SelectionItemPatternId, UIA_TabItemControlTypeId,
};
use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

/// Opera GX is also `opera.exe`. The other name is there for its older versions.
const BROWSERS: [&str; 9] = ["chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "opera.exe", "opera_gx.exe", "vivaldi.exe", "chromium.exe", "zen.exe"];
/// What browsers write in the name of a private window, in the languages of this application.
const PRIVATE: [&str; 6] = ["(private)", "inprivate", "incognito", "private browsing", "prywatn", "private window"];
/// Browsers add how much memory a tab uses.
const MEMORY: [&str; 2] = ["U\u{17c}ycie pami\u{119}ci", "Memory usage"];
/// The strip of tabs lies less deep. Pages are never entered.
const DEPTH: usize = 16;
const ELEMENTS: usize = 1500;
const MOST: usize = 120;
const TITLE: usize = 120;
/// Stands for the whole window of a browser that does not tell its tabs.
const WINDOW: &str = "0";
/// What Opera adds to the name of a page.
const OPERA: [&str; 2] = [" - Opera GX", " - Opera"];
const NOT_CLOSED: &str = "Przeglądarka nie zamknęła karty.";
const GONE: &str = "Nie ma już tej karty.";

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BrowserTab { /** `#window:number` */ pub id: String, pub program: String, pub title: String, /** The one that its window shows. */ pub active: bool }

pub(crate) fn automation() -> Win<IUIAutomation> {
    crate::init_thread();
    // SAFETY: COM is ready on this thread.
    unsafe { CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER) }
}

/// The number that Windows gives to an element for as long as it exists.
fn number(ui: &IUIAutomation, element: &IUIAutomationElement) -> Option<String> {
    // SAFETY: the list belongs to this function, and both copies of it are released here.
    unsafe {
        let list: *mut SAFEARRAY = element.GetRuntimeId().ok()?;
        let mut numbers = std::ptr::null_mut();
        let count = ui.IntSafeArrayToNativeArray(list, &mut numbers);
        let _ = SafeArrayDestroy(list);
        let count = count.ok()?;
        if numbers.is_null() { return None; }
        let text = std::slice::from_raw_parts(numbers, count.max(0) as usize).iter().map(i32::to_string).collect::<Vec<_>>().join(".");
        CoTaskMemFree(Some(numbers.cast()));
        Some(text)
    }
}

fn children(ui: &IUIAutomation, of: &IUIAutomationElement) -> Vec<IUIAutomationElement> {
    // SAFETY: calls on counted objects. An element that is gone only gives an error.
    unsafe {
        let all = ui.CreateTrueCondition().and_then(|any| of.FindAll(TreeScope_Children, &any));
        let Ok(all) = all else { return Vec::new() };
        (0..all.Length().unwrap_or_default()).filter_map(|index| all.GetElement(index).ok()).collect()
    }
}

/// Tabs in their order, without looking into any page, which could have tabs of its own.
fn strip(ui: &IUIAutomation, window: &IUIAutomationElement) -> Vec<IUIAutomationElement> {
    let mut found = Vec::new();
    let mut left = ELEMENTS;
    let mut waiting = vec![(window.clone(), 0)];
    while let Some((element, depth)) = waiting.pop() {
        for child in children(ui, &element).into_iter().rev() {
            if left == 0 { return found; }
            left -= 1;
            // SAFETY: as above.
            if depth < DEPTH && unsafe { child.CurrentControlType() }.is_ok_and(|kind| kind != UIA_DocumentControlTypeId) { waiting.push((child, depth + 1)); }
        }
        // SAFETY: as above.
        if unsafe { element.CurrentControlType() } == Ok(UIA_TabItemControlTypeId) { found.push(element); }
    }
    found
}

fn choice(tab: &IUIAutomationElement) -> Win<IUIAutomationSelectionItemPattern> {
    // SAFETY: as above.
    unsafe { tab.GetCurrentPatternAs(UIA_SelectionItemPatternId) }
}

fn is_active(tab: &IUIAutomationElement) -> bool {
    // SAFETY: as above.
    choice(tab).and_then(|choice| unsafe { choice.CurrentIsSelected() }).is_ok_and(|on| on.as_bool())
}

pub(crate) fn is_private(name: &str) -> bool { let name = name.to_lowercase(); PRIVATE.iter().any(|word| name.contains(word)) }

pub(crate) fn clean(title: &str) -> String {
    let end = MEMORY.iter().filter_map(|words| title.find(words)).min().unwrap_or(title.len());
    title[..end].trim_end_matches([' ', '-', '–', '—']).trim().chars().take(TITLE).collect()
}

/// The name of the page from the title of a window.
fn page_of(title: &str) -> String { clean(OPERA.iter().find_map(|end| title.strip_suffix(end)).unwrap_or(title)) }

pub(crate) fn is_browser(program: &str) -> bool { BROWSERS.iter().any(|browser| browser.eq_ignore_ascii_case(program)) }

/// Titles as the browser tells them, with what it adds after the name of the page.
pub(crate) fn tab_titles() -> Vec<String> { browser_tabs().into_iter().map(|tab| tab.title).collect() }

/// From the window in front, with the file names of their programs.
pub(crate) fn browser_windows() -> Vec<(HWND, String)> { windows_of_programs().into_iter().filter_map(|window| Some((window, program_of(window)?))).filter(|(_, program)| is_browser(program)).collect() }

/// The name of the page in the open tab. The title of the window may also have the number of tabs and the name of the user.
pub(crate) fn open_title(ui: &IUIAutomation, window: HWND) -> Option<String> {
    // SAFETY: calls on counted objects. An element that is gone only gives an error.
    let element = unsafe { ui.ElementFromHandle(window) }.ok()?;
    let tab = strip(ui, &element).into_iter().find(is_active)?;
    // SAFETY: as above.
    unsafe { tab.CurrentName() }.ok().map(|name| clean(&name.to_string())).filter(|name| !name.is_empty())
}

/// The window or its first parts say that it is private.
pub(crate) fn is_private_window(ui: &IUIAutomation, element: &IUIAutomationElement) -> bool {
    // SAFETY: calls on counted objects. An element that is gone only gives an error.
    let named = |part: &IUIAutomationElement| unsafe { part.CurrentName() }.is_ok_and(|name| is_private(&name.to_string()));
    named(element) || children(ui, element).iter().any(named)
}

/// Tabs of all windows, from the window in front. Private windows are left out when the browser says that they are private.
pub fn browser_tabs() -> Vec<BrowserTab> {
    let browsers = browser_windows();
    if browsers.is_empty() { return Vec::new(); }
    let Ok(ui) = automation() else { return Vec::new() };
    let mut tabs = Vec::new();
    for (window, program) in browsers {
        // SAFETY: a window that is gone only gives an error.
        let Ok(element) = (unsafe { ui.ElementFromHandle(window) }) else { continue };
        if is_private_window(&ui, &element) { continue; }
        let before = tabs.len();
        for tab in strip(&ui, &element) {
            // Whatever cannot be chosen is not a tab of the browser.
            if choice(&tab).is_err() { continue; }
            let Some(number) = number(&ui, &tab) else { continue };
            // SAFETY: as above.
            let title = clean(&unsafe { tab.CurrentName() }.map(|name| name.to_string()).unwrap_or_default());
            tabs.push(BrowserTab { id: format!("#{}:{number}", window.0 as isize), program: program.clone(), title, active: is_active(&tab) });
            if tabs.len() == MOST { return tabs; }
        }
        // SAFETY: as above.
        let title = unsafe { element.CurrentName() }.map(|name| page_of(&name.to_string())).unwrap_or_default();
        if tabs.len() == before && !title.is_empty() { tabs.push(BrowserTab { id: format!("#{}:{WINDOW}", window.0 as isize), program, title, active: true }); }
    }
    tabs
}

fn find(ui: &IUIAutomation, id: &str) -> Option<(HWND, IUIAutomationElement)> {
    let (window, wanted) = id.strip_prefix('#')?.split_once(':')?;
    let window = HWND(window.parse::<isize>().ok()? as *mut _);
    // The number of a closed window may belong to another program by now.
    if !program_of(window).is_some_and(|program| is_browser(&program)) { return None; }
    // SAFETY: as above.
    let element = unsafe { ui.ElementFromHandle(window) }.ok()?;
    if wanted == WINDOW { return Some((window, element)); }
    strip(ui, &element).into_iter().find(|tab| number(ui, tab).as_deref() == Some(wanted)).map(|tab| (window, tab))
}

/// On a thread of its own, because Windows may wait for the browser much longer than the browser needs.
fn choose(tab: &IUIAutomationElement) -> bool {
    if is_active(tab) { return true; }
    let Ok(shared) = AgileReference::new(tab) else { return false };
    thread::spawn(move || {
        crate::init_thread();
        // SAFETY: as above.
        let _ = shared.resolve().and_then(|tab| choice(&tab)).and_then(|choice| unsafe { choice.Select() });
    });
    (0..40).any(|_| { thread::sleep(Duration::from_millis(25)); is_active(tab) })
}

/// Goes through the tabs that `may_be` accepts until `is_there` says that this is the one. When none is, the tab that was open comes back.
pub(crate) fn turn_to(ui: &IUIAutomation, window: HWND, may_be: impl Fn(&str) -> bool, is_there: impl Fn() -> bool) -> bool {
    // SAFETY: as above.
    let Ok(element) = (unsafe { ui.ElementFromHandle(window) }) else { return false };
    if is_private_window(ui, &element) { return false; }
    let tabs = strip(ui, &element);
    let open = tabs.iter().find(|tab| is_active(tab));
    let mut left = false;
    for tab in &tabs {
        // SAFETY: as above.
        if is_active(tab) || !unsafe { tab.CurrentName() }.is_ok_and(|name| may_be(&clean(&name.to_string()))) { continue; }
        left = true;
        // The address comes a moment after the tab.
        if choose(tab) && (0..20).any(|_| { thread::sleep(Duration::from_millis(30)); is_there() }) { return true; }
    }
    if left { if let Some(open) = open { choose(open); } }
    false
}

fn is_whole(id: &str) -> bool { id.split_once(':').is_some_and(|(_, number)| number == WINDOW) }

pub(crate) fn show(id: &str) -> Result<(), String> {
    let ui = automation().map_err(|error| error.message())?;
    let (window, tab) = find(&ui, id).ok_or(GONE)?;
    let chosen = is_whole(id) || choose(&tab);
    if !bring(window) { return Err("Windows nie pozwolił pokazać okna przeglądarki.".into()); }
    if chosen { Ok(()) } else { Err("Przeglądarka nie przełączyła karty.".into()) }
}

pub(crate) fn close(id: &str) -> Result<(), String> {
    let ui = automation().map_err(|error| error.message())?;
    let (window, tab) = find(&ui, id).ok_or(GONE)?;
    if is_whole(id) { return if bring(window) { close_front(window) } else { Err(NOT_CLOSED.into()) }; }
    // A tab may also have a button that mutes it.
    // SAFETY: as above.
    let button = children(&ui, &tab).into_iter().find(|part| unsafe {
        part.CurrentControlType() == Ok(UIA_ButtonControlTypeId) && part.CurrentClassName().is_ok_and(|class| class.to_string().to_lowercase().contains("close"))
    });
    // SAFETY: as above.
    let closed = button.is_some_and(|button| unsafe { button.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId).and_then(|button| button.Invoke()) }.is_ok());
    if closed { return Ok(()); }
    // Narrow tabs have no button. The shortcut closes only what is really in front.
    if choose(&tab) && bring(window) && is_active(&tab) { return close_front(window); }
    Err(NOT_CLOSED.into())
}

fn close_front(window: HWND) -> Result<(), String> {
    // SAFETY: a plain call.
    if unsafe { GetForegroundWindow() } != window { return Err(NOT_CLOSED.into()); }
    input::press(&parse_shortcut("Ctrl + W")?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_private_window_is_recognized() {
        assert_eq!(["Nowa karta - [InPrivate] - Microsoft Edge", "New Tab - Google Chrome (Incognito)", "Strona — Przeglądanie prywatne", "Private lessons - Google Chrome"].map(is_private), [true, true, true, false]);
    }

    #[test]
    fn a_title_has_only_the_name_of_the_page() {
        assert_eq!(["Mapa - Test - Użycie pamięci - 18,5 MB", "Map — Memory usage — 18 MB", " Map ", ""].map(clean), ["Mapa - Test", "Map", "Map", ""]);
    }

    #[test]
    fn a_window_without_tabs_has_the_name_of_its_page() {
        assert_eq!(["Mapa - Opera", "Mapa - Opera GX", "Mapa - Atlas"].map(page_of), ["Mapa", "Mapa", "Mapa - Atlas"]);
        assert!(is_whole("#5:0") && !is_whole("#5:0.1") && !is_whole("#50"));
        assert!(is_browser("Opera.exe") && is_browser("opera_gx.exe") && is_private("Mapa - Opera (Private)"));
    }

    #[test]
    fn only_a_number_of_a_browser_is_a_tab() {
        let ui = automation().unwrap();
        assert!(["", "#1:2", "5:1", "#x:1", "#5"].iter().all(|id| find(&ui, id).is_none()));
    }

    /// Works on a browser that the test itself has started: `TABS_WINDOW` is the beginning of the titles of its pages.
    #[test]
    #[ignore = "needs a browser with pages made for the test"]
    fn real_tabs() {
        let start = std::env::var("TABS_WINDOW").expect("the beginning of the titles");
        let own = || browser_tabs().into_iter().filter(|tab| tab.title.starts_with(&start)).collect::<Vec<_>>();
        let from = std::time::Instant::now();
        let tabs = own();
        println!("{} tabs in {} ms", tabs.len(), from.elapsed().as_millis());
        for tab in &tabs { println!("{} {} active={}", tab.program, tab.title, tab.active); }
        assert_eq!((tabs.len(), tabs.iter().filter(|tab| tab.active).count()), (3, 1));
        let other = tabs.iter().find(|tab| !tab.active).unwrap();
        show(&other.id).unwrap();
        assert_eq!(own().iter().find(|tab| tab.active).map(|tab| &tab.id), Some(&other.id));
        let third = tabs.iter().find(|tab| !tab.active && tab.id != other.id).unwrap();
        close(&third.id).unwrap();
        thread::sleep(Duration::from_millis(500));
        let left = own();
        assert!(left.len() == 2 && left.iter().all(|tab| tab.id != third.id), "{left:?}");
        assert_eq!(show(&third.id), Err(GONE.to_string()));
    }
}
