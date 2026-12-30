//! Asks Windows through which USB ports a HID device is connected, and which device it is. Nothing is sent to the device.

/// Where a device is connected.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct UsbPlace {
    /// The USB controller of the computer. Ports of two controllers may have the same numbers.
    pub controller: String,
    /// Port numbers from the controller down to the device.
    pub ports: Vec<u8>,
    /// As Windows read it when the device was connected.
    pub serial: Option<String>,
}

/// The HID devices of a vendor that are connected now: their paths and product numbers.
/// The devices are neither opened nor asked for anything. Reading their names every second fell between the parts of a picture.
#[cfg(windows)]
pub fn hid_devices(vendor: u16) -> Result<Vec<(String, u16)>, String> {
    use windows::core::{GUID, PCWSTR};
    use windows::Win32::Devices::DeviceAndDriverInstallation::{CM_Get_Device_Interface_ListW, CM_Get_Device_Interface_List_SizeW, CM_GET_DEVICE_INTERFACE_LIST_PRESENT, CR_BUFFER_SMALL, CR_SUCCESS};

    const HID: GUID = GUID::from_u128(0x4d1e55b2_f16f_11cf_88cb_001111000030);

    // A device that is connected between the two calls makes the list longer.
    for _ in 0..5 {
        let mut length = 0;
        // SAFETY: `length` is a valid place for the result.
        let result = unsafe { CM_Get_Device_Interface_List_SizeW(&mut length, &HID, PCWSTR::null(), CM_GET_DEVICE_INTERFACE_LIST_PRESENT) };
        if result != CR_SUCCESS { return Err(format!("Windows did not list the devices ({})", result.0)); }
        let mut list = vec![0u16; length as usize];
        // SAFETY: the list is as long as the slice says.
        let result = unsafe { CM_Get_Device_Interface_ListW(&HID, PCWSTR::null(), &mut list, CM_GET_DEVICE_INTERFACE_LIST_PRESENT) };
        if result == CR_BUFFER_SMALL { continue; }
        if result != CR_SUCCESS { return Err(format!("Windows did not list the devices ({})", result.0)); }
        return Ok(list.split(|unit| *unit == 0).map(String::from_utf16_lossy).filter_map(|path| { let product = product_of(&path, vendor)?; Some((path, product)) }).collect());
    }
    Err("the list of devices keeps changing".into())
}

/// Reads `\\?\hid#vid_2516&pid_0206&mi_00#...`, only for this vendor.
fn product_of(path: &str, vendor: u16) -> Option<u16> {
    let path = path.to_ascii_lowercase();
    let numbers = path.split('#').nth(1)?.strip_prefix(&format!("vid_{vendor:04x}&pid_"))?;
    u16::from_str_radix(numbers.get(..4)?, 16).ok()
}

#[cfg(windows)]
pub fn usb_place(hid_path: &str) -> Result<UsbPlace, String> {
    use windows::core::HSTRING;
    use windows::Win32::Devices::DeviceAndDriverInstallation::{CM_Get_Parent, CM_Locate_DevNodeW, CM_LOCATE_DEVNODE_NORMAL, CR_SUCCESS};
    use windows::Win32::Devices::Properties::{DEVPKEY_Device_InstanceId, DEVPKEY_Device_LocationPaths};

    /// A keyboard or a composite device has a few nodes between the HID one and the USB one.
    const LONGEST_WAY_UP: usize = 6;

    let instance = instance_id(hid_path).ok_or("the HID path has an unknown form")?;
    let mut node = 0;
    // SAFETY: the identifier is a zero-terminated string that lives until the end of the call, and `node` is a valid place for the result.
    let found = unsafe { CM_Locate_DevNodeW(&mut node, &HSTRING::from(instance), CM_LOCATE_DEVNODE_NORMAL) };
    if found != CR_SUCCESS { return Err(format!("the device was not found ({})", found.0)); }
    for _ in 0..LONGEST_WAY_UP {
        if let Some((controller, ports)) = property(node, &DEVPKEY_Device_LocationPaths).as_deref().and_then(ports_of) {
            // The parts of a composite device have their own nodes without the serial number.
            let mut serial = None;
            for _ in 0..2 {
                serial = property(node, &DEVPKEY_Device_InstanceId).as_deref().and_then(serial_of);
                let mut parent = 0;
                // SAFETY: `node` comes from the calls above.
                if serial.is_some() || !property(node, &DEVPKEY_Device_InstanceId).is_some_and(|id| id.contains("&MI_")) || unsafe { CM_Get_Parent(&mut parent, node, 0) } != CR_SUCCESS { break; }
                node = parent;
            }
            return Ok(UsbPlace { controller, ports, serial });
        }
        let mut parent = 0;
        // SAFETY: `node` comes from the calls above.
        if unsafe { CM_Get_Parent(&mut parent, node, 0) } != CR_SUCCESS { break; }
        node = parent;
    }
    Err("no USB location in the device tree".into())
}

/// The first text of a property, or nothing when the device does not have it.
#[cfg(windows)]
fn property(node: u32, key: &windows::Win32::Foundation::DEVPROPKEY) -> Option<String> {
    use windows::Win32::Devices::DeviceAndDriverInstallation::{CM_Get_DevNode_PropertyW, CR_SUCCESS};
    use windows::Win32::Devices::Properties::DEVPROPTYPE;

    let mut buffer = [0u16; 1024];
    let mut size = std::mem::size_of_val(&buffer) as u32;
    let mut kind = DEVPROPTYPE::default();
    // SAFETY: `size` is the size of `buffer` in bytes, so nothing is written past its end.
    let result = unsafe { CM_Get_DevNode_PropertyW(node, key, &mut kind, Some(buffer.as_mut_ptr().cast()), &mut size, 0) };
    if result != CR_SUCCESS { return None; }
    let end = buffer.iter().position(|unit| *unit == 0).unwrap_or(buffer.len());
    Some(String::from_utf16_lossy(&buffer[..end]))
}

/// `\\?\hid#vid_2516&pid_0200#7&1a2b&0&0000#{...}` as `hid\vid_2516&pid_0200\7&1a2b&0&0000`.
fn instance_id(hid_path: &str) -> Option<String> {
    let path = hid_path.strip_prefix(r"\\?\").or_else(|| hid_path.strip_prefix(r"\\.\"))?;
    let (instance, _class) = path.rsplit_once("#{")?;
    (instance.matches('#').count() == 2).then(|| instance.replace('#', r"\"))
}

/// Reads the end of `USB\VID_2516&PID_0200\ABC123`. Windows makes up its own one with `&` when a device has none.
fn serial_of(instance: &str) -> Option<String> {
    let (device, serial) = instance.rsplit_once('\\')?;
    (device.to_ascii_uppercase().starts_with("USB\\") && !serial.is_empty() && !serial.contains('&')).then(|| serial.to_ascii_uppercase())
}

/// Reads `PCIROOT(0)#PCI(1400)#USBROOT(0)#USB(8)#USB(1)#USBMI(0)` as the controller and 8, 1.
fn ports_of(location: &str) -> Option<(String, Vec<u8>)> {
    let (controller, usb) = location.split_once("#USBROOT(")?;
    let root = usb.split(')').next().unwrap_or_default();
    usb.split('#').skip(1)
        .map_while(|part| part.strip_prefix("USB(")?.strip_suffix(')'))
        .map(|port| port.parse().ok()).collect::<Option<Vec<u8>>>()
        .filter(|ports| !ports.is_empty())
        .map(|ports| (format!("{controller}#{root}"), ports))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Run with the path of a connected device in `MASTERHUBX_HID_PATH`.
    #[test]
    #[ignore = "needs a connected device"]
    fn a_connected_device_has_ports() {
        let path = std::env::var("MASTERHUBX_HID_PATH").unwrap();
        let UsbPlace { controller, ports, serial } = usb_place(&path).unwrap();
        println!("{controller} {ports:?} serial of {} signs", serial.map_or(0, |serial| serial.len()));
    }

    #[test]
    fn the_path_tells_the_vendor_and_the_product() {
        assert_eq!(product_of(r"\\?\HID#VID_2516&PID_0206#7&1a2b&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}", 0x2516), Some(0x0206));
        assert_eq!(product_of(r"\\?\hid#vid_2516&pid_01fe&mi_00#7&1#{4d}", 0x2516), Some(0x01FE));
        for other in [r"\\?\hid#vid_046d&pid_0206#7#{4d}", r"\\?\hid#{0001}_vid&02046d_pid&b01e#8#{4d}", r"\\?\hid#vid_2516&pid_02", ""] { assert_eq!(product_of(other, 0x2516), None, "{other}"); }
    }

    #[test]
    #[cfg(windows)]
    fn windows_lists_the_devices() { assert_eq!(hid_devices(0xFFFF), Ok(Vec::new())); }

    #[test]
    fn a_hid_path_names_the_device() {
        assert_eq!(instance_id(r"\\?\HID#VID_2516&PID_0200#7&1a2b&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}").as_deref(), Some(r"HID\VID_2516&PID_0200\7&1a2b&0&0000"));
        for wrong in ["", "x", r"\\?\HID#a#{b}"] { assert_eq!(instance_id(wrong), None, "{wrong}"); }
    }

    #[test]
    fn only_a_real_serial_number_counts() {
        assert_eq!(serial_of(r"USB\VID_2516&PID_0200\abc123").as_deref(), Some("ABC123"));
        for wrong in [r"USB\VID_2516&PID_0200\7&1a2b&0&0000", r"HID\VID_2516&PID_0200\ABC", "x", ""] { assert_eq!(serial_of(wrong), None, "{wrong}"); }
    }

    #[test]
    fn the_location_lists_the_ports_from_the_controller() {
        assert_eq!(ports_of("PCIROOT(0)#PCI(1400)#USBROOT(0)#USB(8)#USB(1)#USB(4)"), Some(("PCIROOT(0)#PCI(1400)#0".into(), vec![8, 1, 4])));
        assert_eq!(ports_of("PCIROOT(0)#PCI(1400)#USBROOT(0)#USB(3)#USBMI(1)"), Some(("PCIROOT(0)#PCI(1400)#0".into(), vec![3])));
        for wrong in ["", "PCIROOT(0)#PCI(1400)", "PCIROOT(0)#USBROOT(0)", "PCIROOT(0)#USBROOT(0)#USB(x)"] { assert_eq!(ports_of(wrong), None, "{wrong}"); }
    }
}
