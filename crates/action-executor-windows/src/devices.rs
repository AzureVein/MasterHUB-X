//! Which speakers and which microphone Windows uses by default.
//!
//! Based on `audiodev.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).
//! Windows has no public call for changing the default device. Sound switchers use the same interface of its audio service.
// The interface of Windows has its own names.
#![allow(non_snake_case)]

use std::ffi::c_void;
use std::time::{Duration, Instant};
use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
use windows::Win32::Media::Audio::{eCapture, eCommunications, eConsole, eMultimedia, eRender, ERole, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE_ACTIVE};
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_ALL, STGM_READ};
use windows_core::{interface, Result as WinResult, IUnknown, IUnknown_Vtbl, GUID, HRESULT, PCWSTR};

const POLICY_CONFIG_CLIENT: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);

// Only SetDefaultEndpoint is called. The others keep its place in the table.
#[interface("f8679f50-850a-41cf-9c72-430f290290c8")]
unsafe trait IPolicyConfig: IUnknown {
    fn GetMixFormat(&self, device: PCWSTR, format: *mut *mut c_void) -> HRESULT;
    fn GetDeviceFormat(&self, device: PCWSTR, default: i32, format: *mut *mut c_void) -> HRESULT;
    fn ResetDeviceFormat(&self, device: PCWSTR) -> HRESULT;
    fn SetDeviceFormat(&self, device: PCWSTR, endpoint: *mut c_void, mix: *mut c_void) -> HRESULT;
    fn GetProcessingPeriod(&self, device: PCWSTR, default: i32, usual: *mut i64, shortest: *mut i64) -> HRESULT;
    fn SetProcessingPeriod(&self, device: PCWSTR, period: *mut i64) -> HRESULT;
    fn GetShareMode(&self, device: PCWSTR, mode: *mut c_void) -> HRESULT;
    fn SetShareMode(&self, device: PCWSTR, mode: *mut c_void) -> HRESULT;
    fn GetPropertyValue(&self, device: PCWSTR, key: *const c_void, value: *mut c_void) -> HRESULT;
    fn SetPropertyValue(&self, device: PCWSTR, key: *const c_void, value: *mut c_void) -> HRESULT;
    fn SetDefaultEndpoint(&self, device: PCWSTR, role: ERole) -> HRESULT;
    fn SetEndpointVisibility(&self, device: PCWSTR, visible: i32) -> HRESULT;
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SoundDevice { pub id: String, pub name: String, pub is_default: bool }

/// Reading the names takes long, so between full readings only the default device is asked for.
#[derive(Default)]
pub struct DeviceList { read: Option<Instant>, devices: Vec<SoundDevice> }

const FULL_READING: Duration = Duration::from_secs(10);
/// Between the name and the id. The same is in src/soundDevice.ts.
const ID_MARK: char = '\t';

impl DeviceList {
    pub fn current(&mut self, input: bool) -> &[SoundDevice] {
        let default = default_id(input);
        let fresh = self.read.is_some_and(|at| at.elapsed() < FULL_READING);
        if fresh && self.devices.iter().any(|device| Some(&device.id) == default.as_ref()) {
            for device in &mut self.devices { device.is_default = Some(&device.id) == default.as_ref(); }
        } else {
            self.devices = read(input).unwrap_or_default();
            self.read = Some(Instant::now());
        }
        &self.devices
    }
}

fn enumerator() -> WinResult<IMMDeviceEnumerator> {
    // SAFETY: COM is initialized on this thread by `init_thread`.
    unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }
}

fn id_of(device: &IMMDevice) -> WinResult<String> {
    // SAFETY: valid COM object; the text is copied and then released.
    unsafe {
        let text = device.GetId()?;
        let id = text.to_string().unwrap_or_default();
        CoTaskMemFree(Some(text.0 as *const c_void));
        Ok(id)
    }
}

fn default_id(input: bool) -> Option<String> {
    // SAFETY: valid COM objects used on the thread that created them.
    unsafe { id_of(&enumerator().ok()?.GetDefaultAudioEndpoint(if input { eCapture } else { eRender }, eConsole).ok()?).ok() }
}

fn read(input: bool) -> WinResult<Vec<SoundDevice>> {
    let default = default_id(input);
    // SAFETY: as above.
    unsafe {
        let all = enumerator()?.EnumAudioEndpoints(if input { eCapture } else { eRender }, DEVICE_STATE_ACTIVE)?;
        (0..all.GetCount()?).map(|index| {
            let device = all.Item(index)?;
            let id = id_of(&device)?;
            let name = device.OpenPropertyStore(STGM_READ).and_then(|store| store.GetValue(&PKEY_Device_FriendlyName)).map_or_else(|_| id.clone(), |name| name.to_string());
            Ok(SoundDevice { is_default: Some(&id) == default.as_ref(), id, name })
        }).collect()
    }
}

fn set_default(id: &str) -> WinResult<()> {
    let wide: Vec<u16> = id.encode_utf16().chain([0]).collect();
    // SAFETY: valid COM object; the text ends with zero and outlives the calls.
    unsafe {
        let policy: IPolicyConfig = CoCreateInstance(&POLICY_CONFIG_CLIENT, None, CLSCTX_ALL)?;
        for role in [eConsole, eMultimedia, eCommunications] { policy.SetDefaultEndpoint(PCWSTR(wide.as_ptr()), role).ok()?; }
    }
    Ok(())
}

/// Speakers and headphones, or microphones, that are connected now.
pub fn list_devices(input: bool) -> Result<Vec<SoundDevice>, String> {
    crate::init_thread();
    read(input).map_err(|error| format!("Nie udało się odczytać urządzeń dźwięku: {}", error.message()))
}

pub fn choose(input: bool, first: &str, second: &str) -> Result<(), String> {
    let devices = list_devices(input)?;
    let chosen = pick(&devices, first, second)?;
    if chosen.is_default { return Ok(()); }
    set_default(&chosen.id).map_err(|error| format!("Windows nie zmienił urządzenia dźwięku: {}", error.message()))
}

/// The id of a connected speaker with this name.
pub(crate) fn speaker(wanted: &str) -> Result<String, String> { Ok(pick(&list_devices(false)?, wanted, "")?.id.clone()) }

/// The first one, or the second while the first is in use. Without any name it is the next one on the list.
fn pick<'a>(devices: &'a [SoundDevice], first: &str, second: &str) -> Result<&'a SoundDevice, String> {
    let known = |wanted: &str| find(devices, wanted).ok_or_else(|| format!("To urządzenie nie jest teraz podłączone: {}", wanted.split(ID_MARK).next().unwrap_or(wanted)));
    match (first.is_empty(), second.is_empty()) {
        (true, true) => {
            let now = devices.iter().position(|device| device.is_default).map_or(0, |index| index + 1);
            devices.get(now).or_else(|| devices.first()).ok_or_else(|| "Windows nie widzi żadnego urządzenia dźwięku.".into())
        }
        (false, true) => known(first),
        (true, false) => known(second),
        (false, false) => { let device = known(first)?; if device.is_default { known(second) } else { Ok(device) } }
    }
}

/// `wanted` is a name. Of several devices with the same name it is followed by the id that Windows gave to one of them.
fn find<'a>(devices: &'a [SoundDevice], wanted: &str) -> Option<&'a SoundDevice> {
    if let Some((_, id)) = wanted.split_once(ID_MARK) { return devices.iter().find(|device| device.id == id); }
    let name = wanted;
    devices.iter().find(|device| device.name == name).or_else(|| devices.iter().find(|device| plain(&device.name) == plain(name)))
}

/// Without the number that Windows adds to a device it has seen before, as in `Głośniki (2- USB Audio)`. It may change after a reconnection.
fn plain(name: &str) -> String {
    let without = |text: &str| {
        let rest = text.trim_start_matches(|c: char| c.is_ascii_digit());
        let after = rest.trim_start().strip_prefix(['-', '–', '—']);
        after.filter(|_| rest.len() < text.len()).unwrap_or(text).trim_start().to_string()
    };
    name.to_lowercase().split('(').map(without).collect::<Vec<_>>().join("(")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn devices(names: &[&str], default: usize) -> Vec<SoundDevice> {
        names.iter().enumerate().map(|(index, name)| SoundDevice { id: index.to_string(), name: (*name).into(), is_default: index == default }).collect()
    }

    #[test]
    fn two_devices_take_turns() {
        let name = |default, first, second| pick(&devices(&["A", "B", "C"], default), first, second).map(|device| device.name.clone());
        assert_eq!(name(0, "A", "B").as_deref(), Ok("B"));
        assert_eq!(name(1, "A", "B").as_deref(), Ok("A"));
        assert_eq!(name(2, "A", "B").as_deref(), Ok("A"));
        assert_eq!(name(0, "A", "").as_deref(), Ok("A"));
        assert_eq!(name(2, "", "").as_deref(), Ok("A"));
        assert_eq!(name(0, "", "").as_deref(), Ok("B"));
        assert!(name(0, "D", "").is_err());
        assert!(pick(&[], "", "").is_err());
    }

    #[test]
    fn devices_with_the_same_name_are_told_apart() {
        let all = devices(&["Głośniki (USB Audio)", "Głośniki (USB Audio)", "Głośniki (2- USB Audio)"], 0);
        let id = |wanted| find(&all, wanted).map(|device| device.id.as_str());
        assert_eq!([id("Głośniki (USB Audio)\t1"), id("Głośniki (USB Audio)"), id("Głośniki (2- USB Audio)"), id("Głośniki (USB Audio)\t7")], [Some("1"), Some("0"), Some("2"), None]);
        assert_eq!(pick(&all, "Głośniki (USB Audio)\t0", "Głośniki (USB Audio)\t1").map(|device| device.id.as_str()), Ok("1"));
        assert_eq!(pick(&all, "Głośniki (USB Audio)\t7", "").unwrap_err(), "To urządzenie nie jest teraz podłączone: Głośniki (USB Audio)");
    }

    #[test]
    fn the_number_added_by_windows_does_not_matter() {
        let all = devices(&["Głośniki (2- USB Audio)", "Monitor 27 (HDMI)"], 0);
        assert_eq!(find(&all, "Głośniki (USB Audio)").map(|device| device.id.as_str()), Some("0"));
        assert_eq!(find(&all, "Głośniki (3 — USB Audio)").map(|device| device.id.as_str()), Some("0"));
        assert_eq!(find(&all, "Monitor (HDMI)"), None);
        assert_eq!(plain("2nd Speakers"), "2nd speakers");
    }

    #[test]
    #[ignore = "reads the sound devices of this computer and sets the current ones again"]
    fn sets_the_device_that_is_already_in_use() {
        for input in [false, true] {
            let all = list_devices(input).unwrap();
            println!("input {input}: {:?}", all.iter().map(|device| (&device.name, device.is_default)).collect::<Vec<_>>());
            let Some(own) = all.iter().find(|device| device.is_default) else { continue };
            set_default(&own.id).unwrap();
            assert_eq!(default_id(input).as_deref(), Some(own.id.as_str()));
            assert_eq!(DeviceList::default().current(input), all);
        }
    }
}
