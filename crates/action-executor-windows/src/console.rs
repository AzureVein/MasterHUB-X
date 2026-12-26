//! Writes a text into the console of another program, whichever window or tab is in front.
//! It runs in a process of its own (see `--claude-type` in src-tauri/src/claude.rs), because a process has only one console.

use std::thread;
use std::time::Duration;
use windows::core::w;
use windows::Win32::Foundation::{CloseHandle, GENERIC_READ, GENERIC_WRITE, HANDLE};
use windows::Win32::Storage::FileSystem::{CreateFileW, FILE_FLAGS_AND_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING};
use windows::Win32::System::Console::{AttachConsole, FreeConsole, WriteConsoleInputW, INPUT_RECORD, INPUT_RECORD_0, KEY_EVENT, KEY_EVENT_RECORD, KEY_EVENT_RECORD_0};

/// The program takes letters that come together with Enter as a pasted text, and then Enter does not send it.
const BEFORE_ENTER: Duration = Duration::from_millis(250);
/// The queue of a console is not endless.
const PART: usize = 256;
const PART_GAP: Duration = Duration::from_millis(15);
const ENTER: (u16, u16) = (0x0D, 0x1C);
const ESCAPE: (u16, u16) = (0x1B, 0x01);

fn key(unit: u16, (code, scan): (u16, u16)) -> [INPUT_RECORD; 2] {
    [true, false].map(|down| INPUT_RECORD { EventType: KEY_EVENT as u16, Event: INPUT_RECORD_0 { KeyEvent: KEY_EVENT_RECORD {
        bKeyDown: down.into(), wRepeatCount: 1, wVirtualKeyCode: code, wVirtualScanCode: scan, uChar: KEY_EVENT_RECORD_0 { UnicodeChar: unit }, dwControlKeyState: 0,
    } } })
}

fn write(console: HANDLE, records: &[INPUT_RECORD]) -> windows::core::Result<()> {
    let mut left = records;
    while !left.is_empty() {
        let mut written = 0;
        // SAFETY: the records and the number outlive the call.
        unsafe { WriteConsoleInputW(console, left, &mut written)? };
        if written == 0 { return Err(windows::core::Error::from_thread()); }
        left = &left[written as usize..];
    }
    Ok(())
}

/// Goes into the console of the process and out of it again.
fn in_console_of(process: u32, act: impl FnOnce(HANDLE) -> windows::core::Result<()>) -> Result<(), String> {
    let problem = |error: windows::core::Error| format!("Nie udało się wpisać polecenia do terminala: {}", error.message());
    // SAFETY: this process gives up its console, if it has any, and closes what it opens.
    unsafe {
        let _ = FreeConsole();
        AttachConsole(process).map_err(problem)?;
        let console = CreateFileW(w!("CONIN$"), GENERIC_READ.0 | GENERIC_WRITE.0, FILE_SHARE_READ | FILE_SHARE_WRITE, None, OPEN_EXISTING, FILE_FLAGS_AND_ATTRIBUTES(0), None).map_err(problem);
        let result = console.and_then(|console| {
            let done = act(console);
            let _ = CloseHandle(console);
            done.map_err(problem)
        });
        let _ = FreeConsole();
        result
    }
}

/// Writes one line and presses Enter. Letters go as they are, and keys that control the program cannot be among them.
pub fn type_into_console(process: u32, text: &str) -> Result<(), String> {
    if text.is_empty() || text.chars().any(char::is_control) { return Err("Wpisz polecenie dla Claude.".into()); }
    let letters: Vec<u16> = text.encode_utf16().collect();
    in_console_of(process, |console| {
        for part in letters.chunks(PART) {
            thread::sleep(PART_GAP);
            write(console, &part.iter().flat_map(|unit| key(*unit, (0, 0))).collect::<Vec<_>>())?;
        }
        thread::sleep(BEFORE_ENTER);
        write(console, &key(ENTER.0, ENTER))
    })
}

/// Presses Escape, which interrupts Claude Code and keeps the conversation.
pub fn interrupt_console(process: u32) -> Result<(), String> { in_console_of(process, |console| write(console, &key(ESCAPE.0, ESCAPE))) }
