//! The avatar of Muse, the application of Meta, read from its own window.
//!
//! The window tells programs for people who do not see the screen where the picture is, and only that place is read. Nothing else of the window is looked at.

use crate::arrange::Rect;
use crate::pictures::{film, Picture};
use crate::programs::windows_of;
use std::time::Duration;
use windows::core::Result as Win;
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::{CUIAutomation, IUIAutomation, TreeScope_Descendants, UIA_ControlTypePropertyId, UIA_GroupControlTypeId, UIA_ImageControlTypeId};
use windows::Win32::UI::WindowsAndMessaging::{GetWindow, GetWindowRect, IsIconic, SetWindowPos, GW_HWNDPREV, HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE};

const PROGRAM: &str = "muse.root.exe";
/// The dial shows a picture of this size.
pub const AVATAR: u32 = 240;
/// One that is smaller stands next to a message and does not move.
const LEAST: i32 = 48;

/// Whether an element is the avatar: its name says so in the languages of the application, and it is about as wide as high.
fn is_avatar(name: &str, [_, _, width, height]: Rect) -> bool {
    let name = name.to_lowercase();
    ["avatar", "awatar"].iter().any(|word| name.contains(word)) && width >= LEAST && height >= LEAST && (width - height).abs() * 10 <= width
}

/// The place of the largest avatar on the screen, and whether a pencil lies over its corner. The window for sharing has the avatar large, moving and without a pencil, as a group and not as a picture.
fn place(window: HWND) -> Win<Option<(Rect, bool)>> {
    // SAFETY: calls on counted objects. An element that is gone only gives an error.
    unsafe {
        let ui: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
        let one_of = |kind: i32| ui.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(kind));
        let any = ui.CreateOrCondition(&one_of(UIA_ImageControlTypeId.0)?, &one_of(UIA_GroupControlTypeId.0)?)?;
        let all = ui.ElementFromHandle(window)?.FindAll(TreeScope_Descendants, &any)?;
        let mut best: Option<(Rect, bool)> = None;
        for index in 0..all.Length()? {
            let Ok(one) = all.GetElement(index) else { continue };
            let (Ok(name), Ok(at)) = (one.CurrentName(), one.CurrentBoundingRectangle()) else { continue };
            let at = [at.left, at.top, at.right - at.left, at.bottom - at.top];
            if one.CurrentIsOffscreen().is_ok_and(|hidden| hidden.as_bool()) || !is_avatar(&name.to_string(), at) { continue; }
            if best.is_none_or(|(best, _)| at[2] > best[2]) { best = Some((at, one.CurrentControlType()? == UIA_ImageControlTypeId)); }
        }
        Ok(best)
    }
}

/// Holds a window above the others without giving it the keyboard, and puts it back where it was. A covered window stops moving.
struct Raised { window: HWND, above: Option<HWND> }

impl Raised {
    fn new(window: HWND) -> Self {
        // SAFETY: plain calls.
        let above = unsafe { GetWindow(window, GW_HWNDPREV) }.ok();
        let raised = Self { window, above };
        raised.put(HWND_TOPMOST);
        raised
    }

    fn put(&self, after: HWND) {
        // SAFETY: neither the place nor the size changes.
        let _ = unsafe { SetWindowPos(self.window, Some(after), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE) };
    }
}

impl Drop for Raised {
    fn drop(&mut self) {
        self.put(HWND_NOTOPMOST);
        if let Some(above) = self.above { self.put(above); }
    }
}

pub fn has_muse() -> bool { !windows_of(PROGRAM).is_empty() }

/// Pictures of the avatar with this time between them, or only one when it stands still. Also tells whether a pencil lies over them.
pub fn film_avatar(length: Duration, gap: Duration) -> Result<(Vec<Picture>, bool), String> {
    std::thread::spawn(move || {
        crate::init_thread();
        crate::pictures::prepare_thread();
        let window = *windows_of(PROGRAM).first().ok_or("Muse nie jest uruchomiona.")?;
        // SAFETY: a plain call.
        if unsafe { IsIconic(window) }.as_bool() { return Err("Okno Muse jest zwinięte. Pokaż je i spróbuj jeszcze raz.".into()); }
        let (at, pencil) = place(window).ok().flatten().ok_or("Nie widać awatara w oknie Muse. Otwórz tam „Udostępnij mojego awatara” i spróbuj jeszcze raz.")?;
        let _raised = Raised::new(window);
        // The window needs a moment to draw again.
        std::thread::sleep(Duration::from_millis(600));
        let mut frame = RECT::default();
        // SAFETY: the place outlives the calls.
        unsafe { GetWindowRect(window, &mut frame) }.map_err(|error| error.message())?;
        film(window, [at[0] - frame.left, at[1] - frame.top, at[2], at[3]], AVATAR as i32, length, gap).map_err(|error| error.message()).map(|film| (only_moving(film), pencil))
    }).join().map_err(|_| "Windows nie dał obrazu tego okna.".to_string())?
}

fn only_moving(mut film: Vec<Picture>) -> Vec<Picture> {
    if film.first().is_some_and(|first| film.iter().all(|picture| picture.looks_like(first))) { film.truncate(1); }
    film
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_large_round_picture_is_the_avatar() {
        assert!(is_avatar("Awatar Muse", [0, 0, 128, 128]) && is_avatar("Muse avatar", [5, 5, 75, 74]));
        assert!(!is_avatar("Awatar Muse", [0, 0, 24, 24]) && !is_avatar("Avatar banner", [0, 0, 300, 80]) && !is_avatar("Photo", [0, 0, 128, 128]));
    }

    #[test]
    fn a_still_avatar_is_one_picture() {
        let one = |value: u8| Picture::new(1, 1, vec![value; 4]);
        assert_eq!([only_moving(vec![one(9), one(10), one(9)]).len(), only_moving(vec![one(9), one(90)]).len(), only_moving(Vec::new()).len()], [1, 2, 0]);
    }

    /// Writes nothing but one picture into the folder of `AVATAR_TO`, for looking at it.
    #[test]
    #[ignore = "needs Muse with its avatar in the window"]
    fn real_avatar() {
        let from = std::time::Instant::now();
        let (film, pencil) = film_avatar(Duration::from_secs(8), Duration::from_millis(33)).unwrap();
        println!("{} pictures, pencil {pencil}, in {} ms", film.len(), from.elapsed().as_millis());
        let differ = |a: &Picture, b: &Picture| a.file().iter().zip(b.file()).map(|(a, b)| u64::from(a.abs_diff(b))).sum::<u64>() / 1000;
        println!("to the one before: {:?}", film.windows(2).take(60).map(|two| differ(&two[0], &two[1])).collect::<Vec<_>>());
        println!("to the first: {:?}", film.iter().map(|one| differ(&film[0], one)).collect::<Vec<_>>());
        if let Ok(to) = std::env::var("AVATAR_TO") { for at in [0, film.len() / 4, film.len() / 2, film.len() * 3 / 4] { std::fs::write(format!("{to}/avatar{at}.bmp"), film[at].file()).unwrap(); } }
    }
}
