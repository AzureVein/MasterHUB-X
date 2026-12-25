//! What the modules should show. Kept here, so it can be sent again when the transport is restarted.

use crate::animations::Player;
use crate::turns::Turner;
use crate::SessionControl;
use jpeg_encoder::{ColorType, Encoder, SamplingFactor};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::io::Write as _;
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::ipc::{InvokeBody, Request};
use tauri::State;

const KEY_SIZE: u16 = 72;
const DIAL_SIZE: u16 = 240;
/// The transport refuses pictures over 64 KiB.
const MAX_JPEG_LENGTH: usize = 60 * 1024;

#[derive(Default)]
struct Current {
    lines: BTreeMap<String, String>,
    /// Set while a transport is ready to accept commands.
    transport: Option<Arc<SessionControl>>,
}

#[derive(Default)]
pub struct Outputs { current: Mutex<Current> }

impl Outputs {
    fn current(&self) -> MutexGuard<'_, Current> { self.current.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

    pub(crate) fn attach(&self, transport: Arc<SessionControl>) {
        let mut current = self.current();
        for line in current.lines.values() { send(&transport, line); }
        current.transport = Some(transport);
    }

    pub(crate) fn detach(&self) { self.current().transport = None; }

    /// Percent of the volume that each knob controls, for the lights that follow it.
    pub(crate) fn set_knob_levels(&self, levels: [Option<u8>; 3]) {
        self.set("levels-knobs".into(), &json!({ "kind": "levels", "data": { "device": "knobs", "levels": levels } }));
    }

    fn set(&self, key: String, command: &Value) { self.set_line(key, &command.to_string()); }

    /// Only for a moment, so it is not kept for a transport that starts later.
    pub(crate) fn send_once(&self, line: &str) {
        if let Some(transport) = &self.current().transport { send(transport, line); }
    }

    pub(crate) fn set_line(&self, key: String, line: &str) {
        let mut current = self.current();
        if current.lines.get(&key).is_some_and(|known| known == line) { return; }
        if let Some(transport) = &current.transport { send(transport, line); }
        current.lines.insert(key, line.into());
    }
}

fn send(transport: &SessionControl, line: &str) {
    if let Some(writer) = transport.stdin().as_mut() {
        // A broken pipe means that the transport has ended, which its own thread reports.
        if let Err(error) = writeln!(writer, "{line}").and_then(|()| writer.flush()) { eprintln!("[HID-TRANSPORT-SEND-ERROR] {error}"); }
    }
}

/// Name of the screen in the UI: `dial` or `button-1`.
fn screen(name: &str) -> Option<(&'static str, u8, u16)> {
    if name == "dial" { return Some(("dial", 0, DIAL_SIZE)); }
    let number: u8 = name.strip_prefix("button-")?.parse().ok()?;
    (1..=15).contains(&number).then(|| ("keys", number - 1, KEY_SIZE))
}

/// Baseline JPEG with full colour resolution, as in the pictures sent by the original program.
fn encode(pixels: &[u8], width: u16, height: u16, best: u8) -> Result<Vec<u8>, String> {
    if pixels.len() != usize::from(width) * usize::from(height) * 4 { return Err("Obraz ma zły rozmiar.".into()); }
    for quality in [best, 80, 65, 45] {
        let mut jpeg = Vec::new();
        let mut encoder = Encoder::new(&mut jpeg, quality);
        encoder.set_sampling_factor(SamplingFactor::F_1_1);
        encoder.encode(pixels, width, height, ColorType::Rgba).map_err(|error| error.to_string())?;
        if jpeg.len() <= MAX_JPEG_LENGTH { return Ok(jpeg); }
    }
    Err("Obraz jest zbyt złożony dla tego ekranu.".into())
}

fn hex(bytes: &[u8]) -> String { bytes.iter().fold(String::with_capacity(bytes.len() * 2), |mut text, byte| { let _ = write!(text, "{byte:02x}"); text }) }

/// One picture for the screens of all keys.
pub(crate) fn encode_panel(pixels: &[u8], width: u16, height: u16, best: u8) -> Result<String, String> {
    Ok(json!({ "kind": "panel", "data": { "jpeg": hex(&encode(pixels, width, height, best)?) } }).to_string())
}

/// The command of a still picture for the transport.
pub(crate) fn encode_still(name: &str, pixels: &[u8]) -> Result<String, String> { image_line(name, pixels, 92) }

/// The command for the transport.
fn image_line(name: &str, pixels: &[u8], best: u8) -> Result<String, String> {
    let (device, slot, size) = screen(name).ok_or("Nieznany ekran.")?;
    let jpeg = hex(&encode(pixels, size, size, best)?);
    Ok(json!({ "kind": "image", "data": { "device": device, "slot": slot, "jpeg": jpeg } }).to_string())
}

/// Smaller than a still picture, because many of them are sent.
pub(crate) fn encode_frame(name: &str, pixels: &[u8]) -> Result<String, String> { image_line(name, pixels, 85) }

/// The body holds RGBA pixels, the `screen` header says where they go. With `turn` the old picture turns into the new one.
#[tauri::command]
pub fn set_screen(request: Request<'_>, outputs: State<'_, Outputs>, player: State<'_, Player>, turner: State<'_, Turner>) -> Result<(), String> {
    let name = request.headers().get("screen").and_then(|value| value.to_str().ok()).unwrap_or_default();
    let InvokeBody::Raw(pixels) = request.body() else { return Err("Obraz dotarł w złym formacie.".into()) };
    let line = encode_still(name, pixels)?;
    player.stop(name);
    turner.show(name, pixels, line, request.headers().contains_key("turn"), std::time::Instant::now(), &outputs);
    Ok(())
}

/// `elements` is checked by the transport (`ElementLight` in crates/hardware-transport-windows).
#[tauri::command]
pub fn set_light(outputs: State<'_, Outputs>, device: String, elements: Vec<Value>) {
    outputs.set(format!("light-{device}"), &json!({ "kind": "light", "data": { "device": device, "elements": elements } }));
}

#[tauri::command]
pub fn set_screen_brightness(outputs: State<'_, Outputs>, device: String, percent: u8) {
    outputs.set(format!("brightness-{device}"), &json!({ "kind": "screenBrightness", "data": { "device": device, "percent": percent } }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn screens_of_the_ui_match_the_hardware_slots() {
        assert_eq!(screen("button-1"), Some(("keys", 0, 72)));
        assert_eq!(screen("button-15"), Some(("keys", 14, 72)));
        assert_eq!(screen("dial"), Some(("dial", 0, 240)));
        for name in ["button-0", "button-16", "knob-1", ""] { assert_eq!(screen(name), None); }
    }

    #[test]
    fn even_noise_fits_the_limit_as_a_baseline_jpeg() {
        let mut seed = 1u32;
        let noise: Vec<u8> = (0..240 * 240 * 4).map(|_| { seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223); (seed >> 24) as u8 }).collect();
        let jpeg = encode(&noise, 240, 240, 92).unwrap();
        assert!(jpeg.len() <= MAX_JPEG_LENGTH, "{}", jpeg.len());
        assert!(jpeg.starts_with(&[0xFF, 0xD8, 0xFF, 0xE0]) && jpeg.ends_with(&[0xFF, 0xD9]));
        assert!(jpeg.windows(2).any(|pair| pair == [0xFF, 0xC0]), "baseline");
        assert!(encode(&noise, 72, 72, 92).is_err());
    }
}
