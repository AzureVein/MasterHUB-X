//! How a program ends: waiting for its end, and hearing that the page inside its window has broken.
//!
//! Waiting for the exit code follows `guard.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2Controller, COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED, COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED};
use webview2_com::ProcessFailedEventHandler;
use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
use windows::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, WaitForSingleObject, INFINITE, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE};
use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_SHUTTINGDOWN};

/// Waits until the process is gone. `None` when it cannot be watched, for example because it is already gone.
pub fn exit_code(process: u32) -> Option<u32> {
    // SAFETY: the handle is closed once, after its last use, and the pointer is valid.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE, false, process).ok()?;
        let mut code = 0;
        let ended = WaitForSingleObject(handle, INFINITE) == WAIT_OBJECT_0 && GetExitCodeProcess(handle, &mut code).is_ok();
        let _ = CloseHandle(handle);
        ended.then_some(code)
    }
}

/// The user signs out, or the computer shuts down.
// SAFETY: a question without pointers.
pub fn session_ends() -> bool { unsafe { GetSystemMetrics(SM_SHUTTINGDOWN) != 0 } }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PageTrouble {
    /// The page is gone. Loading it again brings it back.
    Page,
    /// Everything that shows pages is gone, and only a new start of the program brings it back.
    Browser,
    /// WebView2 brings it back by itself.
    Helper,
}

fn trouble(kind: COREWEBVIEW2_PROCESS_FAILED_KIND) -> PageTrouble {
    match kind {
        COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => PageTrouble::Browser,
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => PageTrouble::Page,
        _ => PageTrouble::Helper,
    }
}

/// Has to be called on the thread of the window. `told` is called there too.
pub fn watch_page(controller: &ICoreWebView2Controller, told: impl Fn(PageTrouble) + 'static) -> Result<(), String> {
    let handler = ProcessFailedEventHandler::create(Box::new(move |_, event| {
        let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
        // SAFETY: a valid pointer, and the event lives until the end of this call.
        if let Some(event) = event { unsafe { event.ProcessFailedKind(&mut kind)?; } told(trouble(kind)); }
        Ok(())
    }));
    let mut token = 0;
    // SAFETY: the window owns the controller and calls the handler as long as it lives.
    unsafe { controller.CoreWebView2().and_then(|page| page.add_ProcessFailed(&handler, &mut token)) }.map_err(|error| error.message())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};

    #[test]
    fn the_code_of_a_finished_program_is_read() {
        let mut child = Command::new("cmd").args(["/c", "ping -n 2 127.0.0.1 >nul & exit 5"]).stdout(Stdio::null()).spawn().unwrap();
        assert_eq!(exit_code(child.id()), Some(5));
        child.wait().unwrap();
        assert!(!session_ends());
    }

    #[test]
    fn only_a_lost_browser_needs_a_new_start() {
        assert_eq!([0, 1, 2, 6].map(|kind| trouble(COREWEBVIEW2_PROCESS_FAILED_KIND(kind))), [PageTrouble::Browser, PageTrouble::Page, PageTrouble::Helper, PageTrouble::Helper]);
    }
}
