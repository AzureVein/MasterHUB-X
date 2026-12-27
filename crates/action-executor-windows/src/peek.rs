//! A large picture of another window over the screen, for as long as a key is held. The window itself does not move.
//!
//! Based on `peek.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::arrange::{window_for, Rect};
use action_engine::WindowRef;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use windows::core::w;
use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{
    DwmQueryThumbnailSourceSize, DwmRegisterThumbnail, DwmSetWindowAttribute, DwmUnregisterThumbnail, DwmUpdateThumbnailProperties, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DWM_THUMBNAIL_PROPERTIES, DWM_TNP_RECTDESTINATION,
    DWM_TNP_SOURCECLIENTAREAONLY, DWM_TNP_VISIBLE,
};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, GetStockObject, MonitorFromWindow, BLACK_BRUSH, HBRUSH, MONITORINFO, MONITOR_DEFAULTTOPRIMARY};
use windows::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetForegroundWindow, PeekMessageW, RegisterClassW, SetLayeredWindowAttributes, SetWindowPos, HWND_TOPMOST, LWA_ALPHA, MSG, PM_REMOVE, SWP_NOACTIVATE, SWP_SHOWWINDOW, WNDCLASSW,
    WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
};

const FADE: Duration = Duration::from_millis(90);
/// A release may get lost, for example when the module is unplugged.
const LONGEST: Duration = Duration::from_secs(60);
/// Percent of the free part of the screen.
const SIZE: i32 = 80;

static SHOWN: Mutex<Option<Sender<()>>> = Mutex::new(None);

/// Shows the window until the next call. It takes neither the keyboard nor clicks.
pub(crate) fn peek(wanted: Option<&WindowRef>) -> Result<(), String> {
    let mut shown = SHOWN.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    // The end of the channel ends the picture.
    *shown = None;
    let Some(wanted) = wanted else { return Ok(()) };
    let window = window_for(wanted).ok_or("Ten program nie ma teraz okna.")?.0 as isize;
    let (sender, receiver) = mpsc::channel();
    thread::spawn(move || if let Err(error) = show(window, &receiver) { eprintln!("[PEEK] {}", error.message()); });
    *shown = Some(sender);
    Ok(())
}

unsafe extern "system" fn on_message(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    // SAFETY: passes on exactly what came.
    unsafe { DefWindowProcW(window, message, wparam, lparam) }
}

struct Pane { window: HWND, picture: Option<isize> }

impl Pane {
    fn open() -> windows::core::Result<Self> {
        // SAFETY: a second registration of the class only fails, the names are static, and the window goes away on this thread.
        unsafe {
            let class = WNDCLASSW { lpfnWndProc: Some(on_message), lpszClassName: w!("MasterHubXPeek"), hbrBackground: HBRUSH(GetStockObject(BLACK_BRUSH).0), ..Default::default() };
            RegisterClassW(&class);
            let style = WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED | WS_EX_TRANSPARENT;
            let pane = Self { window: CreateWindowExW(style, class.lpszClassName, w!("MasterHUB X peek"), WS_POPUP, -30_000, -30_000, 10, 10, None, None, None, None)?, picture: None };
            pane.fade(0.0);
            Ok(pane)
        }
    }

    fn fade(&self, seen: f32) {
        // SAFETY: a plain call on our own window.
        let _ = unsafe { SetLayeredWindowAttributes(self.window, COLORREF(0), (seen.clamp(0.0, 1.0) * 255.0) as u8, LWA_ALPHA) };
    }

    fn pump(&self) {
        let mut message = MSG::default();
        // SAFETY: only messages of this thread.
        unsafe { while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() { DispatchMessageW(&message); } }
    }
}

impl Drop for Pane {
    fn drop(&mut self) {
        // SAFETY: both belong to this thread and go away once.
        unsafe {
            if let Some(picture) = self.picture { let _ = DwmUnregisterThumbnail(picture); }
            let _ = DestroyWindow(self.window);
        }
    }
}

/// In the middle of the free area, never larger than the window itself.
fn placed((width, height): (i32, i32), [left, top, w, h]: Rect) -> Rect {
    let scale = (f64::from(w * SIZE / 100) / f64::from(width.max(1))).min(f64::from(h * SIZE / 100) / f64::from(height.max(1))).min(1.0);
    let (width, height) = ((f64::from(width) * scale) as i32, (f64::from(height) * scale) as i32);
    [left + (w - width) / 2, top + (h - height) / 2, width, height]
}

fn show(window: isize, end: &Receiver<()>) -> windows::core::Result<()> {
    // SAFETY: for this thread only. The structures tell their sizes and outlive the calls.
    let pane = unsafe {
        SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        let _ = GetMonitorInfoW(MonitorFromWindow(GetForegroundWindow(), MONITOR_DEFAULTTOPRIMARY), &mut info);
        let mut pane = Pane::open()?;
        let picture = DwmRegisterThumbnail(pane.window, HWND(window as *mut _))?;
        pane.picture = Some(picture);
        let size = DwmQueryThumbnailSourceSize(picture)?;
        let free = info.rcWork;
        let [left, top, width, height] = placed((size.cx, size.cy), [free.left, free.top, free.right - free.left, free.bottom - free.top]);
        let settings = DWM_THUMBNAIL_PROPERTIES {
            dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE | DWM_TNP_SOURCECLIENTAREAONLY,
            rcDestination: RECT { left: 0, top: 0, right: width, bottom: height }, fVisible: true.into(), fSourceClientAreaOnly: false.into(), ..Default::default()
        };
        DwmUpdateThumbnailProperties(picture, &settings)?;
        let round = DWMWCP_ROUND;
        let _ = DwmSetWindowAttribute(pane.window, DWMWA_WINDOW_CORNER_PREFERENCE, (&raw const round).cast(), size_of_val(&round) as u32);
        SetWindowPos(pane.window, Some(HWND_TOPMOST), left, top, width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW)?;
        pane
    };
    let start = Instant::now();
    let seen = |since: Instant| since.elapsed().as_secs_f32() / FADE.as_secs_f32();
    while start.elapsed() < LONGEST {
        pane.fade(seen(start));
        pane.pump();
        if !matches!(end.recv_timeout(Duration::from_millis(if start.elapsed() < FADE { 8 } else { 40 })), Err(RecvTimeoutError::Timeout)) { break; }
    }
    let (from, end) = (seen(start).min(1.0), Instant::now());
    while end.elapsed() < FADE {
        pane.fade(from * (1.0 - seen(end)));
        pane.pump();
        thread::sleep(Duration::from_millis(8));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_picture_is_in_the_middle_and_not_larger_than_the_window() {
        assert_eq!(placed((400, 300), [0, 0, 1920, 1000]), [760, 350, 400, 300]);
        assert_eq!(placed((3840, 2000), [100, 0, 1920, 1000]), [292, 100, 1536, 800]);
        assert!(peek(Some(&WindowRef::Id(1))).is_err() && peek(None).is_ok());
    }
}
