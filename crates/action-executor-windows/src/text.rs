//! Types a ready text into the program in front.

use crate::input;
use windows::Win32::Globalization::{GetDateFormatEx, GetTimeFormatEx, DATE_SHORTDATE, TIME_NOSECONDS};
use windows::core::PCWSTR;
use std::time::Duration;

/// Some programs lose letters that come all at once.
const PART: usize = 40;
const PART_GAP: Duration = Duration::from_millis(12);

pub fn type_text(text: &str) -> Result<(), String> { type_plain(&filled(text).replace("\r\n", "\n")) }

/// With today's date and the current time in the place of their names.
pub fn filled(text: &str) -> String { fill(text, &date(), &time()) }

/// Without the date and the time in the place of their names.
pub fn type_plain(text: &str) -> Result<(), String> {
    for (index, part) in parts(text).into_iter().enumerate() {
        if index > 0 { std::thread::sleep(PART_GAP); }
        input::write(part)?;
    }
    Ok(())
}

/// Never cuts a letter in two.
fn parts(text: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let mut rest = text;
    while !rest.is_empty() {
        let end = rest.char_indices().nth(PART).map_or(rest.len(), |(at, _)| at);
        let (part, left) = rest.split_at(end);
        parts.push(part);
        rest = left;
    }
    parts
}

/// The names in braces work in both languages of the application.
fn fill(text: &str, date: &str, time: &str) -> String {
    ["{data}", "{date}"].iter().fold(["{godzina}", "{time}"].iter().fold(text.to_string(), |text, name| text.replace(name, time)), |text, name| text.replace(name, date))
}

/// As the user has set it in Windows.
fn date() -> String {
    let mut buffer = [0u16; 80];
    // SAFETY: the buffer is valid for the call, and empty pointers mean the settings of the user and the current date.
    let length = unsafe { GetDateFormatEx(PCWSTR::null(), DATE_SHORTDATE, None, PCWSTR::null(), Some(&mut buffer), PCWSTR::null()) };
    String::from_utf16_lossy(&buffer[..(length.max(1) - 1) as usize])
}

fn time() -> String {
    let mut buffer = [0u16; 80];
    // SAFETY: as in `date`.
    let length = unsafe { GetTimeFormatEx(PCWSTR::null(), TIME_NOSECONDS, None, PCWSTR::null(), Some(&mut buffer)) };
    String::from_utf16_lossy(&buffer[..(length.max(1) - 1) as usize])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_date_and_the_time_replace_their_names() {
        assert_eq!(fill("{data} {date}, {godzina} {time} {x}", "1.02", "9:05"), "1.02 1.02, 9:05 9:05 {x}");
        assert!(date().chars().filter(char::is_ascii_digit).count() >= 4 && time().contains(|c: char| c.is_ascii_digit()));
    }

    #[test]
    fn long_texts_are_sent_in_parts() {
        let text = "ąż🙂".repeat(50);
        let parts = parts(&text);
        assert_eq!((parts.len(), parts.concat()), (4, text.clone()));
        assert!(super::parts("").is_empty());
    }
}
