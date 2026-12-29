//! Runs a command of the user and reads what it writes.

use std::io::Read;
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use windows::core::Result as WinResult;
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::JobObjects::{AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE};
use windows::Win32::System::Threading::CREATE_NO_WINDOW;

/// The key waits for the next reading anyway.
const LONGEST: Duration = Duration::from_secs(20);
const LIMIT: u64 = 64 * 1024;

/// Everything that the command has started ends together with this.
struct Job(HANDLE);

impl Job {
    fn around(child: &Child) -> WinResult<Self> {
        let limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION { BasicLimitInformation: windows::Win32::System::JobObjects::JOBOBJECT_BASIC_LIMIT_INFORMATION { LimitFlags: JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, ..Default::default() }, ..Default::default() };
        // SAFETY: the structure has the size that is given, and the child is alive for the whole call.
        unsafe {
            let job = Self(CreateJobObjectW(None, None)?);
            SetInformationJobObject(job.0, JobObjectExtendedLimitInformation, (&raw const limits).cast(), size_of_val(&limits) as u32)?;
            AssignProcessToJobObject(job.0, HANDLE(child.as_raw_handle()))?;
            Ok(job)
        }
    }
}

impl Drop for Job {
    // SAFETY: the handle belongs to this value.
    fn drop(&mut self) { unsafe { let _ = CloseHandle(self.0); } }
}

/// Runs a line of PowerShell without a window. Own scripts run, unsigned downloaded ones do not.
pub fn read_command(command: &str) -> Result<String, String> { read_within(command, LONGEST) }

fn read_within(command: &str, longest: Duration) -> Result<String, String> {
    let ends = Instant::now() + longest;
    let mut child = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "RemoteSigned", "-Command", &format!("[Console]::OutputEncoding=[Text.Encoding]::UTF8; {command}")])
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).creation_flags(CREATE_NO_WINDOW.0)
        .spawn().map_err(|error| format!("Nie udało się uruchomić polecenia: {error}"))?;
    let job = Job::around(&child).map_err(|error| { let _ = child.kill(); format!("Nie udało się uruchomić polecenia: {}", error.message()) })?;
    let (sender, texts) = mpsc::channel();
    let (output, errors) = (child.stdout.take(), child.stderr.take());
    let read = |pipe: Option<Box<dyn Read + Send>>, sender: mpsc::Sender<(bool, String)>, good: bool| std::thread::spawn(move || {
        let mut bytes = Vec::new();
        if let Some(pipe) = pipe { let _ = pipe.take(LIMIT).read_to_end(&mut bytes); }
        let _ = sender.send((good, String::from_utf8_lossy(&bytes).trim_start_matches('\u{feff}').trim().to_string()));
    });
    read(output.map(|pipe| Box::new(pipe) as _), sender.clone(), true);
    read(errors.map(|pipe| Box::new(pipe) as _), sender, false);
    let mut written = [String::new(), String::new()];
    for _ in 0..2 {
        let Ok((good, text)) = texts.recv_timeout(ends.saturating_duration_since(Instant::now())) else {
            drop(job);
            let _ = child.wait();
            return Err(format!("Polecenie trwało dłużej niż {} s.", longest.as_secs()));
        };
        written[usize::from(good)] = text;
    }
    drop(job);
    let _ = child.wait();
    let [problem, text] = written;
    if !text.is_empty() { return Ok(text); }
    Err(problem.lines().next().filter(|line| !line.is_empty()).map_or_else(|| "Polecenie niczego nie wypisało.".into(), |line| format!("Polecenie nie działa: {line}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_text_of_a_command_comes_back() {
        assert_eq!(read_command("Write-Output \"zażółć 'a b' $(2 + 3)\"").unwrap(), "zażółć 'a b' 5");
        assert!(read_command("throw 'stop'").unwrap_err().contains("stop"));
        assert_eq!(read_command("$null").unwrap_err(), "Polecenie niczego nie wypisało.");
    }

    #[test]
    fn a_command_that_never_ends_is_stopped() {
        let start = Instant::now();
        assert!(read_within("Start-Sleep 60", Duration::from_secs(3)).unwrap_err().contains("dłużej"));
        assert!(start.elapsed() < Duration::from_secs(10));
    }
}
