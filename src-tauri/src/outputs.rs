//! What the modules should show. Kept here, so it can be sent again when the transport is restarted.

use crate::animations::Player;
use crate::turns::Turner;
use crate::SessionControl;
use jpeg_encoder::{ColorType, Encoder, SamplingFactor};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::io::Write as _;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, State};

const KEY_SIZE: u16 = 72;
const DIAL_SIZE: u16 = 240;
/// The transport refuses pictures over 64 KiB.
const MAX_JPEG_LENGTH: usize = 60 * 1024;

/// Windows connects the modules again after waking up.
const AFTER_WAKING: Duration = Duration::from_secs(60);

/// The effect of a light in the command for the transport, as in src/light.ts.
const MUSIC: &str = "\"effect\":13,";

#[derive(Default)]
struct Current {
    lines: BTreeMap<String, String>,
    /// Keys that show a part of a shared picture instead of their own line.
    covered: BTreeSet<String>,
    /// Set while a transport is ready to accept commands.
    transport: Option<Arc<SessionControl>>,
    /// The computer sleeps or shuts down. New pictures wait until it wakes up.
    asleep: bool,
    woke: Option<Instant>,
}

#[derive(Default)]
pub struct Outputs { current: Mutex<Current> }

impl Outputs {
    fn current(&self) -> MutexGuard<'_, Current> { self.current.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

    pub(crate) fn attach(&self, transport: Arc<SessionControl>) {
        let mut current = self.current();
        current.transport = Some(transport);
        current.send_all();
    }

    pub(crate) fn detach(&self) { self.current().transport = None; }

    /// Percent of the volume that each knob controls, for the lights that follow it.
    pub(crate) fn set_knob_levels(&self, module: u8, levels: [Option<u8>; 3]) {
        let device = device_name("knobs", module);
        self.set(format!("levels-{device}"), &json!({ "kind": "levels", "data": { "device": device, "levels": levels } }));
    }

    /// Whether some light moves with the music.
    fn follows_music(&self) -> bool { self.current().lines.iter().any(|(key, line)| key.starts_with("light-") && line.contains(MUSIC)) }

    /// Black screens and no lights, also when the pictures move. The modules keep the last thing they got for as long as they have power.
    pub(crate) fn sleep(&self) {
        let mut current = self.current();
        current.asleep = true;
        current.send_all();
    }

    /// Everything as it was before.
    pub(crate) fn wake(&self) {
        let mut current = self.current();
        if !std::mem::take(&mut current.asleep) { return; }
        current.woke = Some(Instant::now());
        current.send_all();
    }

    /// Whether a module that disconnects now does it because of the sleep.
    pub(crate) fn slept_lately(&self) -> bool {
        let current = self.current();
        current.asleep || current.woke.is_some_and(|woke| woke.elapsed() < AFTER_WAKING)
    }

    fn set(&self, key: String, command: &Value) { self.set_line(key, &command.to_string()); }

    /// Only for a moment, so it is not kept for a transport that starts later.
    pub(crate) fn send_once(&self, line: &str) {
        let current = self.current();
        if let (Some(transport), false) = (&current.transport, current.asleep) { send(transport, line); }
    }

    /// One picture for all keys of a module, which take their own ones back with the next `set_line`.
    pub(crate) fn send_panel(&self, module: u8, line: &str) {
        self.send_once(line);
        self.current().covered.extend((0..15).map(|key| key_name(module, key)));
    }

    pub(crate) fn set_line(&self, key: String, line: &str) {
        let mut current = self.current();
        if !current.covered.remove(&key) && current.lines.get(&key).is_some_and(|known| known == line) { return; }
        if let (Some(transport), false) = (&current.transport, current.asleep) { send(transport, line); }
        current.lines.insert(key, line.into());
    }
}

impl Current {
    fn send_all(&self) {
        let Some(transport) = &self.transport else { return };
        for (key, line) in &self.lines {
            if !self.asleep { send(transport, line); }
            else if let Some(line) = dark(key, line) { send(transport, &line); }
        }
    }
}

/// What makes one target dark. `None` for a setting that shows nothing by itself.
fn dark(key: &str, line: &str) -> Option<String> {
    if let Some((_, _, size)) = screen(key) { return encode_frame(key, &[0, 0, 0, 255].repeat(usize::from(size) * usize::from(size))).ok(); }
    if !key.starts_with("light-") { return None; }
    let mut command: Value = serde_json::from_str(line).ok()?;
    for element in command.pointer_mut("/data/elements")?.as_array_mut()? { element["effect"] = 0.into(); }
    Some(command.to_string())
}

fn send(transport: &SessionControl, line: &str) {
    if let Some(writer) = transport.stdin().as_mut() {
        // A broken pipe means that the transport has ended, which its own thread reports.
        if let Err(error) = writeln!(writer, "{line}").and_then(|()| writer.flush()) { eprintln!("[HID-TRANSPORT-SEND-ERROR] {error}"); }
    }
}

/// More modules of one kind have no numbers in the transport.
const MODULES: u8 = 8;

/// `keys` for the first module of its kind, `keys.2` for the next one, as in the transport.
fn device_name(kind: &str, module: u8) -> String { if module == 0 { kind.into() } else { format!("{kind}.{}", module + 1) } }

/// The number that `device_name` has added, from 0.
pub(crate) fn module_of(device: &str) -> u8 { device.split_once('.').and_then(|(_, number)| number.parse::<u8>().ok()).map_or(0, |number| number.saturating_sub(1)) }

/// Of a key from 0 on its module. The second module goes on with the numbers.
pub(crate) fn key_name(module: u8, key: usize) -> String { format!("button-{}", usize::from(module) * 15 + key + 1) }

/// The module of a key and its place there, both from 0.
pub(crate) fn key_of(screen: &str) -> Option<(u8, usize)> {
    let key = screen.strip_prefix("button-")?.parse::<usize>().ok()?.checked_sub(1)?;
    (key < usize::from(MODULES) * 15).then_some(((key / 15) as u8, key % 15))
}

/// The number of a dial from 0. The first one is `dial`, the next one `dial-2`.
pub(crate) fn dial_of(screen: &str) -> Option<u8> {
    if screen == "dial" { return Some(0); }
    let number = screen.strip_prefix("dial-")?.parse::<u8>().ok()?;
    (2..=MODULES).contains(&number).then(|| number - 1)
}

/// The module, the place on it and the size of a screen of the UI.
fn screen(name: &str) -> Option<(String, u8, u16)> {
    if let Some(module) = dial_of(name) { return Some((device_name("dial", module), 0, DIAL_SIZE)); }
    let (module, key) = key_of(name)?;
    Some((device_name("keys", module), key as u8, KEY_SIZE))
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

/// One picture for the screens of all keys of a module.
pub(crate) fn encode_panel(module: u8, pixels: &[u8], width: u16, height: u16, best: u8) -> Result<String, String> {
    Ok(json!({ "kind": "panel", "data": { "device": device_name("keys", module), "jpeg": hex(&encode(pixels, width, height, best)?) } }).to_string())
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
pub fn set_light(app: AppHandle, outputs: State<'_, Outputs>, device: String, elements: Vec<Value>) {
    outputs.set(format!("light-{device}"), &json!({ "kind": "light", "data": { "device": device, "elements": elements } }));
    crate::sound::follow(&app, outputs.follows_music());
}

#[tauri::command]
pub fn set_screen_brightness(outputs: State<'_, Outputs>, device: String, percent: u8) {
    outputs.set(format!("brightness-{device}"), &json!({ "kind": "screenBrightness", "data": { "device": device, "percent": percent } }));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn everything_that_shines_goes_dark() {
        let light = json!({ "kind": "light", "data": { "device": "knobs", "elements": [{ "element": 1, "effect": 10, "brightness": 80 }, { "element": 2, "effect": 1, "brightness": 40 }] } }).to_string();
        let off: Value = serde_json::from_str(&dark("light-knobs", &light).unwrap()).unwrap();
        assert_eq!(off["data"]["elements"], json!([{ "element": 1, "effect": 0, "brightness": 80 }, { "element": 2, "effect": 0, "brightness": 40 }]));
        assert_eq!(dark("button-3", ""), encode_frame("button-3", &[0, 0, 0, 255].repeat(72 * 72)).ok());
        assert!(dark("dial", "").is_some_and(|line| line.contains("\"dial\"")));
        assert_eq!((dark("levels-knobs", "{}"), dark("brightness-keys", "{}")), (None, None));
    }

    #[test]
    fn a_change_during_sleep_is_kept_for_later() {
        let outputs = Outputs::default();
        outputs.wake();
        assert!(!outputs.slept_lately());
        outputs.sleep();
        outputs.set_line("dial".into(), "new");
        assert!(outputs.slept_lately() && outputs.current().lines["dial"] == "new");
        outputs.wake();
        assert!(outputs.slept_lately() && !outputs.current().asleep);
    }

    #[test]
    fn a_key_takes_its_picture_back_from_the_shared_one() {
        let outputs = Outputs::default();
        outputs.set_line("button-2".into(), "own");
        outputs.send_panel(0, "all");
        assert!(outputs.current().covered.contains("button-2"));
        outputs.set_line("button-2".into(), "own");
        assert!(!outputs.current().covered.contains("button-2") && outputs.current().covered.len() == 14);
    }

    #[test]
    fn screens_of_the_ui_match_the_hardware_slots() {
        assert_eq!(screen("button-1"), Some(("keys".into(), 0, 72)));
        assert_eq!(screen("button-15"), Some(("keys".into(), 14, 72)));
        assert_eq!(screen("dial"), Some(("dial".into(), 0, 240)));
        assert_eq!((screen("button-16"), screen("button-45")), (Some(("keys.2".into(), 0, 72)), Some(("keys.3".into(), 14, 72))));
        assert_eq!(screen("dial-2"), Some(("dial.2".into(), 0, 240)));
        for name in ["button-0", "button-121", "knob-1", "dial-1", "dial-9", ""] { assert_eq!(screen(name), None); }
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
