use crate::Reading;
use std::time::Instant;
use windows::Win32::NetworkManagement::IpHelper::{FreeMibTable, GetIfTable2, MIB_IF_TABLE2};
use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;

/// `HardwareInterface` in `InterfaceAndOperStatusFlags`.
const HARDWARE_INTERFACE: u8 = 1;

/// Bytes received and sent, and the speed of the links in bytes per second.
#[derive(Clone, Copy, Default)]
struct Totals {
    received: u64,
    sent: u64,
    link_down: u64,
    link_up: u64,
}

#[derive(Default)]
pub struct Network {
    last: Option<(Instant, Totals)>,
}

impl Network {
    /// Bytes per second received and sent since the last call, as a part of what the link allows.
    pub fn speed(&mut self, now: Instant) -> Option<(Reading, Reading)> {
        let totals = totals()?;
        let (then, old) = self.last.replace((now, totals))?;
        let seconds = now.duration_since(then).as_secs_f64();
        // A disconnected adapter leaves the sum, so the total may drop.
        let part = |new: u64, old: u64, link: u64| Reading { value: new.saturating_sub(old) as f64 / seconds, of: (link > 0).then_some(link as f64) };
        (seconds > 0.0).then(|| (part(totals.received, old.received, totals.link_down), part(totals.sent, old.sent, totals.link_up)))
    }
}

/// Only real adapters. A VPN or a virtual switch would count the same data again.
fn totals() -> Option<Totals> {
    // An unknown speed is reported as the highest number.
    let bytes = |bits: u64| if bits == u64::MAX { 0 } else { bits / 8 };
    let mut table: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
    // SAFETY: on success the table holds `NumEntries` rows and is freed exactly once.
    unsafe {
        if GetIfTable2(&mut table).is_err() || table.is_null() { return None; }
        let rows = std::slice::from_raw_parts((&raw const (*table).Table).cast::<windows::Win32::NetworkManagement::IpHelper::MIB_IF_ROW2>(), (*table).NumEntries as usize);
        let sum = rows.iter().filter(|row| row.InterfaceAndOperStatusFlags._bitfield & HARDWARE_INTERFACE != 0 && row.OperStatus == IfOperStatusUp)
            .fold(Totals::default(), |sum, row| Totals {
                received: sum.received + row.InOctets, sent: sum.sent + row.OutOctets,
                link_down: sum.link_down + bytes(row.ReceiveLinkSpeed), link_up: sum.link_up + bytes(row.TransmitLinkSpeed),
            });
        FreeMibTable(table.cast());
        Some(sum)
    }
}
