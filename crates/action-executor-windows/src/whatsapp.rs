//! The WhatsApp application: its window, chats and shortcuts, and the number on its button on the taskbar.
//! Only documented ways are used. Nothing is sent without the user, and no message is read.

use crate::programs::{program_of, windows_of_programs};
use crate::{claude, input, shell};
use action_engine::WhatsAppTask;
use std::thread;
use std::time::{Duration, Instant};
use windows::core::{w, BSTR};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::System::Registry::{RegCloseKey, RegOpenKeyExW, HKEY, HKEY_CLASSES_ROOT, KEY_READ};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::{CUIAutomation, IUIAutomation, TreeScope_Descendants, UIA_AutomationIdPropertyId};
use windows::Win32::UI::WindowsAndMessaging::{FindWindowW, GetForegroundWindow};

/// The current application and the older one.
const PROGRAMS: [&str; 2] = ["whatsapp.root.exe", "whatsapp.exe"];
/// What the taskbar calls the button of the application from the Microsoft Store.
const BUTTON: &str = "Appid: 5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App";
/// Starting takes a few seconds.
const START: Duration = Duration::from_secs(10);
/// The page inside a new window is ready later than the window itself.
const LOAD: Duration = Duration::from_millis(1500);
/// The page gets the keyboard a moment after its window.
const SETTLE: Duration = Duration::from_millis(250);

pub fn perform(task: &WhatsAppTask) -> Result<(), String> {
    match task {
        WhatsAppTask::Show => bring().map(|_| ()),
        // The application shows the chat and writes the text there. The user sends it.
        WhatsAppTask::Chat { number, text } => shell::execute(&chat_link(number, text, is_installed()), "", None).map_err(|_| "Nie udało się otworzyć WhatsApp.".into()),
        WhatsAppTask::Keys(keys) => {
            let window = bring()?;
            thread::sleep(SETTLE);
            // SAFETY: a plain call. The keys must not go to another program.
            if unsafe { GetForegroundWindow() } != window { return Err(HIDDEN.into()); }
            input::press(keys)
        }
    }
}

const HIDDEN: &str = "Windows nie pozwolił pokazać okna WhatsApp.";

/// The application, or the official page when it is not on this computer.
fn chat_link(number: &str, text: &str, installed: bool) -> String {
    let text = claude::encode(text);
    if installed { format!("whatsapp://send?phone={number}{}", if text.is_empty() { text } else { format!("&text={text}") }) }
    else { format!("https://wa.me/{number}{}", if text.is_empty() { text } else { format!("?text={text}") }) }
}

/// Whether some program opens the links of WhatsApp.
pub fn is_installed() -> bool {
    let mut key = HKEY::default();
    // SAFETY: a valid place for the key, which is closed.
    unsafe {
        let found = RegOpenKeyExW(HKEY_CLASSES_ROOT, w!("whatsapp"), None, KEY_READ, &mut key).is_ok();
        if found { let _ = RegCloseKey(key); }
        found
    }
}

fn window() -> Option<HWND> { windows_of_programs().into_iter().find(|window| program_of(*window).is_some_and(|program| PROGRAMS.contains(&program.as_str()))) }

/// Shows the window, and starts the application when it has none.
fn bring() -> Result<HWND, String> {
    if let Some(window) = window() { return if claude::bring(window) { Ok(window) } else { Err(HIDDEN.into()) }; }
    if !is_installed() { return Err("Nie znaleziono aplikacji WhatsApp. Zainstaluj ją ze sklepu Microsoft Store.".into()); }
    shell::execute("whatsapp://", "", None).map_err(|_| "Nie udało się otworzyć WhatsApp.")?;
    let from = Instant::now();
    while from.elapsed() < START {
        thread::sleep(SETTLE);
        if let Some(window) = window() {
            thread::sleep(LOAD);
            return if claude::bring(window) { Ok(window) } else { Err(HIDDEN.into()) };
        }
    }
    Err("Okno WhatsApp jeszcze się nie pokazało. Spróbuj za chwilę.".into())
}

/// Reads the number of unread chats from the button on the taskbar, as programs for people who do not see the screen do.
#[derive(Default)]
pub struct UnreadWatcher(Option<IUIAutomation>);

impl UnreadWatcher {
    /// `None` when the button is not on the taskbar.
    pub fn now(&mut self) -> Option<u32> {
        // SAFETY: plain COM calls on a thread prepared with `init_thread`. A taskbar that is gone only gives errors.
        unsafe {
            if self.0.is_none() { self.0 = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).ok(); }
            let automation = self.0.as_ref()?;
            let bar = automation.ElementFromHandle(FindWindowW(w!("Shell_TrayWnd"), None).ok()?).ok()?;
            let is_button = automation.CreatePropertyCondition(UIA_AutomationIdPropertyId, &VARIANT::from(BSTR::from(BUTTON))).ok()?;
            let button = bar.FindFirst(TreeScope_Descendants, &is_button).ok()?;
            Some(count_in(&button.CurrentHelpText().ok()?.to_string()))
        }
    }
}

/// `Stan: 3 elementy` in the language of Windows. Nothing is written there without unread chats.
fn count_in(text: &str) -> u32 {
    let digits: String = text.chars().skip_while(|letter| !letter.is_ascii_digit()).take_while(char::is_ascii_digit).collect();
    digits.parse().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_taskbar_tells_the_number() {
        assert_eq!(["", "Stan: 1 element", "Status: 12 items", "Stan: 99+ elementów", "Status: new"].map(count_in), [0, 1, 12, 99, 0]);
    }

    #[test]
    fn a_link_has_the_whole_text() {
        assert_eq!(chat_link("48600000000", "Cześć & do 5?\nOK", true), "whatsapp://send?phone=48600000000&text=Cze%C5%9B%C4%87%20%26%20do%205%3F%0AOK");
        assert_eq!(chat_link("48600000000", "", true), "whatsapp://send?phone=48600000000");
        assert_eq!(chat_link("48600000000", "Hi", false), "https://wa.me/48600000000?text=Hi");
    }

    #[test]
    #[ignore = "prints what the taskbar of this computer shows"]
    fn unread_now() {
        crate::init_thread();
        let from = Instant::now();
        let mut watcher = UnreadWatcher::default();
        println!("installed={} window={} unread={:?} in {:?}, again in {:?}", is_installed(), window().is_some(), watcher.now(), from.elapsed(), { let from = Instant::now(); watcher.now(); from.elapsed() });
    }
}
