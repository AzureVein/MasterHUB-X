//! Places of windows: moving one, sets of them, and the list of what is open.
//!
//! Based on `wins.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::claude::bring;
use crate::programs::{self, file_name, is_own, is_part_of_windows, owner_path, program_of, title_of, windows_of, windows_of_programs};
use crate::shell;
use action_engine::{Area, KeptWindow, Place, WindowRef, WHOLE};
use std::thread;
use std::time::{Duration, Instant};
use windows::core::BOOL;
use windows::Win32::Foundation::{HWND, LPARAM, RECT};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO};
use windows::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
use windows::Win32::UI::WindowsAndMessaging::{
    GetAncestor, GetForegroundWindow, GetWindowLongW, GetWindowPlacement, GetWindowRect, IsIconic, IsWindow, IsZoomed, SetWindowPlacement, SetWindowPos, ShowWindowAsync, GA_ROOTOWNER, GWL_STYLE, HWND_TOP,
    SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER, SW_MAXIMIZE, SW_SHOWMINNOACTIVE, SW_SHOWNOACTIVATE, WINDOWPLACEMENT, WPF_ASYNCWINDOWPLACEMENT, WS_MAXIMIZEBOX, WS_THICKFRAME,
};

/// Left, top, width and height in pixels.
pub(crate) type Rect = [i32; 4];

/// More windows would not be seen anyway.
const SET_LIMIT: usize = 12;
/// A program that has to start first.
const STARTING: Duration = Duration::from_secs(15);
const NOT_MOVED: &str = "Windows nie pozwolił przesunąć tego okna. Programy uruchomione jako administrator układa tylko administrator.";
const NO_WINDOW: &str = "Ten program nie ma teraz okna.";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Screen { pub whole: Rect, /** Without the taskbar. */ pub free: Rect }

/// A window as the keys show it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OpenWindow { pub id: isize, pub program: String, pub title: String }

fn rect(area: RECT) -> Rect { [area.left, area.top, area.right - area.left, area.bottom - area.top] }

/// With real pixels, whatever scale each screen has.
pub(crate) fn in_pixels<T>(work: impl FnOnce() -> T) -> T {
    // SAFETY: for this thread only, and put back right after.
    let before = unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    let result = work();
    // SAFETY: what this thread had before.
    unsafe { SetThreadDpiAwarenessContext(before) };
    result
}

unsafe extern "system" fn add_screen(screen: HMONITOR, _: HDC, _: *mut RECT, list: LPARAM) -> BOOL {
    // SAFETY: `list` is the vector given to the enumeration.
    unsafe { (*(list.0 as *mut Vec<HMONITOR>)).push(screen) };
    true.into()
}

/// The main one first, the others from the left.
pub(crate) fn screens() -> Vec<Screen> {
    in_pixels(|| {
        let mut all: Vec<HMONITOR> = Vec::new();
        // SAFETY: the vector outlives the enumeration.
        let _ = unsafe { EnumDisplayMonitors(None, None, Some(add_screen), LPARAM(&mut all as *mut _ as isize)) };
        let mut found: Vec<(bool, Screen)> = all.into_iter().filter_map(|screen| {
            let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
            // SAFETY: the structure tells its size.
            unsafe { GetMonitorInfoW(screen, &mut info) }.as_bool().then(|| (info.dwFlags & 1 == 0, Screen { whole: rect(info.rcMonitor), free: rect(info.rcWork) }))
        }).collect();
        found.sort_by_key(|(other, screen)| (*other, screen.whole[0], screen.whole[1]));
        found.into_iter().map(|(_, screen)| screen).collect()
    })
}

/// How many screens there are.
pub fn screen_count() -> usize { screens().len() }

/// The visible frame. Windows counts an invisible edge to a window as well.
fn seen(window: HWND) -> Option<Rect> {
    let mut area = RECT::default();
    // SAFETY: the size of the place goes with it.
    unsafe { DwmGetWindowAttribute(window, DWMWA_EXTENDED_FRAME_BOUNDS, (&raw mut area).cast(), size_of::<RECT>() as u32) }.ok()?;
    Some(rect(area))
}

fn outer(window: HWND) -> Option<Rect> {
    let mut area = RECT::default();
    // SAFETY: a valid place for the area.
    unsafe { GetWindowRect(window, &mut area) }.ok()?;
    Some(rect(area))
}

fn soon(is_done: impl Fn() -> bool) -> bool {
    (0..20).any(|_| { let done = is_done(); if !done { thread::sleep(Duration::from_millis(10)); } done })
}

/// The number of the screen that has the middle of the area.
fn screen_of(screens: &[Screen], [left, top, width, height]: Rect) -> usize {
    let (x, y) = (left + width / 2, top + height / 2);
    screens.iter().position(|Screen { whole: [l, t, w, h], .. }| (*l..l + w).contains(&x) && (*t..t + h).contains(&y)).unwrap_or(0)
}

/// From the taskbar or from the full size straight to its place, without a stop at the size it had before.
fn unfold(window: HWND, [left, top, width, height]: Rect, screens: &[Screen]) {
    let mut at = WINDOWPLACEMENT { length: size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
    // SAFETY: plain calls, and the structure tells its size. The second one does not wait for the program.
    unsafe {
        if !(IsIconic(window).as_bool() || IsZoomed(window).as_bool()) || GetWindowPlacement(window, &mut at).is_err() { return; }
        // Its numbers are counted from the free part of the main screen.
        let (x, y) = screens.first().map_or((0, 0), |main| (main.free[0] - main.whole[0], main.free[1] - main.whole[1]));
        at.rcNormalPosition = RECT { left: left - x, top: top - y, right: left - x + width, bottom: top - y + height };
        at.showCmd = SW_SHOWNOACTIVATE.0 as u32;
        at.flags = WPF_ASYNCWINDOWPLACEMENT;
        let _ = SetWindowPlacement(window, &at);
        soon(|| !IsIconic(window).as_bool() && !IsZoomed(window).as_bool());
    }
}

/// Its visible frame fills the place. A window that cannot be so small keeps its least size.
fn place(window: HWND, to: Rect, screens: &[Screen]) -> bool {
    unfold(window, to, screens);
    // SAFETY: a plain call.
    let resizable = unsafe { GetWindowLongW(window, GWL_STYLE) } as u32 & WS_THICKFRAME.0 != 0;
    let close = |one: Rect, other: Rect| one.iter().zip(other).all(|(one, other)| (one - other).abs() <= 1);
    let mut wanted = to;
    // Again when it has come to a screen with another scale, where its edge and size are different.
    for _ in 0..4 {
        let (Some(now), Some(out)) = (seen(window), outer(window)) else { return false };
        if !resizable { wanted = [to[0] + ((to[2] - now[2]) / 2).max(0), to[1] + ((to[3] - now[3]) / 2).max(0), now[2], now[3]]; }
        let (left, top, right, bottom) = (now[0] - out[0], now[1] - out[1], out[0] + out[2] - now[0] - now[2], out[1] + out[3] - now[1] - now[3]);
        let flags = SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS | SWP_NOOWNERZORDER | SWP_NOZORDER | if resizable { Default::default() } else { SWP_NOSIZE };
        // SAFETY: a plain call that does not wait for the program.
        if unsafe { SetWindowPos(window, None, wanted[0] - left, wanted[1] - top, wanted[2] + left + right, wanted[3] + top + bottom, flags) }.is_err() { return false; }
        if soon(|| seen(window).is_some_and(|now| close(now, wanted))) { return true; }
        let Some(now) = seen(window) else { return false };
        if (now[2], now[3]) != (wanted[2], wanted[3]) && (now[0] - wanted[0]).abs() <= 1 && (now[1] - wanted[1]).abs() <= 1 { return true; }
    }
    false
}

fn maximize(window: HWND, on: usize, screens: &[Screen]) -> bool {
    let Some(screen) = screens.get(on) else { return false };
    let [left, top, width, height] = screen.free;
    // It grows on the screen where it is.
    // SAFETY: plain calls. The one that changes the window does not wait.
    unsafe {
        if IsIconic(window).as_bool() || seen(window).is_none_or(|now| screen_of(screens, now) != on) { place(window, [left + width / 8, top + height / 8, width * 3 / 4, height * 3 / 4], screens); }
        if GetWindowLongW(window, GWL_STYLE) as u32 & WS_MAXIMIZEBOX.0 == 0 { return place(window, screen.free, screens); }
        let _ = ShowWindowAsync(window, SW_MAXIMIZE);
        soon(|| IsZoomed(window).as_bool())
    }
}

/// The same place on another screen.
fn moved(now: Rect, from: Rect, to: Rect) -> Rect { pixels(share(now, from), to) }

/// The place of a window in parts of the free area. What is outside is cut off.
fn share(window: Rect, free: Rect) -> Area {
    let part = |value: i32, size: i32| (f64::from(value) / f64::from(size.max(1)) * f64::from(WHOLE)).round().clamp(0.0, f64::from(WHOLE)) as u16;
    let (left, top) = (part(window[0] - free[0], free[2]), part(window[1] - free[1], free[3]));
    let (right, bottom) = (part(window[0] + window[2] - free[0], free[2]), part(window[1] + window[3] - free[1], free[3]));
    let left = left.min(WHOLE - 1);
    let top = top.min(WHOLE - 1);
    [left, top, right.saturating_sub(left).max(1), bottom.saturating_sub(top).max(1)]
}

fn pixels(area: Area, free: Rect) -> Rect {
    let at = |part: u16, size: i32| (f64::from(part) / f64::from(WHOLE) * f64::from(size)).round() as i32;
    let (left, top) = (at(area[0], free[2]), at(area[1], free[3]));
    [free[0] + left, free[1] + top, at(area[0] + area[2], free[2]) - left, at(area[1] + area[3], free[3]) - top]
}

/// Moves the window that the user works in.
pub(crate) fn place_front(to: Place) -> Result<(), String> {
    // SAFETY: plain calls. A dialog moves the window that it belongs to.
    let window = unsafe { GetAncestor(GetForegroundWindow(), GA_ROOTOWNER) };
    if window.is_invalid() || is_part_of_windows(window) { return Err("Najpierw kliknij okno, które chcesz ułożyć.".into()); }
    in_pixels(|| {
        let screens = screens();
        let now = seen(window).ok_or(NOT_MOVED)?;
        let on = screen_of(&screens, now);
        let free = screens.get(on).ok_or(NOT_MOVED)?.free;
        // SAFETY: a plain call.
        let whole = unsafe { IsZoomed(window) }.as_bool();
        let done = match to {
            Place::Part(_) => place(window, to.area(free).unwrap_or(free), &screens),
            Place::Middle => {
                let (width, height) = if whole { (free[2] * 3 / 4, free[3] * 3 / 4) } else { (now[2].min(free[2]), now[3].min(free[3])) };
                place(window, [free[0] + (free[2] - width) / 2, free[1] + (free[3] - height) / 2, width, height], &screens)
            }
            Place::Maximized => maximize(window, on, &screens),
            Place::NextScreen => {
                if screens.len() < 2 { return Err("Komputer ma teraz tylko jeden ekran.".into()); }
                let next = (on + 1) % screens.len();
                if whole { maximize(window, next, &screens) } else { place(window, moved(now, free, screens[next].free), &screens) }
            }
            // SAFETY: plain calls. The first one does not wait.
            Place::Away => unsafe { let _ = ShowWindowAsync(window, SW_SHOWMINNOACTIVE); soon(|| IsIconic(window).as_bool()) },
        };
        if done { Ok(()) } else { Err(NOT_MOVED.into()) }
    })
}

/// Windows that can be shown, from the front to the back, without the ones of this application.
fn shown_windows() -> Vec<HWND> { windows_of_programs().into_iter().filter(|window| !is_own(*window) && !is_part_of_windows(*window) && programs::can_be_shown(*window)).collect() }

pub fn open_windows() -> Vec<OpenWindow> {
    shown_windows().into_iter().filter_map(|window| Some(OpenWindow { id: window.0 as isize, program: program_of(window)?, title: title_of(window) })).collect()
}

/// The windows that are on the screens now, for a set. Titles are not kept.
pub fn remember_windows() -> Vec<KeptWindow> {
    in_pixels(|| {
        let screens = screens();
        shown_windows().into_iter().filter(|window| {
            // SAFETY: a plain call.
            !unsafe { IsIconic(*window) }.as_bool()
        }).filter_map(|window| {
            let now = seen(window)?;
            let on = screen_of(&screens, now);
            // SAFETY: a plain call.
            Some(KeptWindow { program: owner_path(window)?, screen: on as u8 + 1, area: share(now, screens.get(on)?.free), maximized: unsafe { IsZoomed(window) }.as_bool() })
        }).take(SET_LIMIT).collect()
    })
}

/// The first window of the program that the set does not use yet.
fn unused(program: &str, used: &[HWND]) -> Option<HWND> { windows_of(&program.to_lowercase()).into_iter().find(|window| !used.contains(window)) }

/// Puts every window where it was, starts programs that have none, and leaves the first one in front.
pub(crate) fn show_set(others_away: bool, set: &[KeptWindow]) -> Result<(), String> {
    let mut found: Vec<Option<HWND>> = Vec::new();
    for kept in set {
        let used: Vec<HWND> = found.iter().flatten().copied().collect();
        found.push(unused(&kept.program, &used));
    }
    let mut failed: Vec<String> = Vec::new();
    for (index, kept) in set.iter().enumerate().filter(|(index, _)| found[*index].is_none()) {
        // One start is enough for all windows of a program that can only be opened by hand.
        let started = set[..index].iter().zip(&found).any(|(other, window)| window.is_none() && other.program.eq_ignore_ascii_case(&kept.program));
        if !started && (!kept.program.contains('\\') || shell::open(&kept.program, "").is_err()) { failed.push(file_name(&kept.program).to_string()); }
    }
    if others_away {
        for window in shown_windows() {
            // SAFETY: plain calls that do not wait.
            unsafe { if !found.contains(&Some(window)) && !IsIconic(window).as_bool() { let _ = ShowWindowAsync(window, SW_SHOWMINNOACTIVE); } }
        }
    }
    let arrange = |window: HWND, kept: &KeptWindow| in_pixels(|| {
        let screens = screens();
        // A screen that is gone gives its windows to the main one.
        let on = usize::from(kept.screen - 1);
        let on = if on < screens.len() { on } else { 0 };
        let Some(screen) = screens.get(on) else { return };
        if kept.maximized { maximize(window, on, &screens); } else { place(window, pixels(kept.area, screen.free), &screens); }
        // SAFETY: a plain call that does not wait.
        let _ = unsafe { SetWindowPos(window, Some(HWND_TOP), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS) };
    });
    // From the back, so that the order stays the same.
    for (kept, window) in set.iter().zip(&found).rev() { if let Some(window) = window { arrange(*window, kept); } }
    if let Some(first) = found.iter().flatten().next() { bring(*first); }
    let is_waiting = |found: &[Option<HWND>]| set.iter().zip(found).any(|(kept, window)| window.is_none() && !failed.iter().any(|name| name == file_name(&kept.program)));
    let until = Instant::now() + STARTING;
    while is_waiting(&found) && Instant::now() < until {
        thread::sleep(Duration::from_millis(250));
        for (index, kept) in set.iter().enumerate() {
            if found[index].is_some() { continue; }
            let used: Vec<HWND> = found.iter().flatten().copied().collect();
            let Some(window) = unused(&kept.program, &used) else { continue };
            // A program moves its new window by itself at first.
            thread::sleep(Duration::from_millis(300));
            arrange(window, kept);
            found[index] = Some(window);
        }
    }
    if failed.is_empty() { Ok(()) } else { Err(format!("Nie udało się uruchomić: {}", failed.join(", "))) }
}

/// The nearest window, or the next one of the same program when it is in front already.
pub(crate) fn window_for(wanted: &WindowRef) -> Option<HWND> {
    match wanted {
        WindowRef::Id(id) => {
            let window = HWND(*id as *mut _);
            // SAFETY: a plain call on a number that may be old.
            unsafe { IsWindow(Some(window)) }.as_bool().then_some(window)
        }
        WindowRef::Program(name) => windows_of(name).first().copied(),
    }
}

pub(crate) fn show_window(wanted: &WindowRef) -> Result<(), String> {
    let window = match wanted {
        WindowRef::Id(_) => window_for(wanted).ok_or("Nie ma już tego okna.")?,
        WindowRef::Program(name) => {
            let windows = windows_of(name);
            // SAFETY: plain calls.
            let front = unsafe { GetAncestor(GetForegroundWindow(), GA_ROOTOWNER) };
            let next = windows.contains(&front).then(|| shell::following(&windows.iter().map(|window| window.0 as isize).collect::<Vec<_>>(), front.0 as isize)).flatten().map(|id| HWND(id as *mut _));
            next.or(windows.first().copied()).ok_or(NO_WINDOW)?
        }
    };
    if bring(window) { Ok(()) } else { Err("Windows nie pozwolił pokazać tego okna.".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAIN: Screen = Screen { whole: [0, 0, 2560, 1440], free: [0, 0, 2560, 1392] };
    const LEFT: Screen = Screen { whole: [-1920, 100, 1920, 1080], free: [-1920, 100, 1920, 1040] };

    #[test]
    fn a_window_keeps_its_place_in_parts_of_the_screen() {
        for window in [[0, 0, 1280, 1392], [-1500, 200, 700, 333], [640, 696, 1920, 696]] {
            let free = if window[0] < 0 { LEFT.free } else { MAIN.free };
            assert!(pixels(share(window, free), free).iter().zip(window).all(|(one, other)| (one - other).abs() <= 1), "{window:?}");
        }
        assert_eq!(share([-50, -50, 5000, 5000], MAIN.free), [0, 0, WHOLE, WHOLE]);
        assert_eq!(moved([1280, 0, 1280, 1392], MAIN.free, LEFT.free), [-960, 100, 960, 1040]);
    }

    #[test]
    fn the_middle_of_a_window_tells_its_screen() {
        let screens = [MAIN, LEFT];
        assert_eq!([[-100, 200, 800, 600], [-900, 200, 1000, 600], [9000, 9000, 10, 10]].map(|window| screen_of(&screens, window)), [0, 1, 0]);
    }

    #[test]
    fn the_screens_of_this_computer_are_known() {
        let screens = screens();
        println!("{screens:?}, {} windows, {} for a set", open_windows().len(), remember_windows().len());
        assert!(screens.iter().all(|screen| screen.free[2] <= screen.whole[2] && screen.free[3] <= screen.whole[3]));
    }
}
