//! Records the keyboard in any program and the mouse in one field of the application, only between the start and the end that the user chooses. Nothing leaves the application.

use crate::input::OWN_INPUT;
use action_engine::{balanced, Held, InputEvent, MouseButton};
use std::cell::RefCell;
use std::sync::{mpsc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Instant;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{GetCurrentProcessId, GetCurrentThreadId};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, RegisterHotKey, HOT_KEY_MODIFIERS, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetAncestor, GetMessageW, GetWindowThreadProcessId, PostQuitMessage, PostThreadMessageW, SetTimer, SetWindowsHookExW, UnhookWindowsHookEx, WindowFromPoint, GA_ROOT,
    HHOOK, KBDLLHOOKSTRUCT, LLKHF_EXTENDED, LLKHF_UP, MSG, MSLLHOOKSTRUCT, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_HOTKEY, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN, WM_MBUTTONUP,
    WM_MOUSEHWHEEL, WM_MOUSEWHEEL, WM_QUIT, WM_RBUTTONDOWN, WM_RBUTTONUP, WM_TIMER, WM_XBUTTONDOWN, WM_XBUTTONUP,
};

/// The same limit is in src/macros.ts.
const EVENT_LIMIT: usize = 3000;
const TIME_LIMIT_MS: u32 = 10 * 60 * 1000;
const F9: u32 = 0x78;
const MODIFIERS: [u32; 8] = [0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5, 0x5B, 0x5C];
/// Windows adds this Ctrl to the right Alt by itself, also while playing.
const ALT_GR_CTRL: u32 = 0x21D;

struct Capture { events: Vec<InputEvent>, last: Instant, on_event: Box<dyn Fn(InputEvent)> }

/// Left, top, right and bottom in pixels of the window.
static CLICK_AREA: Mutex<[i32; 4]> = Mutex::new([0; 4]);

/// Only clicks in this part of the window of the application are recorded. Other clicks only switch windows or end the recording.
pub fn set_click_area(area: [i32; 4]) {
    *CLICK_AREA.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = area;
}

thread_local! { static CAPTURE: RefCell<Option<Capture>> = const { RefCell::new(None) }; }

/// A thread that waits for messages of Windows.
struct MessageThread { id: u32, handle: JoinHandle<()> }

impl MessageThread {
    /// `prepare` runs first. Its error is returned from here.
    fn start<T: 'static>(prepare: impl FnOnce() -> Result<T, String> + Send + 'static, mut on_message: impl FnMut(u32) + Send + 'static, end: impl FnOnce(T) + Send + 'static) -> Result<Self, String> {
        let (sender, ready) = mpsc::channel();
        let handle = thread::spawn(move || {
            let prepared = match prepare() {
                // SAFETY: a plain call without pointers.
                Ok(prepared) => { let _ = sender.send(Ok(unsafe { GetCurrentThreadId() })); prepared }
                Err(message) => { let _ = sender.send(Err(message)); return; }
            };
            let mut message = MSG::default();
            // SAFETY: `message` is valid for the call. Zero means the end and a negative value an error.
            while unsafe { GetMessageW(&mut message, None, 0, 0) }.0 > 0 { on_message(message.message); }
            end(prepared);
        });
        let id = ready.recv().map_err(|_| "Nie udało się włączyć nagrywania: nieznany błąd".to_string())??;
        Ok(Self { id, handle })
    }

    fn stop(&self) {
        // SAFETY: the message has no pointers. A thread that has already ended is not an error here.
        if !self.handle.is_finished() { let _ = unsafe { PostThreadMessageW(self.id, WM_QUIT, WPARAM(0), LPARAM(0)) }; }
    }
}

/// Ends when it is stopped, after Ctrl + Shift + F9 or at a limit.
pub struct Recording(MessageThread);

impl Recording {
    /// `on_event` gets every event at once and has to be quick. `on_end` gets the whole recording. Both run on another thread.
    pub fn start(on_event: impl Fn(InputEvent) + Send + 'static, on_end: impl FnOnce(Vec<InputEvent>) + Send + 'static) -> Result<Self, String> {
        let prepare = move || {
            let hooks = Hooks::install()?;
            CAPTURE.set(Some(Capture { events: Vec::new(), last: Instant::now(), on_event: Box::new(on_event) }));
            // SAFETY: a timer of this thread, without a callback.
            unsafe { SetTimer(None, 0, TIME_LIMIT_MS, None) };
            Ok(hooks)
        };
        // SAFETY: only ends the message loop of this thread.
        let on_message = |message| if message == WM_TIMER { unsafe { PostQuitMessage(0) } };
        MessageThread::start(prepare, on_message, |hooks: Hooks| {
            drop(hooks);
            on_end(balanced(&CAPTURE.take().map(|capture| capture.events).unwrap_or_default()));
        }).map(Self)
    }

    pub fn stop(&self) { self.0.stop(); }
    pub fn is_finished(&self) -> bool { self.0.handle.is_finished() }
}

struct Hooks([HHOOK; 2]);

impl Hooks {
    fn install() -> Result<Self, String> {
        let failed = |error: windows::core::Error| format!("Nie udało się włączyć nagrywania: {}", error.message());
        // SAFETY: both functions live as long as the program, and this thread handles messages until the hooks are removed.
        unsafe {
            let module = GetModuleHandleW(None).map_err(failed)?;
            let keyboard = SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_key), Some(module.into()), 0).map_err(failed)?;
            match SetWindowsHookExW(WH_MOUSE_LL, Some(on_mouse), Some(module.into()), 0) {
                Ok(mouse) => Ok(Self([keyboard, mouse])),
                Err(error) => { let _ = UnhookWindowsHookEx(keyboard); Err(failed(error)) }
            }
        }
    }
}

impl Drop for Hooks {
    fn drop(&mut self) {
        // SAFETY: both hooks were installed by this thread and are removed once.
        for hook in self.0 { let _ = unsafe { UnhookWindowsHookEx(hook) }; }
    }
}

fn record(event: impl FnOnce(u32) -> InputEvent) {
    CAPTURE.with_borrow_mut(|capture| {
        let Some(capture) = capture else { return };
        let now = Instant::now();
        let after = u32::try_from(now.duration_since(capture.last).as_millis()).unwrap_or(u32::MAX);
        capture.last = now;
        let event = event(after);
        capture.events.push(event);
        (capture.on_event)(event);
        // SAFETY: only ends the message loop of this thread.
        if capture.events.len() == EVENT_LIMIT { unsafe { PostQuitMessage(0) }; }
    });
}

/// Whether the key or the button went down in this recording and is still down.
fn is_held(wanted: Held) -> bool {
    CAPTURE.with_borrow(|capture| capture.as_ref().is_some_and(|capture| capture.events.iter().rev()
        .find_map(|event| event.held().filter(|(held, _)| *held == wanted)).is_some_and(|(_, down)| down)))
}

fn is_down(key: i32) -> bool {
    // SAFETY: a plain call without pointers.
    unsafe { GetAsyncKeyState(key) < 0 }
}

unsafe extern "system" fn on_key(code: i32, message: WPARAM, data: LPARAM) -> LRESULT {
    if code >= 0 {
        // SAFETY: for this hook Windows passes a valid KBDLLHOOKSTRUCT.
        let info = unsafe { *(data.0 as *const KBDLLHOOKSTRUCT) };
        let up = info.flags.contains(LLKHF_UP);
        if info.dwExtraInfo != OWN_INPUT && info.scanCode != ALT_GR_CTRL {
            if info.vkCode == F9 && !up && is_down(0x11) && is_down(0x10) {
                // SAFETY: only ends the message loop of this thread.
                unsafe { PostQuitMessage(0) };
                return LRESULT(1);
            }
            let (key, extended) = (info.vkCode as u16, info.flags.contains(LLKHF_EXTENDED));
            let held = is_held(Held::Key { key, extended });
            // A release without a press belongs to a key from before the recording, and a held modifier does not need its repeats.
            if if up { held } else { !held || !MODIFIERS.contains(&info.vkCode) } {
                record(|after| InputEvent::Key { after, key, scan: info.scanCode as u16, extended, up });
            }
        }
    }
    // SAFETY: passes on exactly what came.
    unsafe { CallNextHookEx(None, code, message, data) }
}

unsafe extern "system" fn on_mouse(code: i32, message: WPARAM, data: LPARAM) -> LRESULT {
    if code >= 0 {
        // SAFETY: for this hook Windows passes a valid MSLLHOOKSTRUCT.
        let info = unsafe { *(data.0 as *const MSLLHOOKSTRUCT) };
        let high = (info.mouseData >> 16) as i16;
        let side = if high == 1 { MouseButton::X1 } else { MouseButton::X2 };
        let pressed = match message.0 as u32 {
            WM_LBUTTONDOWN => Some((MouseButton::Left, false)), WM_LBUTTONUP => Some((MouseButton::Left, true)),
            WM_RBUTTONDOWN => Some((MouseButton::Right, false)), WM_RBUTTONUP => Some((MouseButton::Right, true)),
            WM_MBUTTONDOWN => Some((MouseButton::Middle, false)), WM_MBUTTONUP => Some((MouseButton::Middle, true)),
            WM_XBUTTONDOWN => Some((side, false)), WM_XBUTTONUP => Some((side, true)),
            _ => None,
        };
        let horizontal = message.0 as u32 == WM_MOUSEHWHEEL;
        if info.dwExtraInfo != OWN_INPUT {
            match pressed {
                Some((button, up)) => if if up { is_held(Held::Button(button)) } else { in_click_area(info.pt) } { record(|after| InputEvent::Button { after, button, up }); },
                None => if (horizontal || message.0 as u32 == WM_MOUSEWHEEL) && in_click_area(info.pt) {
                    record(|after| InputEvent::Wheel { after, wheel: i32::from(high), horizontal });
                },
            }
        }
    }
    // SAFETY: passes on exactly what came.
    unsafe { CallNextHookEx(None, code, message, data) }
}

fn in_click_area(mut point: POINT) -> bool {
    let mut process = 0;
    // SAFETY: `process` and `point` are valid for the calls. A missing window gives zero.
    let own = unsafe {
        let window: HWND = GetAncestor(WindowFromPoint(point), GA_ROOT);
        GetWindowThreadProcessId(window, Some(&mut process));
        process == GetCurrentProcessId() && ScreenToClient(window, &mut point).as_bool()
    };
    let [left, top, right, bottom] = *CLICK_AREA.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    own && (left..right).contains(&point.x) && (top..bottom).contains(&point.y)
}

/// Ctrl + Shift + F9 for as long as this exists. A macro that clicks all the time could not be stopped with the mouse.
pub struct StopShortcut(MessageThread);

impl StopShortcut {
    pub fn listen(on_press: impl Fn() + Send + 'static) -> Result<Self, String> {
        let prepare = || {
            let keys: HOT_KEY_MODIFIERS = MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT;
            // SAFETY: registered for this thread, and removed by Windows when it ends.
            unsafe { RegisterHotKey(None, 1, keys, F9) }.map_err(|error| error.message())
        };
        MessageThread::start(prepare, move |message| if message == WM_HOTKEY { on_press(); }, |()| {}).map(Self)
    }
}

impl Drop for StopShortcut {
    fn drop(&mut self) { self.0.stop(); }
}
