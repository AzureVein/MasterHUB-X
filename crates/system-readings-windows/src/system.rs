use crate::Reading;
use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows::Win32::System::SystemInformation::{GetLocalTime, GetTickCount64, GlobalMemoryStatusEx, MEMORYSTATUSEX};
use windows::core::HSTRING;

/// Used memory and all of it.
pub fn memory() -> Option<Reading> {
    let mut status = MEMORYSTATUSEX { dwLength: size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    // SAFETY: the structure has the right size and outlives the call.
    unsafe { GlobalMemoryStatusEx(&mut status) }.ok()?;
    Some(Reading::part(status.ullTotalPhys.saturating_sub(status.ullAvailPhys) as f64, status.ullTotalPhys as f64))
}

/// Free space and the size of the system disk.
pub fn free_disk() -> Option<Reading> {
    let drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into());
    let (mut free, mut total) = (0, 0);
    // SAFETY: both numbers outlive the call.
    unsafe { GetDiskFreeSpaceExW(&HSTRING::from(format!("{drive}\\")), Some(&mut free), Some(&mut total), None) }.ok()?;
    Some(Reading::part(free as f64, total as f64))
}

pub fn battery() -> Option<Reading> {
    let mut status = SYSTEM_POWER_STATUS::default();
    // SAFETY: the structure outlives the call.
    unsafe { GetSystemPowerStatus(&mut status) }.ok()?;
    // 255 means no battery or an unknown level.
    (status.BatteryLifePercent <= 100).then(|| Reading::plain(f64::from(status.BatteryLifePercent)))
}

pub fn uptime() -> Reading {
    // SAFETY: no arguments and no failure.
    Reading::plain((unsafe { GetTickCount64() } / 1000) as f64)
}

/// Date and time for a log.
pub fn local_stamp() -> String {
    // SAFETY: no arguments and no failure.
    let time = unsafe { GetLocalTime() };
    format!("{:04}-{:02}-{:02} {:02}:{:02}:{:02}.{:03}", time.wYear, time.wMonth, time.wDay, time.wHour, time.wMinute, time.wSecond, time.wMilliseconds)
}

/// Hours, minutes and seconds, and the part of the current second that is over.
pub fn local_clock() -> ([u8; 3], f32) {
    // SAFETY: no arguments and no failure.
    let time = unsafe { GetLocalTime() };
    ([time.wHour as u8, time.wMinute as u8, time.wSecond as u8], f32::from(time.wMilliseconds) / 1000.0)
}

/// Day of the week from Monday as 1, and minutes from midnight.
pub fn local_time() -> (u8, u16) {
    // SAFETY: no arguments and no failure.
    let time = unsafe { GetLocalTime() };
    (if time.wDayOfWeek == 0 { 7 } else { time.wDayOfWeek as u8 }, time.wHour * 60 + time.wMinute)
}
