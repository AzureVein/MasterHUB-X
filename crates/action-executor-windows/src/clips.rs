//! The last things that were copied, only in memory and only for as long as an action needs them.
//!
//! Based on `clips.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::input;
use crate::pictures::Picture;
use action_engine::parse_shortcut;
use std::cell::RefCell;
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use std::thread;
use std::time::Duration;
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL, HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::DataExchange::{
    AddClipboardFormatListener, CloseClipboard, EmptyClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard, RegisterClipboardFormatW, RemoveClipboardFormatListener, SetClipboardData,
};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetMessageW, PostMessageW, PostQuitMessage, RegisterClassW, HWND_MESSAGE, MSG, WINDOW_EX_STYLE, WINDOW_STYLE, WM_APP, WM_CLIPBOARDUPDATE, WM_CLOSE, WM_DESTROY, WNDCLASSW,
};

const CF_DIB: u32 = 8;
const CF_UNICODETEXT: u32 = 13;
const CF_HDROP: u32 = 15;
/// Two pages of keys: each has the way back, the next page and the key that empties the list.
const LIMIT: usize = 24;
/// Some room stays for new things.
const MOST_PINNED: usize = 9;
const LARGEST: usize = 64 * 1024 * 1024;
const LARGEST_TEXT: usize = 4 * 1024 * 1024;
const LARGEST_FORM: usize = 1024 * 1024;
const ALL: usize = 120 * 1024 * 1024;
/// How much of a text the keys get.
const TITLE: usize = 80;
/// Programs mark with these what nobody should keep, for example passwords.
const PRIVATE: [PCWSTR; 2] = [w!("ExcludeClipboardContentFromMonitorProcessing"), w!("Clipboard Viewer Ignore")];
/// Zero here means the same.
const HISTORY: PCWSTR = w!("CanIncludeInClipboardHistory");
const HTML: PCWSTR = w!("HTML Format");
const RTF: PCWSTR = w!("Rich Text Format");
const WM_PUT: u32 = WM_APP + 1;
/// Side of the small picture of a copied one.
const SMALL: usize = 144;

#[derive(Clone, PartialEq)]
enum Content {
    Text { text: String, html: Option<Vec<u8>>, rtf: Option<Vec<u8>> },
    /// The list as Windows keeps it.
    Files(Vec<u8>),
    /// Without the header of a file.
    Bitmap(Vec<u8>),
}

impl Content {
    fn size(&self) -> usize {
        match self {
            Self::Text { text, html, rtf } => text.len() + html.as_ref().map_or(0, Vec::len) + rtf.as_ref().map_or(0, Vec::len),
            Self::Files(bytes) | Self::Bitmap(bytes) => bytes.len(),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ClipKind { Text, Link, Files, Picture }

/// What a key shows about a copied thing.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Clip { pub kind: ClipKind, /** The beginning of the text, or names of files. */ pub title: String, pub picture: Option<Picture>, pub pinned: bool }

/// Pinned things are before the others, and only the user lets them go.
#[derive(Clone)]
struct Kept { content: Arc<Content>, pinned: bool }
static KEPT: Mutex<Vec<Kept>> = Mutex::new(Vec::new());
static WINDOW: Mutex<Option<isize>> = Mutex::new(None);
type Put = (Arc<Content>, mpsc::Sender<Result<(), String>>);
static PUT: Mutex<Option<Put>> = Mutex::new(None);

thread_local! { static ON_COPY: RefCell<Option<Box<dyn Fn()>>> = const { RefCell::new(None) }; }

fn lock<T>(value: &'static Mutex<T>) -> MutexGuard<'static, T> { value.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

/// Listens as long as it exists. Then everything is forgotten.
pub struct ClipKeeper(isize);

impl ClipKeeper {
    pub fn start(on_copy: impl Fn() + Send + 'static) -> Result<Self, String> {
        let (sender, ready) = mpsc::channel();
        thread::spawn(move || {
            ON_COPY.set(Some(Box::new(on_copy)));
            listen(&sender);
        });
        let window = ready.recv().ok().flatten().ok_or("Nie udało się włączyć listy skopiowanych rzeczy.")?;
        *lock(&WINDOW) = Some(window);
        Ok(Self(window))
    }

    /// The pinned ones, and then the others from the newest one.
    pub fn list(&self) -> Vec<Clip> { let kept = lock(&KEPT).clone(); kept.iter().map(|kept| Clip { pinned: kept.pinned, ..describe(&kept.content) }).collect() }
}

impl Drop for ClipKeeper {
    fn drop(&mut self) {
        *lock(&WINDOW) = None;
        lock(&KEPT).clear();
        // SAFETY: our own window. Its thread closes it and ends.
        let _ = unsafe { PostMessageW(Some(HWND(self.0 as *mut _)), WM_CLOSE, WPARAM(0), LPARAM(0)) };
    }
}

/// Puts a kept thing on the clipboard and pastes it.
pub(crate) fn paste(place: usize) -> Result<(), String> {
    let content = lock(&KEPT).get(place).map(|kept| kept.content.clone()).ok_or(GONE)?;
    let window = lock(&WINDOW).ok_or("Lista skopiowanych rzeczy jest wyłączona.")?;
    let (sender, done) = mpsc::channel();
    *lock(&PUT) = Some((content, sender));
    // SAFETY: our own window.
    unsafe { PostMessageW(Some(HWND(window as *mut _)), WM_PUT, WPARAM(0), LPARAM(0)) }.map_err(|error| error.message())?;
    done.recv_timeout(Duration::from_secs(3)).map_err(|_| BUSY.to_string())??;
    input::press(&parse_shortcut("Ctrl + V")?)
}
/// Puts a text on the clipboard. Works also when nothing listens to the clipboard.
pub(crate) fn copy(text: &str) -> Result<(), String> {
    // Windows notepads and old programs expect both signs at the end of a line.
    let text = text.replace("\r\n", "\n").replace('\n', "\r\n");
    with_window(|window| write(window, &Content::Text { text, html: None, rtf: None }))
}
/// Empties the clipboard of Windows and the list. Pinned things stay on the list.
pub(crate) fn clear() -> Result<(), String> {
    with_window(|window| {
        let _clipboard = Clipboard::open(window).ok_or(BUSY)?;
        // SAFETY: the clipboard is open.
        unsafe { EmptyClipboard() }.map_err(|error| format!("Nie udało się użyć schowka: {}", error.message()))
    })?;
    lock(&KEPT).retain(|kept| kept.pinned);
    Ok(())
}
fn with_window(work: impl FnOnce(HWND) -> Result<(), String>) -> Result<(), String> {
    // SAFETY: a window only for messages, which owns the clipboard for this one change. It is made and destroyed by this thread.
    unsafe {
        let window = CreateWindowExW(WINDOW_EX_STYLE(0), w!("STATIC"), w!("MasterHUB X clipboard"), WINDOW_STYLE(0), 0, 0, 0, 0, Some(HWND_MESSAGE), None, None, None).map_err(|error| error.message())?;
        let result = work(window);
        let _ = DestroyWindow(window);
        result
    }
}
const GONE: &str = "Nie ma już tej skopiowanej rzeczy.";
const BUSY: &str = "Inny program zajmuje teraz schowek. Spróbuj jeszcze raz.";

/// Keeps a thing, or lets it go again.
pub(crate) fn pin(place: usize) -> Result<(), String> { switch_pin(&mut lock(&KEPT), place) }

fn switch_pin(kept: &mut Vec<Kept>, place: usize) -> Result<(), String> {
    let pinned = kept.get(place).ok_or(GONE)?.pinned;
    let before = kept.iter().filter(|kept| kept.pinned).count();
    if !pinned && before == MOST_PINNED { return Err(format!("Przypiętych rzeczy może być najwyżej {MOST_PINNED}. Przytrzymaj jedną z nich, aby ją odpiąć.")); }
    let mut moved = kept.remove(place);
    moved.pinned = !pinned;
    // The last of the pinned ones, or the newest of the others.
    kept.insert(if pinned { before - 1 } else { before }, moved);
    Ok(())
}

/// The same thing copied again only comes to the front.
fn keep(kept: &mut Vec<Kept>, content: Content) {
    if kept.iter().any(|kept| kept.pinned && *kept.content == content) { return; }
    kept.retain(|other| *other.content != content);
    let place = kept.iter().filter(|kept| kept.pinned).count();
    kept.insert(place, Kept { content: Arc::new(content), pinned: false });
    let mut all = 0;
    let fitting = kept.iter().take(LIMIT).take_while(|kept| { all += kept.content.size(); kept.pinned || all <= ALL }).count();
    kept.truncate(fitting.max(place + 1));
}

fn describe(content: &Content) -> Clip {
    match content {
        Content::Text { text, .. } => {
            let title: String = text.split_whitespace().scan(0, |length, word| { let fits = *length < TITLE; *length += word.chars().count() + 1; fits.then_some(word) }).collect::<Vec<_>>().join(" ").chars().take(TITLE).collect();
            let is_link = !text.trim().contains(char::is_whitespace) && ["https://", "http://"].iter().any(|start| text.trim().starts_with(start));
            Clip { kind: if is_link { ClipKind::Link } else { ClipKind::Text }, title, picture: None, pinned: false }
        }
        Content::Files(list) => {
            let names: Vec<String> = files(list).iter().map(|path| path.rsplit('\\').find(|part| !part.is_empty()).unwrap_or(path).to_string()).collect();
            Clip { kind: ClipKind::Files, title: names.join(", ").chars().take(TITLE).collect(), picture: None, pinned: false }
        }
        Content::Bitmap(bitmap) => Clip { kind: ClipKind::Picture, title: String::new(), picture: small(bitmap), pinned: false },
    }
}

/// Paths from the list of Windows: a header with the start of the names, and then each name with a zero at its end.
fn files(list: &[u8]) -> Vec<String> {
    let number = |at: usize| list.get(at..at + 4).and_then(|bytes| bytes.try_into().ok()).map(u32::from_le_bytes);
    let (Some(start), Some(wide)) = (number(0), number(16)) else { return Vec::new() };
    let names = list.get(start as usize..).unwrap_or_default();
    if wide == 0 { return names.split(|byte| *byte == 0).take_while(|name| !name.is_empty()).map(|name| String::from_utf8_lossy(name).into_owned()).collect(); }
    let units: Vec<u16> = names.chunks_exact(2).map(|pair| u16::from_le_bytes([pair[0], pair[1]])).collect();
    units.split(|unit| *unit == 0).take_while(|name| !name.is_empty()).map(String::from_utf16_lossy).collect()
}

/// The middle of the picture in a small square. Only the usual kinds of bitmaps, with 24 or 32 bits.
fn small(bitmap: &[u8]) -> Option<Picture> {
    let number = |at: usize| bitmap.get(at..at + 4).and_then(|bytes| bytes.try_into().ok()).map(i32::from_le_bytes);
    let (header, width, rows, bits, compression, colors) = (number(0)?, number(4)?, number(8)?, number(12)? >> 16, number(16)?, number(32)?);
    if header < 40 || width < 1 || rows == 0 || !matches!(bits, 24 | 32) || !matches!(compression, 0 | 3) || !(0..=256).contains(&colors) { return None; }
    let (width, height, bytes) = (width as usize, rows.unsigned_abs() as usize, bits as usize / 8);
    let start = header as usize + if header == 40 && compression == 3 { 12 } else { 0 } + colors as usize * 4;
    let line = (width * bytes).div_ceil(4) * 4;
    if bitmap.len() < start.checked_add(line.checked_mul(height)?)? { return None; }
    let side = width.min(height);
    let (left, top) = ((width - side) / 2, (height - side) / 2);
    let mut pixels = Vec::with_capacity(SMALL * SMALL * 4);
    for y in 0..SMALL {
        for x in 0..SMALL {
            // The mean of a few points, so that thin lines do not disappear.
            let mut sum = [0u32; 3];
            for (dx, dy) in [(1, 1), (3, 1), (1, 3), (3, 3)] {
                let (px, py) = (left + (x * 4 + dx) * side / (SMALL * 4), top + (y * 4 + dy) * side / (SMALL * 4));
                let at = start + if rows > 0 { height - 1 - py } else { py } * line + px * bytes;
                for (sum, value) in sum.iter_mut().zip(&bitmap[at..at + 3]) { *sum += u32::from(*value); }
            }
            pixels.extend(sum.map(|sum| (sum / 4) as u8));
            pixels.push(255);
        }
    }
    Some(Picture::new(SMALL as u32, SMALL as u32, pixels))
}

/// The open clipboard, closed at the end.
struct Clipboard;

impl Clipboard {
    fn open(window: HWND) -> Option<Self> {
        // Another program may use it right now.
        (0..20).any(|_| {
            // SAFETY: our own window, and the clipboard is closed in `drop`.
            let opened = unsafe { OpenClipboard(Some(window)) }.is_ok();
            if !opened { thread::sleep(Duration::from_millis(15)); }
            opened
        }).then_some(Self)
    }

    fn bytes(&self, format: u32, most: usize) -> Option<Vec<u8>> {
        // SAFETY: the clipboard is open. The block belongs to it and is only read, within its size, while it is locked.
        unsafe {
            let block = HGLOBAL(GetClipboardData(format).ok()?.0);
            let size = GlobalSize(block);
            if size == 0 || size > most { return None; }
            let start = GlobalLock(block).cast::<u8>();
            if start.is_null() { return None; }
            let bytes = std::slice::from_raw_parts(start, size).to_vec();
            let _ = GlobalUnlock(block);
            Some(bytes)
        }
    }
}

impl Drop for Clipboard {
    // SAFETY: pairs with the opening.
    fn drop(&mut self) { let _ = unsafe { CloseClipboard() }; }
}

fn has(format: u32) -> bool {
    // SAFETY: a plain call.
    unsafe { IsClipboardFormatAvailable(format) }.is_ok()
}

fn named(name: PCWSTR) -> u32 {
    // SAFETY: a static name.
    unsafe { RegisterClipboardFormatW(name) }
}

fn read(window: HWND) -> Option<Content> {
    let clipboard = Clipboard::open(window)?;
    // Asked before anything is read.
    if PRIVATE.iter().any(|name| has(named(*name))) { return None; }
    if has(named(HISTORY)) && clipboard.bytes(named(HISTORY), 64).is_none_or(|bytes| bytes.iter().take(4).all(|byte| *byte == 0)) { return None; }
    if has(CF_UNICODETEXT) {
        let units: Vec<u16> = clipboard.bytes(CF_UNICODETEXT, LARGEST_TEXT)?.chunks_exact(2).map(|pair| u16::from_le_bytes([pair[0], pair[1]])).take_while(|unit| *unit != 0).collect();
        if units.is_empty() { return None; }
        let form = |name| clipboard.bytes(named(name), LARGEST_FORM);
        return Some(Content::Text { text: String::from_utf16_lossy(&units), html: form(HTML), rtf: form(RTF) });
    }
    if has(CF_HDROP) { return clipboard.bytes(CF_HDROP, LARGEST_TEXT).map(Content::Files); }
    if has(CF_DIB) { return clipboard.bytes(CF_DIB, LARGEST).map(Content::Bitmap); }
    None
}

fn write(window: HWND, content: &Content) -> Result<(), String> {
    let parts: Vec<(u32, Vec<u8>)> = match content {
        Content::Text { text, html, rtf } => {
            let plain = text.encode_utf16().chain([0]).flat_map(u16::to_le_bytes).collect();
            [Some((CF_UNICODETEXT, plain)), html.clone().map(|html| (named(HTML), html)), rtf.clone().map(|rtf| (named(RTF), rtf))].into_iter().flatten().collect()
        }
        Content::Files(list) => vec![(CF_HDROP, list.clone())],
        Content::Bitmap(bitmap) => vec![(CF_DIB, bitmap.clone())],
    };
    let failed = |error: windows::core::Error| format!("Nie udało się użyć schowka: {}", error.message());
    let _clipboard = Clipboard::open(window).ok_or(BUSY)?;
    // SAFETY: the clipboard is open and belongs to our window. Windows takes each block, and one that it has not taken is released here.
    unsafe {
        EmptyClipboard().map_err(failed)?;
        for (format, bytes) in parts {
            let block = GlobalAlloc(GMEM_MOVEABLE, bytes.len()).map_err(failed)?;
            let start = GlobalLock(block).cast::<u8>();
            if start.is_null() { let _ = GlobalFree(Some(block)); return Err(failed(windows::core::Error::from_thread())); }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), start, bytes.len());
            let _ = GlobalUnlock(block);
            if let Err(error) = SetClipboardData(format, Some(HANDLE(block.0))) { let _ = GlobalFree(Some(block)); return Err(failed(error)); }
        }
    }
    Ok(())
}

fn listen(ready: &mpsc::Sender<Option<isize>>) {
    // SAFETY: a window only for messages, made, used and destroyed by this thread.
    unsafe {
        let class = WNDCLASSW { lpfnWndProc: Some(on_message), lpszClassName: w!("MasterHubXClips"), ..Default::default() };
        RegisterClassW(&class);
        let window = CreateWindowExW(WINDOW_EX_STYLE(0), class.lpszClassName, w!("MasterHUB X clips"), WINDOW_STYLE(0), 0, 0, 0, 0, Some(HWND_MESSAGE), None, None, None);
        let Some(window) = window.ok().filter(|window| AddClipboardFormatListener(*window).is_ok()) else { let _ = ready.send(None); return };
        let _ = ready.send(Some(window.0 as isize));
        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).0 > 0 { DispatchMessageW(&message); }
    }
}

unsafe extern "system" fn on_message(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match message {
        WM_CLIPBOARDUPDATE => if let Some(content) = read(window) {
            // The last copy may come after the end.
            if lock(&WINDOW).is_some_and(|own| own == window.0 as isize) {
                keep(&mut lock(&KEPT), content);
                ON_COPY.with_borrow(|on_copy| if let Some(on_copy) = on_copy { on_copy(); });
            }
        },
        WM_PUT => { let put = lock(&PUT).take(); if let Some((content, done)) = put { let _ = done.send(write(window, &content)); } }
        // SAFETY: our own window, on its own thread.
        WM_CLOSE => unsafe { let _ = RemoveClipboardFormatListener(window); let _ = DestroyWindow(window); },
        // SAFETY: ends the message loop of this thread.
        WM_DESTROY => unsafe { PostQuitMessage(0) },
        // SAFETY: passes on exactly what came.
        _ => return unsafe { DefWindowProcW(window, message, wparam, lparam) },
    }
    LRESULT(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(text: &str) -> Content { Content::Text { text: text.into(), html: None, rtf: None } }

    #[test]
    fn the_newest_ones_are_kept_once() {
        let mut kept = Vec::new();
        for number in 0..30 { keep(&mut kept, text(&number.to_string())); }
        keep(&mut kept, text("15"));
        assert_eq!((kept.len(), describe(&kept[0].content).title, describe(&kept[1].content).title), (LIMIT, "15".into(), "29".into()));
        keep(&mut kept, Content::Bitmap(vec![0; ALL]));
        assert_eq!(kept.len(), 1);
    }

    #[test]
    fn a_pinned_one_stays() {
        let mut kept = Vec::new();
        for name in ["a", "b", "c"] { keep(&mut kept, text(name)); }
        let names = |kept: &[Kept]| kept.iter().map(|kept| describe(&kept.content).title).collect::<String>();
        switch_pin(&mut kept, 2).unwrap();
        assert_eq!((names(&kept).as_str(), kept[0].pinned), ("acb", true));
        for number in 0..30 { keep(&mut kept, text(&number.to_string())); }
        keep(&mut kept, text("a"));
        assert_eq!((kept.len(), names(&kept[..2]).as_str()), (LIMIT, "a29"));
        keep(&mut kept, Content::Bitmap(vec![0; ALL]));
        assert_eq!((kept.len(), kept[0].pinned), (2, true));
        switch_pin(&mut kept, 0).unwrap();
        assert!(!kept[0].pinned && switch_pin(&mut kept, 9).is_err());
        let mut many: Vec<Kept> = (0..12).map(|number| Kept { content: Arc::new(text(&number.to_string())), pinned: number < MOST_PINNED }).collect();
        assert!(switch_pin(&mut many, 10).is_err() && switch_pin(&mut many, 1).is_ok() && switch_pin(&mut many, 10).is_ok());
    }

    #[test]
    fn a_key_says_what_was_copied() {
        assert_eq!(describe(&text("  a\r\n\tb ")), Clip { kind: ClipKind::Text, title: "a b".into(), picture: None, pinned: false });
        assert_eq!(describe(&text("https://example.com/x\r\n")).kind, ClipKind::Link);
        assert_eq!(describe(&text(&"ab ".repeat(100_000))).title.chars().count(), 80);
        let mut list = vec![0u8; 20];
        list[0] = 20;
        list[16] = 1;
        list.extend("C:\\x\\a.txt\0D:\\\0\0".encode_utf16().flat_map(u16::to_le_bytes));
        assert_eq!(describe(&Content::Files(list)).title, "a.txt, D:");
        assert_eq!(files(&[1, 2]), Vec::<String>::new());
    }

    #[test]
    fn a_copied_picture_becomes_small() {
        let mut bitmap = vec![0u8; 40];
        bitmap[0] = 40;
        bitmap[4] = 2;
        bitmap[8] = 1;
        bitmap[14] = 24;
        bitmap.extend([10, 20, 30, 10, 20, 30, 0, 0]);
        let picture = small(&bitmap).unwrap();
        assert_eq!((picture.width, picture.height, &picture.file()[54..58]), (144, 144, &[10, 20, 30, 255][..]));
        assert_eq!(small(&bitmap[..46]), None);
        bitmap[14] = 8;
        assert_eq!(small(&bitmap), None);
    }
}
