//! Notices a screenshot. Nothing else in the clipboard is read: the program that has copied and the kinds of data are asked for first.
//!
//! Based on `clips.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::programs::{file_name, process_file};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::thread;
use std::time::{Duration, Instant};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::HGLOBAL;
use windows::Win32::System::DataExchange::{CloseClipboard, GetClipboardData, GetClipboardOwner, GetClipboardSequenceNumber, IsClipboardFormatAvailable, OpenClipboard, RegisterClipboardFormatW};
use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;

const PROGRAMS: [&str; 10] = ["snippingtool", "screenclippinghost", "screensketch", "lightshot", "sharex", "greenshot", "flameshot", "snagit32", "snagiteditor", "picpick"];
/// A bitmap without its file header.
const CF_DIB: u32 = 8;
const CF_UNICODETEXT: u32 = 13;
const CF_HDROP: u32 = 15;
/// A picture from a page or a document comes with one of these, and the last one marks what nobody should look at.
const NOT_SCREENSHOT: [PCWSTR; 3] = [w!("HTML Format"), w!("Rich Text Format"), w!("ExcludeClipboardContentFromMonitorProcessing")];
/// A copy is still being written, or another program holds the clipboard.
const TRIES: u8 = 8;
/// Windows may report the same copy again, for example when the program that made it closes.
const REPEATED: Duration = Duration::from_secs(5);
const LARGEST: usize = 128 * 1024 * 1024;
const FILE_HEADER: usize = 14;

#[derive(Debug, PartialEq, Eq)]
pub enum Copied {
    /// The picture as a BMP file.
    Screenshot(Vec<u8>),
    Other,
}

/// Remembers which copy it has already seen.
#[derive(Default)]
pub struct ClipboardWatcher { seen: Option<u32>, tries: u8, last: Option<(Instant, u64)> }

impl ClipboardWatcher {
    /// What has been copied since the last call. The first call only learns what is there.
    pub fn next(&mut self) -> Option<Copied> {
        // SAFETY: a plain call.
        let now = unsafe { GetClipboardSequenceNumber() };
        let seen = self.seen.replace(now)?;
        if seen != now { self.tries = TRIES; }
        if self.tries == 0 { return None; }
        if !is_screenshot() { self.tries = 0; self.last = None; return Some(Copied::Other); }
        let Some(picture) = read() else {
            self.tries -= 1;
            return (self.tries == 0).then_some(Copied::Other);
        };
        self.tries = 0;
        let mut hasher = DefaultHasher::new();
        picture.hash(&mut hasher);
        let hash = hasher.finish();
        if self.last.is_some_and(|(at, known)| known == hash && at.elapsed() < REPEATED) { return None; }
        self.last = Some((Instant::now(), hash));
        Some(Copied::Screenshot(picture))
    }
}

fn takes_screenshots(file: &str) -> bool { PROGRAMS.contains(&file_name(file).to_lowercase().trim_end_matches(".exe")) }

fn is_screenshot() -> bool {
    let mut process = 0;
    // SAFETY: plain calls with a valid place for the process id.
    unsafe { if let Ok(owner) = GetClipboardOwner() { GetWindowThreadProcessId(owner, Some(&mut process)); } }
    match process_file(process) {
        Some(file) => takes_screenshots(&file),
        // The Snipping Tool gives the clipboard up soon after it has copied, and the Print Screen key has no program at all.
        None => is_only_a_picture(),
    }
}

fn is_only_a_picture() -> bool {
    // SAFETY: plain calls with static names.
    let has = |format| unsafe { IsClipboardFormatAvailable(format) }.is_ok();
    has(CF_DIB) && !has(CF_UNICODETEXT) && !has(CF_HDROP) && !NOT_SCREENSHOT.iter().any(|name| has(unsafe { RegisterClipboardFormatW(*name) }))
}

fn read() -> Option<Vec<u8>> {
    // Another program may use the clipboard right now.
    let opened = (0..20).any(|_| {
        // SAFETY: closed below, on the same thread.
        let opened = unsafe { OpenClipboard(None) }.is_ok();
        if !opened { thread::sleep(Duration::from_millis(15)); }
        opened
    });
    if !opened { return None; }
    // SAFETY: the clipboard is open; the block belongs to it and is only read, within its size, while it is locked.
    unsafe {
        let copy = GetClipboardData(CF_DIB).ok().and_then(|data| {
            let block = HGLOBAL(data.0);
            let size = GlobalSize(block);
            if size == 0 || size > LARGEST { return None; }
            let start = GlobalLock(block).cast::<u8>();
            if start.is_null() { return None; }
            let bytes = std::slice::from_raw_parts(start, size).to_vec();
            let _ = GlobalUnlock(block);
            Some(bytes)
        });
        let _ = CloseClipboard();
        bitmap_file(&copy?)
    }
}

/// Adds the header that a BMP file starts with. The window reads such files.
fn bitmap_file(dib: &[u8]) -> Option<Vec<u8>> {
    const BITFIELDS: u32 = 3;
    let number = |at: usize| dib.get(at..at + 4).and_then(|bytes| bytes.try_into().ok()).map(u32::from_le_bytes);
    let (header, bits, compression, colors) = (number(0)?, number(12)? >> 16, number(16)?, number(32)?);
    if header < 40 || !matches!(bits, 24 | 32) || !matches!(compression, 0 | BITFIELDS) { return None; }
    let masks = if header == 40 && compression == BITFIELDS { 12 } else { 0 };
    let pixels = FILE_HEADER as u32 + header.checked_add(masks)?.checked_add(colors.checked_mul(4)?)?;
    let size = u32::try_from(FILE_HEADER + dib.len()).ok()?;
    if pixels >= size { return None; }
    let mut file = Vec::with_capacity(FILE_HEADER + dib.len());
    file.extend(b"BM");
    file.extend(size.to_le_bytes());
    file.extend([0; 4]);
    file.extend(pixels.to_le_bytes());
    file.extend(dib);
    Some(file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_screenshot_program_makes_a_screenshot() {
        assert!(takes_screenshots(r"c:\x\SnippingTool.exe") && takes_screenshots("sharex.exe"));
        assert!(!takes_screenshots("chrome.exe") && !takes_screenshots("keepass.exe") && !takes_screenshots(""));
    }

    #[test]
    fn a_copied_picture_becomes_a_file() {
        let mut dib = vec![0u8; 40 + 12 + 4];
        dib[0] = 40;
        dib[14] = 32;
        dib[16] = 3;
        let file = bitmap_file(&dib).unwrap();
        assert_eq!((&file[..2], file[10], file.len()), (&b"BM"[..], 14 + 40 + 12, 14 + 56));
        assert_eq!(bitmap_file(&dib[..20]), None);
        dib[14] = 8;
        assert_eq!(bitmap_file(&dib), None);
    }

    #[test]
    #[ignore = "asks about the clipboard, reads nothing from it"]
    fn the_first_look_only_learns() {
        let mut watcher = ClipboardWatcher::default();
        assert_eq!((watcher.next(), watcher.next()), (None, None));
        println!("a picture without its program: {}", is_only_a_picture());
    }
}
