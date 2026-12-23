//! Where a module stands on the Base 4×6.
//!
//! The base is a chain of USB hubs, and every pad of its board is a port of one of them. So the ports that lead
//! to a module also tell its place. The table comes from the cmh-sdk project (see docs/protocol.md).

use crate::DeviceKind;

/// The controller of the base itself, below the first hub of the base.
const CONTROLLER: [u8; 3] = [1, 4, 4];

/// The side of a module that has the contact, and the side of the cell where the pad is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Side { Bottom, Left, Top, Right }
use Side::{Bottom, Left, Right, Top};

/// Ports below the first hub of the base, row, column, side. Rows and columns count from 1, with the USB cable of the base in the upper left corner.
const PADS: [(&[u8], i8, i8, Side); 27] = [
    (&[3, 3], 1, 4, Right), (&[1, 4, 1], 1, 6, Right),
    (&[1, 2, 4], 2, 2, Bottom), (&[1, 1, 1], 2, 4, Bottom), (&[1, 4, 3], 2, 6, Bottom),
    (&[1, 2, 3], 2, 1, Left), (&[3, 1], 2, 3, Left), (&[3, 4], 2, 5, Left),
    (&[3, 2], 2, 4, Right), (&[1, 4, 2], 2, 6, Right),
    (&[2, 2], 3, 4, Bottom), (&[1, 3, 2], 3, 6, Bottom), (&[2, 1], 3, 4, Right), (&[1, 3, 1], 3, 6, Right),
    (&[1, 2, 1], 4, 1, Bottom), (&[4, 4], 4, 2, Bottom), (&[4, 3], 4, 3, Bottom), (&[2, 3], 4, 4, Bottom), (&[1, 1, 2], 4, 5, Bottom), (&[1, 3, 4], 4, 6, Bottom),
    (&[1, 2, 2], 4, 1, Left), (&[4, 1], 4, 2, Left), (&[4, 2], 4, 3, Left), (&[2, 4], 4, 4, Left), (&[1, 1, 3], 4, 5, Left),
    (&[1, 1, 4], 4, 4, Right), (&[1, 3, 3], 4, 6, Right),
];

/// Cells taken by a module. A module may reach beyond the base, so a cell can be outside of it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Placement {
    /// The first column and row, from 1.
    pub column: i8,
    pub row: i8,
    /// As the module stands, so already turned.
    pub width: i8,
    pub height: i8,
    /// Clockwise: 0, 90, 180 or 270 degrees.
    pub turn: u16,
}

/// Columns and rows of a module that is not turned, and the side of its contact.
fn shape(device: DeviceKind) -> Option<(i8, i8, Side)> {
    Some(match device {
        DeviceKind::Keys15Ips => (4, 3, Bottom),
        DeviceKind::Faders5 => (4, 2, Bottom),
        DeviceKind::Knobs3 | DeviceKind::DialIps => (2, 2, Bottom),
        DeviceKind::Roller2 => (4, 1, Right),
        DeviceKind::Base4x6 | DeviceKind::Unknown { .. } => return None,
    })
}

/// The way from the computer to the first hub of the base. `controller` are the ports of the base as a HID device.
pub fn base_ports(controller: &[u8]) -> Option<&[u8]> { controller.strip_suffix(&CONTROLLER) }

/// `base` is the result of `base_ports`, `module` the ports of the module from the same controller of the computer.
pub fn placement(device: DeviceKind, base: &[u8], module: &[u8]) -> Option<Placement> {
    let path = module.strip_prefix(base)?;
    let (_, row, column, side) = PADS.iter().copied().find(|(ports, ..)| *ports == path)?;
    let (width, height, contact) = shape(device)?;
    // The contact of every module is in its lower right cell. Turning clockwise moves it bottom, left, top, right.
    let order = [Bottom, Left, Top, Right];
    let index = |wanted| order.iter().position(|side| *side == wanted).unwrap_or(0);
    let quarters = (index(side) + order.len() - index(contact)) % order.len();
    let (width, height) = if quarters % 2 == 0 { (width, height) } else { (height, width) };
    // The corner with the contact goes lower right, lower left, upper left, upper right.
    let (column, row) = match quarters {
        0 => (column - width + 1, row - height + 1),
        1 => (column, row - height + 1),
        2 => (column, row),
        _ => (column - width + 1, row),
    };
    Some(Placement { column, row, width, height, turn: 90 * quarters as u16 })
}

#[cfg(test)]
mod tests {
    use super::*;

    const BASE: [u8; 3] = [8, 1, 3];
    fn at(device: DeviceKind, path: &[u8]) -> Option<(i8, i8, i8, i8, u16)> {
        placement(device, &BASE, &[&BASE, path].concat()).map(|place| (place.column, place.row, place.width, place.height, place.turn))
    }

    #[test]
    fn the_base_is_found_from_its_controller() {
        assert_eq!(base_ports(&[8, 1, 3, 1, 4, 4]), Some(&BASE[..]));
        assert_eq!(base_ports(&[1, 4, 4]), Some(&[][..]));
        assert_eq!(base_ports(&[8, 1, 3]), None);
    }

    /// Examples from cmh-sdk, measured on a real base.
    #[test]
    fn known_modules_stand_where_they_were_measured() {
        assert_eq!(at(DeviceKind::Keys15Ips, &[2, 2]), Some((1, 1, 4, 3, 0)));
        assert_eq!(at(DeviceKind::Knobs3, &[2, 2]), Some((3, 2, 2, 2, 0)));
        assert_eq!(at(DeviceKind::Faders5, &[1, 1, 3]), Some((5, 1, 2, 4, 90)));
        assert_eq!(at(DeviceKind::Faders5, &[1, 4, 1]), Some((5, 1, 2, 4, 270)));
        assert_eq!(at(DeviceKind::Knobs3, &[1, 1, 3]), Some((5, 3, 2, 2, 90)));
        assert_eq!(at(DeviceKind::Roller2, &[1, 1, 4]), Some((1, 4, 4, 1, 0)));
        assert_eq!(at(DeviceKind::Roller2, &[1, 2, 1]), Some((1, 1, 1, 4, 90)));
        assert_eq!(at(DeviceKind::Keys15Ips, &[1, 1, 1]), Some((1, 0, 4, 3, 0)));
    }

    #[test]
    fn unknown_places_stay_unknown() {
        assert_eq!(at(DeviceKind::Knobs3, &[9, 9]), None);
        assert_eq!(at(DeviceKind::Base4x6, &[1, 4, 4]), None);
        assert_eq!(placement(DeviceKind::Knobs3, &BASE, &[7, 2, 2]), None);
    }

    #[test]
    fn every_pad_has_its_own_ports() {
        for (index, (path, ..)) in PADS.iter().enumerate() { assert!(PADS[..index].iter().all(|(other, ..)| other != path), "{path:?}"); }
    }
}
