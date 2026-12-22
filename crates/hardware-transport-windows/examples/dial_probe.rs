//! Diagnostic probe for the IPS Dial (VID 2516, PID 0206).
//!
//! Tests one hypothesis: a GET_FEATURE 0x48 issued before SET_FEATURE 03 49 01
//! (software mode) prevents the dial from leaving hardware mode.
//!
//!   a: SET 03 49 01 -> 200 ms -> GET 0x48 -> read input
//!   b: GET 0x48 -> SET 03 49 01 -> 200 ms -> GET 0x48 -> read input
//!
//! Usage: cargo run -p hardware-transport-windows --example dial_probe -- <a|b> [--replug] [--seconds N]
//!
//! Only these two Feature reports are used. No Output reports are sent.

use hidapi::{HidApi, HidDevice};
use std::{
    error::Error,
    thread,
    time::{Duration, Instant},
};

const VENDOR_ID: u16 = 0x2516;
const DIAL_PRODUCT_ID: u16 = 0x0206;
const REPORT_LENGTH: usize = 32;
const REPLUG_TIMEOUT: Duration = Duration::from_secs(90);

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02X}")).collect::<Vec<_>>().join(" ")
}

fn dial_present() -> Result<bool, Box<dyn Error>> {
    let api = HidApi::new()?;
    let present = api
        .device_list()
        .any(|info| info.vendor_id() == VENDOR_ID && info.product_id() == DIAL_PRODUCT_ID);
    Ok(present)
}

fn wait_for_presence(wanted: bool) -> Result<(), Box<dyn Error>> {
    let start = Instant::now();
    while dial_present()? != wanted {
        if start.elapsed() > REPLUG_TIMEOUT {
            return Err("timed out waiting for the hub to be replugged".into());
        }
        thread::sleep(Duration::from_millis(250));
    }
    Ok(())
}

/// Returns true when the firmware answered with data (software mode).
fn get_48(device: &HidDevice, start: Instant, stage: &str) -> bool {
    let mut buffer = [0u8; REPORT_LENGTH];
    buffer[0] = 0x48;
    let result = device.get_feature_report(&mut buffer);
    let at = start.elapsed().as_millis();
    match result {
        Ok(length) => {
            let data = hex(&buffer[..length.min(REPORT_LENGTH)]);
            println!("[{at:>6} ms] GET 0x48 ({stage}): {length}/32 {data}");
            length > 0
        }
        Err(error) => {
            println!("[{at:>6} ms] GET 0x48 ({stage}): ERROR {error}");
            false
        }
    }
}

fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let get_first = match args.first().map(String::as_str) {
        Some("a") => false,
        Some("b") => true,
        _ => return Err("usage: dial_probe <a|b> [--replug] [--seconds N]".into()),
    };
    let seconds = match args.iter().position(|arg| arg == "--seconds") {
        Some(index) => args.get(index + 1).ok_or("--seconds needs a value")?.parse::<u64>()?,
        None => 15,
    };

    if args.iter().any(|arg| arg == "--replug") {
        println!("Odlacz hub USB...");
        wait_for_presence(false)?;
        println!("Odlaczony. Podlacz hub ponownie...");
        wait_for_presence(true)?;
        println!("Wykryty. Czekam 3 s na ustabilizowanie.");
        thread::sleep(Duration::from_secs(3));
    }

    let api = HidApi::new()?;
    let device = api.open(VENDOR_ID, DIAL_PRODUCT_ID)?;
    let start = Instant::now();
    println!("Wariant {}", if get_first { "B (GET przed SET)" } else { "A (bez GET przed SET)" });

    if get_first {
        get_48(&device, start, "przed SET");
    }

    let mut report = [0u8; REPORT_LENGTH];
    report[..3].copy_from_slice(&[0x03, 0x49, 0x01]);
    device.send_feature_report(&report)?;
    println!("[{:>6} ms] SET 03 49 01: przyjety przez Windows", start.elapsed().as_millis());
    thread::sleep(Duration::from_millis(200));
    let active = get_48(&device, start, "po SET");

    println!("Obracaj i wciskaj dial przez {seconds} s...");
    let deadline = Instant::now() + Duration::from_secs(seconds);
    let mut buffer = [0u8; 64];
    let mut reports = 0u32;
    while Instant::now() < deadline {
        let length = device.read_timeout(&mut buffer, 100)?;
        if length > 0 {
            reports += 1;
            println!("[{:>6} ms] IN {}", start.elapsed().as_millis(), hex(&buffer[..length.min(8)]));
        }
    }

    let active_at_end = get_48(&device, start, "koniec");
    println!("WYNIK: software_mode_po_SET={active} software_mode_na_koncu={active_at_end} raporty={reports}");
    Ok(())
}
