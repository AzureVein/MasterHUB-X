use std::time::Instant;
use windows::Win32::NetworkManagement::IpHelper::{FreeMibTable, GetIfTable2, MIB_IF_TABLE2};
use windows::Win32::NetworkManagement::Ndis::IfOperStatusUp;

/// `HardwareInterface` in `InterfaceAndOperStatusFlags`.
const HARDWARE_INTERFACE: u8 = 1;

#[derive(Default)]
pub struct Network {
    last: Option<(Instant, u64, u64)>,
}

impl Network {
    /// Bytes per second received and sent since the last call.
    pub fn speed(&mut self, now: Instant) -> Option<(f64, f64)> {
        let (received, sent) = totals()?;
        let (then, old_received, old_sent) = self.last.replace((now, received, sent))?;
        let seconds = now.duration_since(then).as_secs_f64();
        // A disconnected adapter leaves the sum, so the total may drop.
        (seconds > 0.0).then(|| (received.saturating_sub(old_received) as f64 / seconds, sent.saturating_sub(old_sent) as f64 / seconds))
    }
}

/// Only real adapters. A VPN or a virtual switch would count the same data again.
fn totals() -> Option<(u64, u64)> {
    let mut table: *mut MIB_IF_TABLE2 = std::ptr::null_mut();
    // SAFETY: on success the table holds `NumEntries` rows and is freed exactly once.
    unsafe {
        if GetIfTable2(&mut table).is_err() || table.is_null() { return None; }
        let rows = std::slice::from_raw_parts((&raw const (*table).Table).cast::<windows::Win32::NetworkManagement::IpHelper::MIB_IF_ROW2>(), (*table).NumEntries as usize);
        let sum = rows.iter().filter(|row| row.InterfaceAndOperStatusFlags._bitfield & HARDWARE_INTERFACE != 0 && row.OperStatus == IfOperStatusUp)
            .fold((0, 0), |(received, sent), row| (received + row.InOctets, sent + row.OutOctets));
        FreeMibTable(table.cast());
        Some(sum)
    }
}
