use windows::core::BOOL;
use windows::Win32::Foundation::LPARAM;
use windows::Win32::Graphics::Gdi::{EnumFontFamiliesExW, GetDC, ReleaseDC, DEFAULT_CHARSET, LOGFONTW, SYMBOL_CHARSET, TEXTMETRICW};

/// Fonts that contain pictures instead of letters, but do not say so.
const ICON_FONTS: [&str; 3] = ["MDL2", "Fluent Icons", "HoloLens"];

/// Names of the installed fonts in alphabetical order.
pub fn fonts() -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    let filter = LOGFONTW { lfCharSet: DEFAULT_CHARSET, ..Default::default() };
    // SAFETY: the callback runs only during the call, while `names` is alive, and the screen context is released once.
    unsafe {
        let screen = GetDC(None);
        EnumFontFamiliesExW(screen, &filter, Some(collect), LPARAM(&raw mut names as isize), 0);
        ReleaseDC(None, screen);
    }
    names.sort_by_key(|name| name.to_lowercase());
    names.dedup();
    names
}

unsafe extern "system" fn collect(font: *const LOGFONTW, _: *const TEXTMETRICW, _: u32, names: LPARAM) -> i32 {
    // SAFETY: Windows passes a valid font, and `names` comes from `fonts`.
    let (font, names) = unsafe { (&*font, &mut *(names.0 as *mut Vec<String>)) };
    let length = font.lfFaceName.iter().position(|&unit| unit == 0).unwrap_or(font.lfFaceName.len());
    let name = String::from_utf16_lossy(&font.lfFaceName[..length]);
    // `@` marks a version for vertical text.
    let readable = font.lfCharSet != SYMBOL_CHARSET && !name.starts_with('@') && !ICON_FONTS.iter().any(|part| name.contains(part));
    if readable && !name.is_empty() { names.push(name); }
    BOOL::from(true).0
}

#[cfg(test)]
mod tests {
    #[test]
    fn windows_fonts_are_listed_once() {
        let fonts = super::fonts();
        assert_eq!(fonts.iter().filter(|name| *name == "Arial").count(), 1);
        assert!(!fonts.iter().any(|name| name.starts_with('@') || name == "Wingdings"));
    }
}
