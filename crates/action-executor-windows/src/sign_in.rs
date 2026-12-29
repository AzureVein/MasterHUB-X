//! Starts the application right after the user signs in, with a task of the Windows Task Scheduler.
//!
//! Programs from the `Run` key of the registry wait in a queue, which took over a minute and a half on a computer with many of them.

use std::path::Path;
use windows::core::{Result as WinResult, BSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, LocalFree, HANDLE, HLOCAL};
use windows::Win32::Security::Authorization::ConvertSidToStringSidW;
use windows::Win32::Security::{GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::System::TaskScheduler::{ITaskFolder, ITaskService, TaskScheduler, TASK_CREATE_OR_UPDATE, TASK_ENUM_HIDDEN, TASK_LOGON_INTERACTIVE_TOKEN};
use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
use windows::Win32::System::Variant::VARIANT;

const FOLDER: &str = "MasterHUB X";

/// The task of the current user.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SignInStart {
    pub enabled: bool,
    /// It starts this program with this argument.
    pub current: bool,
}

/// `None` when there is no task, or when it cannot be read.
pub fn sign_in_start(program: &Path, argument: &str) -> Option<SignInStart> { read(FOLDER, program, argument) }

pub fn start_at_sign_in(program: &Path, argument: &str) -> Result<(), String> { create(FOLDER, program, argument).map_err(|error| error.message()) }

/// No task is not a failure.
pub fn forget_sign_in_start() -> Result<(), String> { remove(FOLDER).map_err(|error| error.message()) }

/// Tasks of all users, before the application is uninstalled.
pub fn forget_all_sign_in_starts() { let _ = remove_all(FOLDER); }

fn service() -> WinResult<ITaskService> {
    crate::init_thread();
    // SAFETY: COM is initialized on this thread, and empty values mean this computer and the current user.
    unsafe {
        let service: ITaskService = CoCreateInstance(&TaskScheduler, None, CLSCTX_INPROC_SERVER)?;
        let none = VARIANT::default();
        service.Connect(&none, &none, &none, &none)?;
        Ok(service)
    }
}

fn open(folder: &str) -> WinResult<ITaskFolder> {
    // SAFETY: a valid COM object.
    unsafe { service()?.GetFolder(&BSTR::from(format!("\\{folder}"))) }
}

/// Names of tasks are common to all users of the computer.
fn task_name(user: &str) -> BSTR { BSTR::from(format!("Start at sign-in {user}")) }

fn read(folder: &str, program: &Path, argument: &str) -> Option<SignInStart> {
    let user = user_id().ok()?;
    // SAFETY: valid COM objects.
    unsafe {
        let task = open(folder).ok()?.GetTask(&task_name(&user)).ok()?;
        Some(SignInStart { enabled: task.Enabled().ok()?.as_bool(), current: starts(&task.Xml().ok()?.to_string(), program, argument) })
    }
}

fn create(folder: &str, program: &Path, argument: &str) -> WinResult<()> {
    let user = user_id()?;
    let none = VARIANT::default();
    // SAFETY: valid COM objects, and all texts outlive the calls.
    unsafe {
        let place = match open(folder) { Ok(place) => place, Err(_) => service()?.GetFolder(&BSTR::from("\\"))?.CreateFolder(&BSTR::from(folder), &none)? };
        place.RegisterTask(&task_name(&user), &BSTR::from(definition(&user, program, argument)), TASK_CREATE_OR_UPDATE.0, &none, &none, TASK_LOGON_INTERACTIVE_TOKEN, &none)?;
    }
    Ok(())
}

fn remove(folder: &str) -> WinResult<()> {
    let user = user_id()?;
    let Ok(place) = open(folder) else { return Ok(()) };
    // SAFETY: a valid COM object.
    unsafe { if place.GetTask(&task_name(&user)).is_ok() { place.DeleteTask(&task_name(&user), 0)?; } }
    Ok(())
}

fn remove_all(folder: &str) -> WinResult<()> {
    let place = open(folder)?;
    // SAFETY: valid COM objects. The list is read before anything is deleted.
    unsafe {
        let tasks = place.GetTasks(TASK_ENUM_HIDDEN.0)?;
        let names: Vec<BSTR> = (1..=tasks.Count()?).filter_map(|index| tasks.get_Item(&VARIANT::from(index)).and_then(|task| task.Name()).ok()).collect();
        for name in names { place.DeleteTask(&name, 0)?; }
        service()?.GetFolder(&BSTR::from("\\"))?.DeleteFolder(&BSTR::from(folder), 0)
    }
}

fn escaped(text: &str) -> String { text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;") }

/// Windows may write quotes back as they are, and they change nothing here.
fn starts(definition: &str, program: &Path, argument: &str) -> bool {
    let plain = definition.replace("&quot;", "").replace('"', "");
    let program = escaped(&program.display().to_string());
    plain.contains(&format!("<Command>{program}</Command>")) && plain.contains(&format!("<Arguments>{}</Arguments>", escaped(argument)))
}

/// The usual task has a low priority, stops after three days and does not start on battery power. This one works like a program that the user has started.
fn definition(user: &str, program: &Path, argument: &str) -> String {
    let (user, program, argument) = (escaped(user), escaped(&program.display().to_string()), escaped(argument));
    format!(r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Author>MasterHUB X</Author><Description>Starts MasterHUB X in the background after signing in to Windows.</Description></RegistrationInfo>
  <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>{user}</UserId><Delay>PT2S</Delay></LogonTrigger></Triggers>
  <Principals><Principal id="Author"><UserId>{user}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>false</AllowHardTerminate>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>4</Priority>
  </Settings>
  <Actions Context="Author"><Exec><Command>"{program}"</Command><Arguments>{argument}</Arguments></Exec></Actions>
</Task>"#)
}

/// The identifier of the current user, which stays the same after a change of the name.
fn user_id() -> WinResult<String> {
    // SAFETY: the buffer is as large as Windows asks for and aligned for the structure, and both handles are released.
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token)?;
        let mut size = 0;
        let _ = GetTokenInformation(token, TokenUser, None, 0, &mut size);
        let mut buffer = vec![0u64; (size as usize).div_ceil(8).max(1)];
        let read = GetTokenInformation(token, TokenUser, Some(buffer.as_mut_ptr().cast()), size, &mut size);
        let _ = CloseHandle(token);
        read?;
        let user = &*buffer.as_ptr().cast::<TOKEN_USER>();
        let mut text = PWSTR::null();
        ConvertSidToStringSidW(user.User.Sid, &mut text)?;
        let id = text.to_string().unwrap_or_default();
        let _ = LocalFree(Some(HLOCAL(text.0.cast())));
        Ok(id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_task_names_the_program_and_the_user() {
        let program = Path::new(r"C:\Program Files\A & B\app.exe");
        let text = definition("S-1-5-21-1", program, "--background");
        assert!(text.contains(r#"<Command>"C:\Program Files\A &amp; B\app.exe"</Command>"#));
        assert_eq!(text.matches("<UserId>S-1-5-21-1</UserId>").count(), 2);
        assert!(starts(&text, program, "--background"));
        assert!(!starts(&text, Path::new(r"D:\app.exe"), "--background"));
        assert!(!starts(&text, program, "--other"));
        assert!(user_id().unwrap().starts_with("S-1-"));
    }

    #[test]
    #[ignore = "adds a task to the Task Scheduler and removes it"]
    fn windows_accepts_the_task() {
        let folder = format!("MasterHUB X test {}", std::process::id());
        let program = Path::new(r"C:\Windows\System32\where.exe");
        assert_eq!(read(&folder, program, "--background"), None);
        let created = create(&folder, program, "--background");
        let found = read(&folder, program, "--background");
        let moved = read(&folder, Path::new(r"C:\other.exe"), "--background");
        let again = create(&folder, program, "--background");
        let removed = remove(&folder);
        let left = read(&folder, program, "--background");
        let _ = create(&folder, program, "--background");
        let cleaned = remove_all(&folder);
        assert!(open(&folder).is_err());
        created.unwrap(); again.unwrap(); removed.unwrap(); cleaned.unwrap();
        assert_eq!(found, Some(SignInStart { enabled: true, current: true }));
        assert_eq!(moved, Some(SignInStart { enabled: true, current: false }));
        assert_eq!(left, None);
    }
}
