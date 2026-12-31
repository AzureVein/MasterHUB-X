//! Tabs of web browsers, read the way programs for people who do not see the screen read them. Nothing of it is written anywhere.
//!
//! The way of choosing a tab is based on `place.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::claude::bring;
use crate::input;
use crate::programs::{program_of, windows_of_programs};
use action_engine::parse_shortcut;
use std::thread;
use std::time::Duration;
use windows::core::{AgileReference, Interface, Result as Win};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, IDispatch, CLSCTX_INPROC_SERVER, SAFEARRAY};
use windows::Win32::System::Ole::SafeArrayDestroy;
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::{
    AccessibleChildren, AccessibleObjectFromWindow, CUIAutomation, IAccessible, IUIAutomation, IUIAutomationElement, IUIAutomationInvokePattern, IUIAutomationLegacyIAccessiblePattern, IUIAutomationSelectionItemPattern, TreeScope_Children, UIA_ButtonControlTypeId,
    UIA_DocumentControlTypeId, UIA_InvokePatternId, UIA_LegacyIAccessiblePatternId, UIA_SelectionItemPatternId, UIA_TabItemControlTypeId, ROLE_SYSTEM_DOCUMENT, ROLE_SYSTEM_PAGETAB, ROLE_SYSTEM_TEXT, UIA_CONTROLTYPE_ID,
};
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, OBJID_CLIENT};

/// Opera GX is also `opera.exe`. The other name is there for its older versions.
const BROWSERS: [&str; 9] = ["chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "opera.exe", "opera_gx.exe", "vivaldi.exe", "chromium.exe", "zen.exe"];
/// What browsers write in the name of a private window, in the languages of this application.
const PRIVATE: [&str; 6] = ["(private)", "inprivate", "incognito", "private browsing", "prywatn", "private window"];
/// Browsers add how much memory a tab uses.
const MEMORY: [&str; 2] = ["U\u{17c}ycie pami\u{119}ci", "Memory usage"];
/// The strip of tabs lies less deep. Pages are never entered.
const DEPTH: usize = 16;
/// The older way has more levels for the same parts.
const OLDER_DEPTH: usize = 24;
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

/// The same from the last one. A part whose first child does not answer still tells the others this way.
fn children_from_the_end(ui: &IUIAutomation, of: &IUIAutomationElement) -> Vec<IUIAutomationElement> {
    // SAFETY: as above.
    unsafe {
        let Ok(walker) = ui.RawViewWalker() else { return Vec::new() };
        let mut all = Vec::new();
        let mut next = walker.GetLastChildElement(of).ok();
        while let Some(child) = next.filter(|_| all.len() < ELEMENTS) {
            next = walker.GetPreviousSiblingElement(&child).ok();
            all.push(child);
        }
        all.reverse();
        all
    }
}

type Children = fn(&IUIAutomation, &IUIAutomationElement) -> Vec<IUIAutomationElement>;

/// Parts of one kind in their order, and whether there was any page. Pages are not entered, because they have parts of their own.
fn walk(ui: &IUIAutomation, window: &IUIAutomationElement, wanted: UIA_CONTROLTYPE_ID, children: Children) -> (Vec<IUIAutomationElement>, bool) {
    let mut found = Vec::new();
    let mut page = false;
    let mut left = ELEMENTS;
    let mut waiting = vec![(window.clone(), 0)];
    while let Some((element, depth)) = waiting.pop() {
        for child in children(ui, &element).into_iter().rev() {
            if left == 0 { return (found, page); }
            left -= 1;
            // SAFETY: as above.
            let Ok(kind) = (unsafe { child.CurrentControlType() }) else { continue };
            if kind == UIA_DocumentControlTypeId { page = true; } else if depth < DEPTH { waiting.push((child, depth + 1)); }
        }
        // SAFETY: as above.
        if unsafe { element.CurrentControlType() } == Ok(wanted) { found.push(element); }
    }
    (found, page)
}

/// The same parts by the older way of Windows, which has its own tree of the window.
fn older(ui: &IUIAutomation, window: HWND, wanted: UIA_CONTROLTYPE_ID) -> Vec<IUIAutomationElement> {
    let role = if wanted == UIA_TabItemControlTypeId { ROLE_SYSTEM_PAGETAB } else { ROLE_SYSTEM_TEXT };
    let mut found = Vec::new();
    let mut root: Option<IAccessible> = None;
    // SAFETY: the place for the object lives for the whole call and has the kind that the call names.
    if unsafe { AccessibleObjectFromWindow(window, OBJID_CLIENT.0 as u32, &IAccessible::IID, (&raw mut root).cast()) }.is_err() { return found; }
    let mut left = ELEMENTS;
    let mut waiting: Vec<_> = root.map(|root| (root, 0)).into_iter().collect();
    while let Some((part, depth)) = waiting.pop() {
        // SAFETY: calls on counted objects. A part that is gone only gives an error.
        let kind = unsafe { part.get_accRole(&VARIANT::from(0)) }.ok().and_then(|role| u32::try_from(&role).ok());
        if kind == Some(role) {
            // SAFETY: as above.
            if let Ok(element) = unsafe { ui.ElementFromIAccessible(&part, 0) } { found.push(element); }
            continue;
        }
        if kind == Some(ROLE_SYSTEM_DOCUMENT) || depth >= OLDER_DEPTH { continue; }
        // SAFETY: as above.
        let count = (unsafe { part.accChildCount() }.unwrap_or_default().max(0) as usize).min(left);
        if count == 0 { continue; }
        let mut parts = vec![VARIANT::default(); count];
        let mut got = 0;
        // SAFETY: the list has a place for every part that the call may write.
        if unsafe { AccessibleChildren(&part, 0, &mut parts, &mut got) }.is_err() { continue; }
        left -= count;
        waiting.extend(parts.iter().take(got.max(0) as usize).rev().filter_map(|part| Some((IDispatch::try_from(part).ok()?.cast().ok()?, depth + 1))));
    }
    found
}

/// Parts of one kind of the window of a browser. The moving background of Opera GX does not answer, and all that lies after it, the tabs too, is then
/// missing from the usual list. A window without a page is the sign of it, so other browsers never need the longer ways.
pub(crate) fn parts(ui: &IUIAutomation, window: HWND, wanted: UIA_CONTROLTYPE_ID) -> Vec<IUIAutomationElement> {
    // SAFETY: a window that is gone only gives an error.
    let Ok(element) = (unsafe { ui.ElementFromHandle(window) }) else { return Vec::new() };
    let (found, page) = walk(ui, &element, wanted, children);
    if page || !found.is_empty() { return found; }
    let (found, _) = walk(ui, &element, wanted, children_from_the_end);
    if found.is_empty() { older(ui, window, wanted) } else { found }
}

fn strip(ui: &IUIAutomation, window: HWND) -> Vec<IUIAutomationElement> { parts(ui, window, UIA_TabItemControlTypeId) }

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
    let tab = strip(ui, window).into_iter().find(is_active)?;
    // SAFETY: calls on counted objects. An element that is gone only gives an error.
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
        for tab in strip(&ui, window) {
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
    strip(ui, window).into_iter().find(|tab| number(ui, tab).as_deref() == Some(wanted)).map(|tab| (window, tab))
}

/// On a thread of its own, because Windows may wait for the browser much longer than the browser needs.
fn ask(tab: &IUIAutomationElement, what: fn(&IUIAutomationElement) -> Win<()>) {
    let Ok(shared) = AgileReference::new(tab) else { return };
    thread::spawn(move || {
        crate::init_thread();
        let _ = shared.resolve().and_then(|tab| what(&tab));
    });
}

/// A tab found by the older way says that it was chosen, but stays as it was. Its usual action, the same as a click, opens it.
fn choose(tab: &IUIAutomationElement) -> bool {
    let opens = |times: usize| (0..times).any(|_| { thread::sleep(Duration::from_millis(25)); is_active(tab) });
    if is_active(tab) { return true; }
    // SAFETY: as above.
    ask(tab, |tab| choice(tab).and_then(|choice| unsafe { choice.Select() }));
    if opens(12) { return true; }
    // SAFETY: as above.
    ask(tab, |tab| unsafe { tab.GetCurrentPatternAs::<IUIAutomationLegacyIAccessiblePattern>(UIA_LegacyIAccessiblePatternId).and_then(|tab| tab.DoDefaultAction()) });
    opens(40)
}

/// Goes through the tabs that `may_be` accepts until `is_there` says that this is the one. When none is, the tab that was open comes back.
pub(crate) fn turn_to(ui: &IUIAutomation, window: HWND, may_be: impl Fn(&str) -> bool, is_there: impl Fn() -> bool) -> bool {
    // SAFETY: as above.
    let Ok(element) = (unsafe { ui.ElementFromHandle(window) }) else { return false };
    if is_private_window(ui, &element) { return false; }
    let tabs = strip(ui, window);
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

    /// Every way of reading gives the same parts, and a tab found by the older one can be chosen. The older way writes the end of a number in its own form.
    #[test]
    #[ignore = "needs a browser with pages made for the test"]
    fn real_ways() {
        let start = std::env::var("TABS_WINDOW").expect("the beginning of the titles");
        let ui = automation().unwrap();
        let (window, _) = browser_windows().into_iter().find(|(window, _)| open_title(&ui, *window).is_some_and(|title| title.starts_with(&start))).unwrap();
        let element = unsafe { ui.ElementFromHandle(window) }.unwrap();
        for wanted in [UIA_TabItemControlTypeId, windows::Win32::UI::Accessibility::UIA_EditControlTypeId] {
            let ways = [walk(&ui, &element, wanted, children).0, walk(&ui, &element, wanted, children_from_the_end).0, older(&ui, window, wanted)];
            let read = ways.map(|way| way.iter().map(|part| (number(&ui, part).map(|id| id.replace('-', ".").rsplit('.').next().map(str::to_string)), choice(part).is_ok(), is_active(part))).collect::<Vec<_>>());
            assert!(!read[0].is_empty() && read[0] == read[1] && read[0] == read[2], "{read:?}");
        }
        let id = |tab: &IUIAutomationElement| number(&ui, tab).unwrap();
        let tabs = older(&ui, window, UIA_TabItemControlTypeId);
        let other = tabs.iter().find(|tab| !is_active(tab)).unwrap();
        assert!(choose(other) && older(&ui, window, UIA_TabItemControlTypeId).iter().find(|tab| is_active(tab)).is_some_and(|tab| id(tab) == id(other)));
        assert!(children(&ui, other).iter().any(|part| unsafe { part.CurrentControlType() } == Ok(UIA_ButtonControlTypeId)));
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
