//! Diagnostic probe for the Dual Roller (VID 2516, PID 0204).
//!
//! Prints every input report that differs from an idle one. Sends nothing to the module.
//!
//! Usage: cargo run -p hardware-transport-windows --example roller_probe -- [seconds]

use hidapi::HidApi;
use std::{error::Error, time::{Duration, Instant}};

const QUIET_END: Duration = Duration::from_secs(20);

fn main() -> Result<(), Box<dyn Error>> {
    let limit = Duration::from_secs(std::env::args().nth(1).map_or(Ok(60), |text| text.parse())?);
    let api = HidApi::new()?;
    let info = api.device_list().find(|info| info.vendor_id() == 0x2516 && info.product_id() == 0x0204).ok_or("Dual Roller is not connected")?;
    println!("interface={} usage_page={:04X} usage={:04X} product={:?}", info.interface_number(), info.usage_page(), info.usage(), info.product_string());
    let device = info.open_device(&api)?;
    println!("LISTENING");
    let (start, mut last, mut total) = (Instant::now(), None::<Instant>, 0);
    let mut buffer = [0; 512];
    let mut previous = Vec::new();
    while start.elapsed() < limit && last.is_none_or(|at| at.elapsed() < QUIET_END) {
        let length = device.read_timeout(&mut buffer, 200)?;
        if length == 0 { continue; }
        total += 1;
        let report = &buffer[..length];
        let idle = length > 7 && report[6] == 0xFF && report[7] == 0xFF;
        if idle && report == previous { continue; }
        if !idle { last = Some(Instant::now()); }
        previous = report.to_vec();
        let text: Vec<String> = report.iter().take(16).map(|byte| format!("{byte:02X}")).collect();
        println!("{:>7} ms len={length} {}", start.elapsed().as_millis(), text.join(" "));
    }
    println!("END total={total}");
    Ok(())
}
