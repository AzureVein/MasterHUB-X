//! Reports that are allowed to be sent to the modules. Only this file builds them.
//!
//! The same command number means different things in Output and Feature reports: Feature `03 34` sets the
//! brightness of the keys, but Output `02 34` updates their firmware. Never build such reports elsewhere.
//! Never used here: 02 2A/2B/2F/31/49/4A (base, faders, knobs), 02 34/38 and 03 35/39/3C/3D/3E (keys),
//! 02 44/47 and 03 45/48/4B/4C/4D (dial): firmware, serial number, factory data, writes to flash.
//! `03 3A 00` and `03 49 00` leave software mode, which then needs a replug.

use crate::DeviceKind;

pub const KEY_COUNT: u8 = 15;
const IMAGE_REPORT_LENGTH: usize = 320;
const IMAGE_HEADER_LENGTH: usize = 8;
const LIGHT_REPORT_LENGTH: usize = 64;
const FEATURE_REPORT_LENGTH: usize = 32;
/// Slot of the dial screen in the MasterCTRL capture (docs/protocol.md).
const DIAL_SCREEN_SLOT: u8 = 0x30;
/// Limit used by other open-source drivers of these modules.
pub const MAX_JPEG_LENGTH: usize = 64 * 1024;
/// Brightness 0 made the dial stop answering in another project's tests.
pub const MIN_SCREEN_BRIGHTNESS: u8 = 5;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HostReport {
    Output(Vec<u8>),
    Feature(Vec<u8>),
}

/// Which lights of a module a report changes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LightTarget { One(u8), All }

/// A baseline JPEG: 72x72 for a key (slot 0 to 14), 240x240 for the dial (slot 0).
pub fn image_reports(device: DeviceKind, slot: u8, jpeg: &[u8]) -> Result<Vec<HostReport>, String> {
    let (command, wire_slot) = match device {
        DeviceKind::Keys15Ips if slot < KEY_COUNT => (0x36, slot),
        DeviceKind::DialIps if slot == 0 => (0x45, DIAL_SCREEN_SLOT),
        _ => return Err(format!("no screen {slot} on {device:?}")),
    };
    chunked(command, wire_slot, jpeg)
}

/// A baseline JPEG of 480x272 that covers the screens of all 15 keys at once.
pub fn panel_reports(jpeg: &[u8]) -> Result<Vec<HostReport>, String> { chunked(0x35, 0, jpeg) }

fn chunked(command: u8, wire_slot: u8, jpeg: &[u8]) -> Result<Vec<HostReport>, String> {
    if !jpeg.starts_with(&[0xFF, 0xD8]) || !jpeg.ends_with(&[0xFF, 0xD9]) || jpeg.len() > MAX_JPEG_LENGTH {
        return Err(format!("not a JPEG or too large: {} bytes", jpeg.len()));
    }
    let chunks: Vec<&[u8]> = jpeg.chunks(IMAGE_REPORT_LENGTH - IMAGE_HEADER_LENGTH).collect();
    Ok(chunks.iter().enumerate().map(|(index, chunk)| {
        let mut report = vec![0; IMAGE_REPORT_LENGTH];
        report[0] = 0x02;
        report[1] = command;
        report[2..4].copy_from_slice(&(index as u16).to_le_bytes());
        report[4..6].copy_from_slice(&(chunk.len() as u16).to_le_bytes());
        report[6] = wire_slot;
        report[7] = u8::from(index + 1 == chunks.len());
        report[IMAGE_HEADER_LENGTH..IMAGE_HEADER_LENGTH + chunk.len()].copy_from_slice(chunk);
        HostReport::Output(report)
    }).collect())
}

/// 0 off, 1 static, 2 breathing, 3 strobe, 4 spring, 5 cycling, 6 random, 7 wave, 8 water, 9 rainbow.
/// The trailing zero of mode and color means "do not save in the module".
pub fn light_mode(device: DeviceKind, target: LightTarget, mode: u8) -> Result<HostReport, String> {
    if mode > 9 { return Err(format!("unknown light mode {mode}")); }
    light_report(0x2C, device, target, &[mode, 0])
}

/// Visible in modes 1 to 4.
pub fn light_color(device: DeviceKind, target: LightTarget, [red, green, blue]: [u8; 3]) -> Result<HostReport, String> {
    light_report(0x2D, device, target, &[red, green, blue, 0])
}

pub fn light_brightness(device: DeviceKind, target: LightTarget, percent: u8) -> Result<HostReport, String> {
    light_report(0x2E, device, target, &[percent.min(100)])
}

fn light_report(command: u8, device: DeviceKind, target: LightTarget, values: &[u8]) -> Result<HostReport, String> {
    let (module, count) = match device {
        DeviceKind::Base4x6 => (0x00, 1),
        DeviceKind::Faders5 => (0x01, 5),
        DeviceKind::Knobs3 => (0x02, 3),
        _ => return Err(format!("{device:?} has no lights")),
    };
    let index = match target {
        LightTarget::One(index) if index < count => index,
        // The base ignores 0xFF.
        LightTarget::All => if count == 1 { 0 } else { 0xFF },
        LightTarget::One(index) => return Err(format!("no light {index} on {device:?}")),
    };
    Ok(HostReport::Output(padded(0x02, &[&[command, module, index], values].concat(), LIGHT_REPORT_LENGTH)))
}

pub fn screen_brightness_report(device: DeviceKind, percent: u8) -> Result<HostReport, String> {
    let command = match device {
        DeviceKind::Keys15Ips => 0x34,
        DeviceKind::DialIps => 0x44,
        _ => return Err(format!("{device:?} has no screen")),
    };
    Ok(HostReport::Feature(padded(0x03, &[command, percent.clamp(MIN_SCREEN_BRIGHTNESS, 100)], FEATURE_REPORT_LENGTH)))
}

fn padded(report_id: u8, command: &[u8], length: usize) -> Vec<u8> {
    let mut report = vec![0; length];
    report[0] = report_id;
    report[1..=command.len()].copy_from_slice(command);
    report
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bytes(report: &HostReport) -> &[u8] {
        match report { HostReport::Output(bytes) | HostReport::Feature(bytes) => bytes }
    }
    fn jpeg(length: usize) -> Vec<u8> {
        let mut jpeg = vec![7; length];
        jpeg[..2].copy_from_slice(&[0xFF, 0xD8]);
        jpeg[length - 2..].copy_from_slice(&[0xFF, 0xD9]);
        jpeg
    }

    /// The vendor software sent this picture to a real dial.
    #[test]
    fn dial_image_matches_the_captured_reports() {
        let captured = include_bytes!("../testdata/dial-frame.bin");
        let mut picture = Vec::new();
        for report in captured.chunks(320) { picture.extend_from_slice(&report[8..8 + usize::from(u16::from_le_bytes([report[4], report[5]]))]); }
        let reports = image_reports(DeviceKind::DialIps, 0, &picture).unwrap();
        assert_eq!(reports.len(), 58);
        for (index, (ours, theirs)) in reports.iter().zip(captured.chunks(320)).enumerate() {
            assert!(matches!(ours, HostReport::Output(_)));
            // The capture has old buffer contents after the end of the picture.
            let used = 8 + usize::from(u16::from_le_bytes([theirs[4], theirs[5]]));
            assert_eq!(bytes(ours)[..used], theirs[..used], "report {index}");
        }
    }

    #[test]
    fn key_image_is_split_into_numbered_parts() {
        let reports = image_reports(DeviceKind::Keys15Ips, 4, &jpeg(313)).unwrap();
        assert_eq!(bytes(&reports[0])[..8], [0x02, 0x36, 0, 0, 0x38, 0x01, 4, 0]);
        assert_eq!(bytes(&reports[1])[..9], [0x02, 0x36, 1, 0, 1, 0, 4, 1, 0xD9]);
        assert!(reports.iter().all(|report| bytes(report).len() == 320));
    }

    #[test]
    fn wrong_targets_and_pictures_are_refused() {
        assert!(image_reports(DeviceKind::Keys15Ips, 15, &jpeg(100)).is_err());
        assert!(image_reports(DeviceKind::DialIps, 1, &jpeg(100)).is_err());
        assert!(image_reports(DeviceKind::Faders5, 0, &jpeg(100)).is_err());
        assert!(image_reports(DeviceKind::DialIps, 0, &[1, 2, 3]).is_err());
        assert!(image_reports(DeviceKind::DialIps, 0, &jpeg(MAX_JPEG_LENGTH + 1)).is_err());
        assert!(light_mode(DeviceKind::Keys15Ips, LightTarget::All, 1).is_err());
        assert!(light_mode(DeviceKind::Base4x6, LightTarget::All, 10).is_err());
        assert!(light_color(DeviceKind::Knobs3, LightTarget::One(3), [0; 3]).is_err());
        assert!(screen_brightness_report(DeviceKind::Base4x6, 50).is_err());
    }

    #[test]
    fn lights_are_set_without_saving_in_the_module() {
        let start = |report: Result<HostReport, String>| bytes(&report.unwrap())[..9].to_vec();
        assert_eq!(start(light_mode(DeviceKind::Faders5, LightTarget::All, 1)), [0x02, 0x2C, 1, 0xFF, 1, 0, 0, 0, 0]);
        assert_eq!(start(light_color(DeviceKind::Knobs3, LightTarget::One(2), [1, 2, 3])), [0x02, 0x2D, 2, 2, 1, 2, 3, 0, 0]);
        assert_eq!(start(light_brightness(DeviceKind::Base4x6, LightTarget::All, 200)), [0x02, 0x2E, 0, 0, 100, 0, 0, 0, 0]);
    }

    /// Brightness as an Output report would start a firmware update.
    #[test]
    fn screen_brightness_is_a_feature_report_and_never_zero() {
        for (device, command) in [(DeviceKind::Keys15Ips, 0x34), (DeviceKind::DialIps, 0x44)] {
            let HostReport::Feature(report) = screen_brightness_report(device, 0).unwrap() else { panic!("must be a Feature report") };
            assert_eq!(report[..3], [0x03, command, MIN_SCREEN_BRIGHTNESS]);
            assert_eq!(report.len(), 32);
        }
    }
}
