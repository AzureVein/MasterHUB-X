#![forbid(unsafe_code)]

use std::collections::HashMap;

pub use hardware_protocol::{
    ControlId, DecodeError, DeviceKind, EventKind, HardwareEvent, ProtocolDecoder,
    RotationDirection,
};

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct DeviceIdentity {
    pub vendor_id: u16,
    pub product_id: u16,
    /// HID device path, unique per enumerated Windows HID collection.
    pub path: String,
}

impl DeviceIdentity {
    pub fn kind(&self) -> DeviceKind {
        DeviceKind::from_vid_pid(self.vendor_id, self.product_id)
    }
}

#[derive(Debug, Default)]
pub struct HardwareCore {
    decoders: HashMap<DeviceIdentity, ProtocolDecoder>,
}

impl HardwareCore {
    pub fn new() -> Self {
        Self::default()
    }

    /// Pass one raw HID input report into the core.
    ///
    /// The decoder state is isolated per HID path, not shared between modules.
    /// This method is receive-only and has no output-report API.
    pub fn ingest_report(
        &mut self,
        device: &DeviceIdentity,
        report: &[u8],
    ) -> Result<Vec<HardwareEvent>, DecodeError> {
        let kind = device.kind();
        let decoder = self.decoders.entry(device.clone()).or_default();
        decoder.decode(kind, report)
    }

    /// Passes the answer to `GET_FEATURE 33` of the faders into the core.
    pub fn ingest_fader_positions(&mut self, device: &DeviceIdentity, report: &[u8]) -> Vec<HardwareEvent> {
        self.decoders.entry(device.clone()).or_default().read_fader_positions(report)
    }

    pub fn registered_device_count(&self) -> usize {
        self.decoders.len()
    }

    pub fn forget_device(&mut self, device: &DeviceIdentity) -> bool {
        self.decoders.remove(device).is_some()
    }

    pub fn clear(&mut self) {
        self.decoders.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn device(pid: u16, path: &str) -> DeviceIdentity {
        DeviceIdentity {
            vendor_id: 0x2516,
            product_id: pid,
            path: path.to_string(),
        }
    }

    #[test]
    fn decoder_state_is_separate_for_each_hid_path() {
        let mut core = HardwareCore::new();
        let a = device(0x01FE, "hid-path-a");
        let b = device(0x01FE, "hid-path-b");
        let mut pressed = [0u8; 64];
        pressed[0] = 1;
        pressed[6] = 1;

        assert_eq!(core.ingest_report(&a, &pressed).unwrap().len(), 1);
        assert_eq!(core.ingest_report(&b, &pressed).unwrap().len(), 1);
        assert!(core.ingest_report(&a, &pressed).unwrap().is_empty());
        assert_eq!(core.registered_device_count(), 2);
    }

    #[test]
    fn can_forget_disconnected_device_state() {
        let mut core = HardwareCore::new();
        let a = device(0x0200, "fader-path");
        let report = [1u8; 64];

        let _ = core.ingest_report(&a, &report);
        assert_eq!(core.registered_device_count(), 1);
        assert!(core.forget_device(&a));
        assert_eq!(core.registered_device_count(), 0);
    }
}
