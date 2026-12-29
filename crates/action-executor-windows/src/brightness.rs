//! Brightness of the screens and the volume of speakers in a monitor. The built-in screen is set through WMI, the others through DDC/CI, which is a slow line inside the video cable.

use action_engine::{Adjust, Screens};
use std::collections::HashMap;
use std::sync::mpsc::{self, Receiver, Sender};
use std::thread;
use std::time::{Duration, Instant};
use windows::core::{w, Result as WinResult, BOOL, BSTR};
use windows::Win32::Devices::Display::{
    DestroyPhysicalMonitors, DisplayConfigGetDeviceInfo, GetDisplayConfigBufferSizes, GetMonitorBrightness, GetNumberOfPhysicalMonitorsFromHMONITOR, GetPhysicalMonitorsFromHMONITOR, GetVCPFeatureAndVCPFeatureReply, SetVCPFeature,
    QueryDisplayConfig, SetMonitorBrightness, DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME, DISPLAYCONFIG_DEVICE_INFO_HEADER, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED,
    DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_LVDS, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EMBEDDED, DISPLAYCONFIG_SOURCE_DEVICE_NAME, PHYSICAL_MONITOR, QDC_ONLY_ACTIVE_PATHS,
};
use windows::Win32::Foundation::{HANDLE, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, MonitorFromPoint, HDC, HMONITOR, MONITORINFOEXW, MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTOPRIMARY};
use windows::Win32::System::Com::{CoCreateInstance, CoSetProxyBlanket, CLSCTX_INPROC_SERVER, EOAC_NONE, RPC_C_AUTHN_LEVEL_CALL, RPC_C_IMP_LEVEL_IMPERSONATE};
use windows::Win32::System::Rpc::{RPC_C_AUTHN_WINNT, RPC_C_AUTHZ_NONE};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::System::Wmi::{IWbemClassObject, IWbemLocator, IWbemServices, WbemLocator, WBEM_FLAG_FORWARD_ONLY, WBEM_FLAG_RETURN_IMMEDIATELY, WBEM_FLAG_RETURN_WBEM_COMPLETE, WBEM_INFINITE};
use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

const UNSUPPORTED: &str = "Ten ekran nie pozwala zmieniać jasności z komputera. W menu monitora sprawdź, czy DDC/CI jest włączone.";
const NO_SPEAKERS: &str = "Żaden monitor nie pozwala zmieniać głośności z komputera. Potrzebne są wbudowane głośniki i włączone DDC/CI w menu monitora.";
/// Number of the volume in the list of settings that all monitors share.
const VOLUME: u8 = 0x62;
/// The buttons of a monitor may change its brightness too, so a known level is not trusted for long.
const LEVEL_VALID: Duration = Duration::from_secs(3);

type Done = Box<dyn FnOnce(Result<(), String>) + Send>;
/// What is changed.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Dial { Brightness, Volume }
struct Job { dial: Dial, screens: Screens, adjust: Adjust, done: Done }

/// Works on its own thread. Movements that come while a screen is busy are joined into one.
pub struct BrightnessControl { sender: Sender<Job> }

impl BrightnessControl {
    pub fn start() -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || run(&receiver));
        Self { sender }
    }

    pub fn set(&self, dial: Dial, screens: Screens, adjust: Adjust, done: impl FnOnce(Result<(), String>) + Send + 'static) {
        if self.sender.send(Job { dial, screens, adjust, done: Box::new(done) }).is_err() { eprintln!("[BRIGHTNESS-THREAD-GONE]"); }
    }
}

fn run(receiver: &Receiver<Job>) {
    crate::init_thread();
    let mut desk = Desk::default();
    while let Ok(first) = receiver.recv() {
        let mut waiting: Vec<((Dial, Screens), Adjust, Vec<Done>)> = Vec::new();
        for job in std::iter::once(first).chain(receiver.try_iter()) {
            match waiting.last_mut() {
                Some((what, adjust, done)) if *what == (job.dial, job.screens) => { *adjust = joined(*adjust, job.adjust); done.push(job.done); }
                _ => waiting.push(((job.dial, job.screens), job.adjust, vec![job.done])),
            }
        }
        for ((dial, screens), adjust, done) in waiting {
            let result = desk.set(dial, screens, adjust);
            for done in done { done(result.clone()); }
        }
    }
}

fn joined(first: Adjust, second: Adjust) -> Adjust {
    match (first, second) {
        (Adjust::By(a), Adjust::By(b)) => Adjust::By(a + b),
        (Adjust::To(level), Adjust::By(_)) => Adjust::To(adjusted(level, second)),
        (_, Adjust::To(_)) => second,
    }
}

fn adjusted(level: u8, adjust: Adjust) -> u8 {
    match adjust {
        Adjust::By(points) => (i32::from(level) + points).clamp(0, 100) as u8,
        Adjust::To(level) => level.min(100),
    }
}

/// A monitor has a scale of its own, usually from 0 to 100.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Scale { lowest: u32, highest: u32 }

impl Scale {
    fn percent(self, value: u32) -> u8 { (value.clamp(self.lowest, self.highest) - self.lowest).saturating_mul(100).div_ceil(self.highest - self.lowest).min(100) as u8 }
    fn value(self, percent: u8) -> u32 { self.lowest + (self.highest - self.lowest) * u32::from(percent.min(100)) / 100 }
}

#[derive(Default)]
struct Desk {
    panel: Option<Panel>,
    /// Last level of each screen, because reading it is as slow as setting it.
    levels: HashMap<(Dial, isize), (u8, Instant)>,
}

impl Desk {
    fn set(&mut self, dial: Dial, screens: Screens, adjust: Adjust) -> Result<(), String> {
        let screens = monitors(screens);
        let mut changed = false;
        for screen in screens { changed |= self.set_one(dial, screen, adjust); }
        if changed { Ok(()) } else { Err(if dial == Dial::Volume { NO_SPEAKERS } else { UNSUPPORTED }.into()) }
    }

    fn set_one(&mut self, dial: Dial, screen: HMONITOR, adjust: Adjust) -> bool {
        let key = (dial, screen.0 as isize);
        let known = self.levels.get(&key).filter(|(_, at)| at.elapsed() < LEVEL_VALID).map(|(level, _)| *level);
        let level = match (dial, is_built_in(screen)) {
            (Dial::Brightness, true) => self.set_panel(known, adjust),
            // Speakers of a laptop belong to the volume of Windows.
            (Dial::Volume, true) => None,
            (dial, false) => set_external(dial, screen, known, adjust),
        };
        match level {
            Some(level) => { self.levels.insert(key, (level, Instant::now())); }
            None => { self.levels.remove(&key); }
        }
        level.is_some()
    }

    fn set_panel(&mut self, known: Option<u8>, adjust: Adjust) -> Option<u8> {
        // The second attempt connects again: the service may have been restarted.
        for _ in 0..2 {
            if self.panel.is_none() { self.panel = Panel::connect().map_err(|error| eprintln!("[BRIGHTNESS] {error}")).ok(); }
            let panel = self.panel.as_ref()?;
            let result = known.map_or_else(|| panel.level(), Ok).and_then(|level| { let level = adjusted(level, adjust); panel.set(level).map(|()| level) });
            match result {
                Ok(level) => return Some(level),
                Err(error) => { eprintln!("[BRIGHTNESS] {error}"); self.panel = None; }
            }
        }
        None
    }
}

fn set_external(dial: Dial, screen: HMONITOR, known: Option<u8>, adjust: Adjust) -> Option<u8> {
    let mut result = None;
    for_each_physical(screen, |monitor| {
        let Some((scale, level)) = read_external(dial, monitor) else { return };
        let level = adjusted(known.unwrap_or(level), adjust);
        // SAFETY: the handle is valid until `for_each_physical` ends.
        let set = unsafe { match dial { Dial::Brightness => SetMonitorBrightness(monitor, scale.value(level)), Dial::Volume => SetVCPFeature(monitor, VOLUME, scale.value(level)) } };
        if set != 0 { result = Some(level); }
    });
    result
}

fn read_external(dial: Dial, monitor: HANDLE) -> Option<(Scale, u8)> {
    let (mut lowest, mut current, mut highest) = (0, 0, 0);
    // A busy line often fails once.
    // SAFETY: a valid handle and places for three numbers.
    let read = (0..2).any(|_| unsafe { match dial {
        Dial::Brightness => GetMonitorBrightness(monitor, &mut lowest, &mut current, &mut highest),
        Dial::Volume => GetVCPFeatureAndVCPFeatureReply(monitor, VOLUME, None, &mut current, Some(&mut highest)),
    } } != 0);
    let scale = Scale { lowest, highest };
    (read && highest > lowest).then(|| (scale, scale.percent(current)))
}

pub(crate) fn for_each_physical(screen: HMONITOR, mut visit: impl FnMut(HANDLE)) {
    // SAFETY: the list has the size that Windows asked for, and every handle is released.
    unsafe {
        let mut count = 0;
        if GetNumberOfPhysicalMonitorsFromHMONITOR(screen, &mut count).is_err() || count == 0 { return; }
        let mut list = vec![PHYSICAL_MONITOR::default(); count as usize];
        if GetPhysicalMonitorsFromHMONITOR(screen, &mut list).is_err() { return; }
        for monitor in &list { visit(monitor.hPhysicalMonitor); }
        let _ = DestroyPhysicalMonitors(&list);
    }
}

fn monitors(screens: Screens) -> Vec<HMONITOR> {
    unsafe extern "system" fn add(monitor: HMONITOR, _: HDC, _: *mut RECT, list: LPARAM) -> BOOL {
        // SAFETY: `list` is the vector below, which outlives the enumeration.
        unsafe { (*(list.0 as *mut Vec<HMONITOR>)).push(monitor) };
        true.into()
    }
    // SAFETY: plain calls with valid places for the results.
    unsafe {
        match screens {
            Screens::Main => vec![MonitorFromPoint(POINT::default(), MONITOR_DEFAULTTOPRIMARY)],
            Screens::Pointer => {
                let mut point = POINT::default();
                let _ = GetCursorPos(&mut point);
                vec![MonitorFromPoint(point, MONITOR_DEFAULTTONEAREST)]
            }
            Screens::All => {
                let mut list: Vec<HMONITOR> = Vec::new();
                let _ = EnumDisplayMonitors(None, None, Some(add), LPARAM(&mut list as *mut _ as isize));
                list
            }
        }
    }
}

/// Every monitor but the screen of a laptop.
pub(crate) fn external_monitors() -> Vec<HMONITOR> { monitors(Screens::All).into_iter().filter(|screen| !is_built_in(*screen)).collect() }

/// Whether the picture goes to the screen of a laptop.
fn is_built_in(screen: HMONITOR) -> bool {
    let mut info = MONITORINFOEXW::default();
    info.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
    // SAFETY: the structures have the sizes given to Windows.
    unsafe {
        if !GetMonitorInfoW(screen, &mut info.monitorInfo).as_bool() { return false; }
        let (mut paths, mut modes) = (0, 0);
        if GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut paths, &mut modes).is_err() { return false; }
        let mut path_list = vec![Default::default(); paths as usize];
        let mut mode_list = vec![Default::default(); modes as usize];
        if QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &mut paths, path_list.as_mut_ptr(), &mut modes, mode_list.as_mut_ptr(), None).is_err() { return false; }
        path_list.iter().take(paths as usize).any(|path| {
            let mut source = DISPLAYCONFIG_SOURCE_DEVICE_NAME {
                header: DISPLAYCONFIG_DEVICE_INFO_HEADER {
                    r#type: DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME, size: size_of::<DISPLAYCONFIG_SOURCE_DEVICE_NAME>() as u32, adapterId: path.sourceInfo.adapterId, id: path.sourceInfo.id,
                },
                ..Default::default()
            };
            DisplayConfigGetDeviceInfo(&mut source.header) == 0 && source.viewGdiDeviceName == info.szDevice
                && [DISPLAYCONFIG_OUTPUT_TECHNOLOGY_INTERNAL, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_DISPLAYPORT_EMBEDDED, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_UDI_EMBEDDED, DISPLAYCONFIG_OUTPUT_TECHNOLOGY_LVDS].contains(&path.targetInfo.outputTechnology)
        })
    }
}

/// The screen of a laptop.
struct Panel { services: IWbemServices }

impl Panel {
    fn connect() -> WinResult<Self> {
        // SAFETY: COM is initialized on this thread.
        unsafe {
            let locator: IWbemLocator = CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER)?;
            let empty = BSTR::new();
            let services = locator.ConnectServer(&BSTR::from(r"ROOT\WMI"), &empty, &empty, &empty, 0, &empty, None)?;
            CoSetProxyBlanket(&services, RPC_C_AUTHN_WINNT, RPC_C_AUTHZ_NONE, None, RPC_C_AUTHN_LEVEL_CALL, RPC_C_IMP_LEVEL_IMPERSONATE, None, EOAC_NONE)?;
            Ok(Self { services })
        }
    }

    fn first(&self, class: &str) -> WinResult<IWbemClassObject> {
        // SAFETY: valid COM objects and a place for one result.
        unsafe {
            let query = BSTR::from(format!("SELECT * FROM {class} WHERE Active = TRUE"));
            let found = self.services.ExecQuery(&BSTR::from("WQL"), &query, WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY, None)?;
            let (mut item, mut count) = ([None], 0);
            found.Next(WBEM_INFINITE, &mut item, &mut count).ok()?;
            let [item] = item;
            item.ok_or_else(windows::core::Error::empty)
        }
    }

    fn level(&self) -> WinResult<u8> {
        let mut value = VARIANT::default();
        // SAFETY: a valid object and a place for the value.
        unsafe { self.first("WmiMonitorBrightness")?.Get(w!("CurrentBrightness"), 0, &mut value, None, None)? };
        Ok(u32::try_from(&value)?.min(100) as u8)
    }

    fn set(&self, percent: u8) -> WinResult<()> {
        const CLASS: &str = "WmiMonitorBrightnessMethods";
        // SAFETY: valid COM objects. The parameters have the types from the documentation of `WmiSetBrightness`.
        unsafe {
            let mut path = VARIANT::default();
            self.first(CLASS)?.Get(w!("__PATH"), 0, &mut path, None, None)?;
            let (mut class, mut signature) = (None, None);
            self.services.GetObject(&BSTR::from(CLASS), WBEM_FLAG_RETURN_WBEM_COMPLETE, None, Some(&mut class), None)?;
            class.ok_or_else(windows::core::Error::empty)?.GetMethod(w!("WmiSetBrightness"), 0, &mut signature, std::ptr::null_mut())?;
            let parameters = signature.ok_or_else(windows::core::Error::empty)?.SpawnInstance(0)?;
            parameters.Put(w!("Timeout"), 0, &VARIANT::from(0i32), 0)?;
            parameters.Put(w!("Brightness"), 0, &VARIANT::from(percent), 0)?;
            self.services.ExecMethod(&BSTR::try_from(&path)?, &BSTR::from("WmiSetBrightness"), WBEM_FLAG_RETURN_WBEM_COMPLETE, None, &parameters, None, None)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn movements_are_joined() {
        assert_eq!(joined(Adjust::By(5), Adjust::By(-15)), Adjust::By(-10));
        assert_eq!(joined(Adjust::To(98), Adjust::By(5)), Adjust::To(100));
        assert_eq!(joined(Adjust::By(5), Adjust::To(30)), Adjust::To(30));
    }

    #[test]
    fn a_monitor_may_have_its_own_scale() {
        let scale = Scale { lowest: 20, highest: 60 };
        assert_eq!([0, 50, 100].map(|percent| scale.value(percent)), [20, 40, 60]);
        assert_eq!([10, 20, 40, 60, 90].map(|value| scale.percent(value)), [0, 0, 50, 100, 100]);
        // What was set is read back as the same level.
        let coarse = Scale { lowest: 0, highest: 40 };
        assert_eq!(coarse.value(coarse.percent(coarse.value(33))), coarse.value(33));
    }

    #[test]
    #[ignore = "asks the monitors"]
    fn tells_which_monitors_have_a_volume() {
        for screen in monitors(Screens::All) { for_each_physical(screen, |monitor| println!("volume: {:?}", read_external(Dial::Volume, monitor))); }
    }

    #[test]
    #[ignore = "changes the brightness of every screen for a moment"]
    fn changes_the_brightness_and_restores_it() {
        crate::init_thread();
        let read = || monitors(Screens::All).into_iter().map(|screen| {
            if is_built_in(screen) { return (true, Panel::connect().and_then(|panel| panel.level()).ok()); }
            let mut level = None;
            for_each_physical(screen, |monitor| level = read_external(Dial::Brightness, monitor).map(|(_, level)| level));
            (false, level)
        }).collect::<Vec<_>>();
        let before = read();
        println!("built-in, level: {before:?}");
        let mut desk = Desk::default();
        for (screen, (_, level)) in monitors(Screens::All).into_iter().zip(&before) {
            let Some(level) = *level else { assert!(!desk.set_one(Dial::Brightness, screen, Adjust::By(1))); continue };
            let target = if level > 50 { level - 20 } else { level + 20 };
            let start = Instant::now();
            assert!(desk.set_one(Dial::Brightness, screen, Adjust::To(target)));
            println!("{level} -> {target} in {:?}", start.elapsed());
            thread::sleep(Duration::from_millis(400));
            println!("read: {:?}", read());
            assert!(desk.set_one(Dial::Brightness, screen, Adjust::To(level)));
            thread::sleep(Duration::from_millis(400));
        }
        assert_eq!(read(), before);
    }
}
