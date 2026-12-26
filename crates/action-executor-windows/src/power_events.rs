//! Tells when the computer goes to sleep, wakes up or ends the session of the user. The method comes from HubDeck (see THIRD_PARTY_NOTICES.md).

use std::ffi::c_void;
use std::sync::mpsc;
use std::thread;
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{ERROR_SUCCESS, HANDLE, HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::Power::{PowerRegisterSuspendResumeNotification, DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS};
use windows::Win32::System::Threading::SetProcessShutdownParameters;
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, GetWindowLongPtrW, RegisterClassW, SetWindowLongPtrW, DEVICE_NOTIFY_CALLBACK, GWLP_USERDATA, MSG,
    PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND, PBT_APMSUSPEND, WM_ENDSESSION, WM_QUERYENDSESSION, WNDCLASSW, WS_EX_TOOLWINDOW, WS_OVERLAPPED,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PowerEvent {
    Sleep,
    Wake,
    /// The computer shuts down or restarts, or the user signs out.
    SessionEnds,
    /// Another program has stopped the end of the session.
    SessionStays,
}

type Handler = Box<dyn Fn(PowerEvent) + Send + Sync>;

/// Programs with a higher number are told first. The usual one is 0x280, and the transport has it.
const SHUTDOWN_ORDER: u32 = 0x300;
/// An installer asks the program to close. The computer keeps working.
const CLOSE_PROGRAM: isize = 1;
const CLASS: PCWSTR = w!("MasterHubXSession");

unsafe extern "system" fn on_power(context: *const c_void, kind: u32, _: *const c_void) -> u32 {
    // SAFETY: the handler given to Windows below is never freed.
    let handler = unsafe { &*context.cast::<Handler>() };
    match kind {
        PBT_APMSUSPEND => handler(PowerEvent::Sleep),
        PBT_APMRESUMEAUTOMATIC | PBT_APMRESUMESUSPEND => handler(PowerEvent::Wake),
        _ => {}
    }
    0
}

unsafe extern "system" fn on_message(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    // SAFETY: the pointer is set right after the window is made, and the handler is never freed.
    let tell = |event| if let Some(handler) = unsafe { (GetWindowLongPtrW(window, GWLP_USERDATA) as *const Handler).as_ref() } { handler(event) };
    match message {
        // The main window ends the program as soon as it hears WM_ENDSESSION, so the question is the last safe moment.
        WM_QUERYENDSESSION => {
            if lparam.0 & CLOSE_PROGRAM == 0 { tell(PowerEvent::SessionEnds); }
            LRESULT(1)
        }
        WM_ENDSESSION => {
            if wparam.0 == 0 { tell(PowerEvent::SessionStays); }
            LRESULT(0)
        }
        // SAFETY: the message of this window, passed on as it came.
        _ => unsafe { DefWindowProcW(window, message, wparam, lparam) },
    }
}

/// Calls `handler` until the program ends. Windows waits for it before the computer sleeps or shuts down, so it has to be quick.
pub fn watch(handler: impl Fn(PowerEvent) + Send + Sync + 'static) -> Result<(), String> {
    let handler: Handler = Box::new(handler);
    let handler: &'static Handler = Box::leak(Box::new(handler));
    listen(handler)?;
    // SAFETY: numbers only. Without it the transport could be closed too early to darken the modules.
    let _ = unsafe { SetProcessShutdownParameters(SHUTDOWN_ORDER, 0) };
    let settings = Box::leak(Box::new(DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS { Callback: Some(on_power), Context: std::ptr::from_ref(handler).cast_mut().cast() }));
    let mut registration = std::ptr::null_mut();
    // SAFETY: the settings and the handler are never freed.
    let result = unsafe { PowerRegisterSuspendResumeNotification(DEVICE_NOTIFY_CALLBACK, HANDLE(std::ptr::from_mut(settings).cast()), &mut registration) };
    if result == ERROR_SUCCESS { Ok(()) } else { Err(format!("sleep is not announced: {result:?}")) }
}

/// Makes an invisible window with a thread of its own, because Windows announces the end of the session only to windows.
fn listen(handler: &'static Handler) -> Result<isize, String> {
    let (sender, receiver) = mpsc::channel();
    thread::spawn(move || {
        // SAFETY: the name of the class, the procedure and the handler live as long as the program.
        unsafe {
            RegisterClassW(&WNDCLASSW { lpfnWndProc: Some(on_message), lpszClassName: CLASS, ..Default::default() });
            let window = match CreateWindowExW(WS_EX_TOOLWINDOW, CLASS, w!("MasterHUB X"), WS_OVERLAPPED, 0, 0, 0, 0, None, None, None, None) {
                Ok(window) => window,
                Err(error) => { let _ = sender.send(Err(format!("the end of the session is not announced: {error}"))); return; }
            };
            SetWindowLongPtrW(window, GWLP_USERDATA, std::ptr::from_ref(handler) as isize);
            let _ = sender.send(Ok(window.0 as isize));
            let mut message = MSG::default();
            while GetMessageW(&mut message, None, 0, 0).as_bool() { DispatchMessageW(&message); }
        }
    });
    receiver.recv().map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use windows::Win32::UI::WindowsAndMessaging::{IsWindowVisible, SendMessageW};

    #[test]
    fn the_end_of_the_session_is_announced_and_can_be_taken_back() {
        let heard = Arc::new(Mutex::new(Vec::new()));
        let list = Arc::clone(&heard);
        let handler: Handler = Box::new(move |event| list.lock().unwrap().push(event));
        let handler: &'static Handler = Box::leak(Box::new(handler));
        let window = HWND(listen(handler).unwrap() as *mut c_void);
        // SAFETY: the window was made above and stays until the end of the test.
        let send = |message, wparam, lparam| unsafe { SendMessageW(window, message, Some(WPARAM(wparam)), Some(LPARAM(lparam))).0 };
        assert!(!unsafe { IsWindowVisible(window) }.as_bool());
        assert_eq!(send(WM_QUERYENDSESSION, 0, CLOSE_PROGRAM), 1);
        assert!(heard.lock().unwrap().is_empty());
        assert_eq!(send(WM_QUERYENDSESSION, 0, 0), 1, "a shutdown is never held up");
        send(WM_ENDSESSION, 0, 0);
        send(WM_ENDSESSION, 1, 0);
        assert_eq!(*heard.lock().unwrap(), [PowerEvent::SessionEnds, PowerEvent::SessionStays]);
    }
}
