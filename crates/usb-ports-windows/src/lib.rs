//! Asks Windows through which USB ports a HID device is connected. Nothing is sent to the device.

/// Port numbers from the USB controller down to the device.
#[cfg(windows)]
pub fn port_chain(hid_path: &str) -> Result<Vec<u8>, String> {
    use windows::core::HSTRING;
    use windows::Win32::Devices::DeviceAndDriverInstallation::{CM_Get_Parent, CM_Locate_DevNodeW, CM_LOCATE_DEVNODE_NORMAL, CR_SUCCESS};
    use windows::Win32::Devices::Properties::DEVPKEY_Device_LocationPaths;

    /// A keyboard or a composite device has a few nodes between the HID one and the USB one.
    const LONGEST_WAY_UP: usize = 6;

    let instance = instance_id(hid_path).ok_or("the HID path has an unknown form")?;
    let mut node = 0;
    // SAFETY: the identifier is a zero-terminated string that lives until the end of the call, and `node` is a valid place for the result.
    let found = unsafe { CM_Locate_DevNodeW(&mut node, &HSTRING::from(instance), CM_LOCATE_DEVNODE_NORMAL) };
    if found != CR_SUCCESS { return Err(format!("the device was not found ({})", found.0)); }
    for _ in 0..LONGEST_WAY_UP {
        if let Some(ports) = property(node, &DEVPKEY_Device_LocationPaths).as_deref().and_then(ports_of) { return Ok(ports); }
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

/// Reads `PCIROOT(0)#PCI(1400)#USBROOT(0)#USB(8)#USB(1)#USBMI(0)` as 8, 1.
fn ports_of(location: &str) -> Option<Vec<u8>> {
    let (_, usb) = location.split_once("#USBROOT(")?;
    usb.split('#').skip(1)
        .map_while(|part| part.strip_prefix("USB(")?.strip_suffix(')'))
        .map(|port| port.parse().ok()).collect::<Option<Vec<u8>>>()
        .filter(|ports| !ports.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Run with the path of a connected device in `MASTERHUBX_HID_PATH`.
    #[test]
    #[ignore = "needs a connected device"]
    fn a_connected_device_has_ports() {
        let path = std::env::var("MASTERHUBX_HID_PATH").unwrap();
        println!("{path} {:?}", port_chain(&path).unwrap());
    }

    #[test]
    fn a_hid_path_names_the_device() {
        assert_eq!(instance_id(r"\\?\HID#VID_2516&PID_0200#7&1a2b&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}").as_deref(), Some(r"HID\VID_2516&PID_0200\7&1a2b&0&0000"));
        for wrong in ["", "x", r"\\?\HID#a#{b}"] { assert_eq!(instance_id(wrong), None, "{wrong}"); }
    }

    #[test]
    fn the_location_lists_the_ports_from_the_controller() {
        assert_eq!(ports_of("PCIROOT(0)#PCI(1400)#USBROOT(0)#USB(8)#USB(1)#USB(4)"), Some(vec![8, 1, 4]));
        assert_eq!(ports_of("PCIROOT(0)#PCI(1400)#USBROOT(0)#USB(3)#USBMI(1)"), Some(vec![3]));
        for wrong in ["", "PCIROOT(0)#PCI(1400)", "PCIROOT(0)#USBROOT(0)", "PCIROOT(0)#USBROOT(0)#USB(x)"] { assert_eq!(ports_of(wrong), None, "{wrong}"); }
    }
}
