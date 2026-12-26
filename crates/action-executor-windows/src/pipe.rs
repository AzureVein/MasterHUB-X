//! Short talks between two processes of the same user: one line there and one line back. Unlike a port, a pipe is not open to web pages or to the network.

use std::fs::{File, OpenOptions};
use std::io::{self, BufRead, BufReader, Read, Write};
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::io::{AsRawHandle, FromRawHandle};
use std::sync::Arc;
use std::thread;
use std::time::Duration;
use windows::core::HSTRING;
use windows::Win32::Foundation::{ERROR_PIPE_BUSY, ERROR_PIPE_CONNECTED, HANDLE};
use windows::Win32::Storage::FileSystem::{FILE_FLAGS_AND_ATTRIBUTES, FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_DUPLEX};
use windows::Win32::System::Pipes::{ConnectNamedPipe, CreateNamedPipeW, PeekNamedPipe, PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES, PIPE_WAIT};

/// Longer than any profile without pictures.
const LINE_LIMIT: u64 = 2 * 1024 * 1024;
const BUFFER: u32 = 64 * 1024;
/// All places may be taken for a moment.
const TRIES: u32 = 25;
const RETRY: Duration = Duration::from_millis(20);

/// Gets the line, and a question whether somebody still waits for the answer.
pub type Answerer = Arc<dyn Fn(&str, &dyn Fn() -> bool) -> String + Send + Sync>;

fn address(name: &str) -> String { format!(r"\\.\pipe\{name}") }

fn open_place(name: &str, first: bool) -> io::Result<File> {
    let flags = if first { PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE } else { PIPE_ACCESS_DUPLEX };
    // SAFETY: the name outlives the call. By default only this user, the administrators and the system may write to the pipe.
    let handle = unsafe { CreateNamedPipeW(&HSTRING::from(address(name)), FILE_FLAGS_AND_ATTRIBUTES(flags.0), PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS, PIPE_UNLIMITED_INSTANCES, BUFFER, BUFFER, 0, None) };
    if handle.is_invalid() { return Err(io::Error::last_os_error()); }
    // SAFETY: the handle is valid and nobody else closes it.
    Ok(unsafe { File::from_raw_handle(handle.0) })
}

fn waits(pipe: &File) -> bool {
    // SAFETY: the handle belongs to an open file. Nothing is read.
    unsafe { PeekNamedPipe(HANDLE(pipe.as_raw_handle()), None, 0, None, None, None) }.is_ok()
}

fn talk(pipe: &File, answerer: &Answerer) -> io::Result<()> {
    let mut line = String::new();
    BufReader::new(pipe.take(LINE_LIMIT)).read_line(&mut line)?;
    let answer = answerer(line.trim_end(), &|| waits(pipe));
    let mut pipe = pipe;
    pipe.write_all(answer.as_bytes())?;
    pipe.write_all(b"\n")?;
    // Closing the pipe earlier would throw the answer away.
    pipe.sync_all()
}

/// Answers as long as the application runs. An error means that another copy of the application, or a stranger, has this name.
pub fn serve_pipe(name: &str, answerer: Answerer) -> io::Result<()> {
    let (name, mut place) = (name.to_string(), open_place(name, true)?);
    thread::Builder::new().name("pipe".into()).spawn(move || loop {
        // SAFETY: the handle belongs to an open file.
        let came = match unsafe { ConnectNamedPipe(HANDLE(place.as_raw_handle()), None) } { Ok(()) => true, Err(error) => error.code() == ERROR_PIPE_CONNECTED.to_hresult() };
        let next = loop {
            match open_place(&name, false) { Ok(next) => break next, Err(_) => thread::sleep(Duration::from_secs(1)) }
        };
        let pipe = std::mem::replace(&mut place, next);
        let answerer = answerer.clone();
        if came { let _ = thread::Builder::new().name("pipe-talk".into()).spawn(move || { let _ = talk(&pipe, &answerer); }); }
    })?;
    Ok(())
}

/// Sends a line and waits for the answer. Fails at once when the application does not run.
pub fn ask_pipe(name: &str, line: &str) -> io::Result<String> {
    let mut tries = 0;
    let mut pipe = loop {
        // Whoever answers must not act as this user.
        match OpenOptions::new().read(true).write(true).security_qos_flags(0).open(address(name)) {
            Ok(pipe) => break pipe,
            Err(error) if error.raw_os_error() == Some(ERROR_PIPE_BUSY.0 as i32) && tries < TRIES => { tries += 1; thread::sleep(RETRY); }
            Err(error) => return Err(error),
        }
    };
    pipe.write_all(line.as_bytes())?;
    pipe.write_all(b"\n")?;
    let mut answer = String::new();
    BufReader::new(pipe.take(LINE_LIMIT)).read_line(&mut answer)?;
    Ok(answer.trim_end().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    #[test]
    fn a_line_goes_there_and_back() {
        let name = format!("masterhub-x-test-{}", std::process::id());
        assert!(ask_pipe(&name, "nobody").is_err());
        let (gone, left) = mpsc::channel();
        let gone = std::sync::Mutex::new(gone);
        serve_pipe(&name, Arc::new(move |line, waits| {
            if line == "leave" {
                while waits() { thread::sleep(Duration::from_millis(5)); }
                let _ = gone.lock().unwrap().send(());
            }
            format!("{line}!")
        })).unwrap();
        assert!(serve_pipe(&name, Arc::new(|_, _| String::new())).is_err(), "the name is taken");
        let long = "ż".repeat(100_000);
        assert_eq!(ask_pipe(&name, &long).unwrap(), format!("{long}!"));
        let many: Vec<_> = (0..12).map(|index| { let name = name.clone(); thread::spawn(move || ask_pipe(&name, &index.to_string()).unwrap()) }).collect();
        for (index, one) in many.into_iter().enumerate() { assert_eq!(one.join().unwrap(), format!("{index}!")); }
        // Somebody who goes away without waiting is noticed.
        let mut pipe = OpenOptions::new().read(true).write(true).open(address(&name)).unwrap();
        pipe.write_all(b"leave\n").unwrap();
        assert!(left.recv_timeout(Duration::from_millis(100)).is_err());
        drop(pipe);
        left.recv_timeout(Duration::from_secs(3)).unwrap();
    }
}
