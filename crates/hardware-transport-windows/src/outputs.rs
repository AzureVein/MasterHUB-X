//! What the modules should show. Workers send it, and send it again after a module is replugged.

use hardware_core::DeviceKind;
use crate::seats::read_name;
use crate::lights::{ElementLight, LightSender};
use hardware_protocol::output::{image_reports, panel_reports, screen_brightness_report, HostReport};
use serde::Deserialize;
use std::{collections::{BTreeMap, HashMap}, sync::{Mutex, MutexGuard}, time::{Duration, Instant}};

/// One line of JSON from the app.
#[derive(Debug, Deserialize)]
#[serde(tag = "kind", content = "data", rename_all = "camelCase")]
enum HostCommand {
    /// `jpeg` is written as hexadecimal digits.
    Image { device: String, slot: u8, jpeg: String },
    /// All keys at once, for a moment. It is not sent again after a replug, because the keys have pictures of their own.
    Panel {
        #[serde(default = "first_keys")]
        device: String,
        jpeg: String,
    },
    /// Elements that are not listed keep the lights they have.
    Light { device: String, elements: Vec<ElementLight> },
    /// Percent for each control of the module, for lights that follow it.
    Levels { device: String, levels: Vec<Option<u8>> },
    /// How strongly the music beats now, in percent.
    Sound { pulse: u8 },
    ScreenBrightness { device: String, percent: u8 },
}

fn first_keys() -> String { "keys".into() }

/// The product and the number of a module among the ones of its kind, from 0.
pub type Unit = (u16, u8);

/// Sent in this order.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Part { ScreenBrightness, Panel, Image(u8) }

#[derive(Default)]
struct Store {
    version: u64,
    parts: BTreeMap<(Unit, Part), (u64, Vec<HostReport>)>,
    panels: HashMap<Unit, (u64, Vec<HostReport>)>,
    lights: HashMap<Unit, Vec<ElementLight>>,
    levels: HashMap<Unit, Vec<Option<u8>>>,
    pulse: u8,
}

/// How often a module with lights is checked for a new color when nothing was sent.
const IDLE_LIGHT_PAUSE: Duration = Duration::from_millis(20);

pub struct Outputs {
    store: Mutex<Store>,
    /// Common start of all light effects, so that the modules move together.
    started: Instant,
}

impl Default for Outputs {
    fn default() -> Self { Self { store: Mutex::default(), started: Instant::now() } }
}

/// What one worker has already sent to its device.
#[derive(Default)]
pub struct SentOutputs {
    versions: HashMap<Part, u64>,
    /// When a part was sent, to keep moving pictures out of the log.
    times: HashMap<Part, Instant>,
    lights: LightSender,
}

impl Outputs {
    fn store(&self) -> MutexGuard<'_, Store> { self.store.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

    /// Newer contents replace older ones that were not sent yet.
    pub fn accept(&self, line: &str) -> Result<(), String> {
        let (product, part, reports) = match serde_json::from_str(line).map_err(|error| error.to_string())? {
            HostCommand::Image { device, slot, jpeg } => {
                let (product, kind) = device_kind(&device)?;
                (product, Part::Image(slot), image_reports(kind, slot, &from_hex(&jpeg)?)?)
            }
            HostCommand::Panel { device, jpeg } => {
                let (unit, kind) = device_kind(&device)?;
                if kind != DeviceKind::Keys15Ips { return Err(format!("{device} has no common screen")); }
                let reports = panel_reports(&from_hex(&jpeg)?)?;
                let mut store = self.store();
                store.version += 1;
                let version = store.version;
                store.panels.insert(unit, (version, reports));
                return Ok(());
            }
            HostCommand::Light { device, elements } => {
                let (product, kind) = device_kind(&device)?;
                elements.iter().try_for_each(|light| light.check(kind))?;
                self.store().lights.insert(product, elements);
                return Ok(());
            }
            HostCommand::Levels { device, levels } => {
                self.store().levels.insert(device_kind(&device)?.0, levels);
                return Ok(());
            }
            HostCommand::Sound { pulse } => {
                self.store().pulse = pulse;
                return Ok(());
            }
            HostCommand::ScreenBrightness { device, percent } => {
                let (product, kind) = device_kind(&device)?;
                (product, Part::ScreenBrightness, vec![screen_brightness_report(kind, percent)?])
            }
        };
        let mut store = self.store();
        store.version += 1;
        let version = store.version;
        store.parts.insert((product, part), (version, reports));
        Ok(())
    }

    /// The next thing to send to this device. It counts as sent from now on. The part that has waited longest goes first,
    /// so that moving pictures on some keys never hold back the other ones.
    pub fn take_next(&self, product: Unit, sent: &mut SentOutputs) -> Option<(Part, Vec<HostReport>)> {
        let mut store = self.store();
        if let Some((version, reports)) = store.panels.remove(&product) {
            // It covers the pictures that came before it.
            for ((owner, part), (older, _)) in &store.parts {
                if *owner == product && matches!(part, Part::Image(_)) && *older < version { sent.versions.insert(*part, *older); }
            }
            return Some((Part::Panel, reports));
        }
        let (part, version, reports) = store.parts.iter()
            .filter(|((owner, _), _)| *owner == product)
            .map(|((_, part), (version, reports))| (*part, *version, reports))
            .filter(|(part, version, _)| sent.versions.get(part) != Some(version))
            .min_by_key(|(part, _, _)| (*part != Part::ScreenBrightness, sent.versions.get(part).copied().unwrap_or(0), *part))?;
        sent.versions.insert(part, version);
        Some((part, reports.clone()))
    }

    /// The next light report, and the time until another one may be needed.
    pub fn next_light(&self, product: Unit, sent: &mut SentOutputs, now: Instant) -> (Option<HostReport>, Duration) {
        let store = self.store();
        let Some(lights) = store.lights.get(&product) else { return (None, Duration::MAX) };
        let device = DeviceKind::from_vid_pid(crate::VENDOR_ID, product.0);
        if let Some(levels) = store.levels.get(&product) { sent.lights.set_levels(device, levels); }
        sent.lights.set_pulse(store.pulse);
        let report = sent.lights.next(device, lights, now.duration_since(self.started).as_secs_f64(), now);
        let wait = sent.lights.wait(device, lights, now);
        // Nothing changed, so there is no need to look again at once.
        (report, if wait == Duration::ZERO { IDLE_LIGHT_PAUSE } else { wait })
    }
}

impl SentOutputs {
    /// False for a picture that comes soon after the last one on the same screen.
    pub fn worth_logging(&mut self, part: Part, now: Instant) -> bool {
        self.times.insert(part, now).is_none_or(|last| now.duration_since(last) >= Duration::from_secs(1))
    }

    /// The part has not arrived and is to be sent again.
    pub fn again(&mut self, part: Part) { self.versions.remove(&part); }

    /// A light can follow the position of a fader.
    pub fn fader_moved(&mut self, fader: u8, percent: u8) { self.lights.set_position(fader, percent); }
}

fn device_kind(id: &str) -> Result<(Unit, DeviceKind), String> {
    let (kind, seat) = read_name(id).ok_or_else(|| format!("unknown device {id}"))?;
    let product = match kind { "base" => 0x01F6, "keys" => 0x01FE, "faders" => 0x0200, "knobs" => 0x0202, "dial" => 0x0206, _ => return Err(format!("unknown device {id}")) };
    Ok(((product, seat), DeviceKind::from_vid_pid(crate::VENDOR_ID, product)))
}

fn from_hex(text: &str) -> Result<Vec<u8>, String> {
    let digit = |byte: u8| (byte as char).to_digit(16).map(|digit| digit as u8).ok_or_else(|| "wrong hexadecimal digit".to_string());
    if text.len() % 2 != 0 { return Err("odd number of hexadecimal digits".into()); }
    text.as_bytes().chunks(2).map(|pair| Ok(digit(pair[0])? << 4 | digit(pair[1])?)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEYS: Unit = (0x01FE, 0);
    const FADERS: Unit = (0x0200, 0);

    fn image(slot: u8, byte: &str) -> String { format!(r#"{{"kind":"image","data":{{"device":"keys","slot":{slot},"jpeg":"ffd8{byte}ffd9"}}}}"#) }
    fn light(red: u8) -> String { format!(r#"{{"kind":"light","data":{{"device":"faders","elements":[{{"element":1,"effect":1,"color":[{red},0,0],"color2":[0,0,0],"reverse":false,"brightness":50,"speed":50}}]}}}}"#) }
    fn drain(outputs: &Outputs, product: Unit, sent: &mut SentOutputs) -> Vec<Part> {
        std::iter::from_fn(|| outputs.take_next(product, sent).map(|(part, _)| part)).collect()
    }

    #[test]
    fn a_panel_covers_older_pictures_and_is_forgotten() {
        let outputs = Outputs::default();
        outputs.accept(&image(1, "01")).unwrap();
        outputs.accept(r#"{"kind":"panel","data":{"jpeg":"ffd801ffd9"}}"#).unwrap();
        outputs.accept(&image(2, "01")).unwrap();
        let mut sent = SentOutputs::default();
        assert_eq!(drain(&outputs, KEYS, &mut sent), [Part::Panel, Part::Image(2)]);
        assert_eq!(drain(&outputs, KEYS, &mut SentOutputs::default()), [Part::Image(1), Part::Image(2)]);
    }

    #[test]
    fn two_modules_of_one_kind_have_their_own_pictures() {
        let outputs = Outputs::default();
        outputs.accept(&image(1, "01")).unwrap();
        outputs.accept(&image(2, "01").replace("keys", "keys.2")).unwrap();
        outputs.accept(r#"{"kind":"panel","data":{"device":"keys.2","jpeg":"ffd801ffd9"}}"#).unwrap();
        assert_eq!(drain(&outputs, KEYS, &mut SentOutputs::default()), [Part::Image(1)]);
        assert_eq!(drain(&outputs, (KEYS.0, 1), &mut SentOutputs::default()), [Part::Panel]);
        assert!(outputs.accept(r#"{"kind":"panel","data":{"device":"dial","jpeg":"ffd801ffd9"}}"#).is_err());
    }

    #[test]
    fn everything_is_sent_once_and_again_after_a_replug() {
        let outputs = Outputs::default();
        outputs.accept(&image(3, "01")).unwrap();
        outputs.accept(&image(1, "01")).unwrap();
        outputs.accept(r#"{"kind":"screenBrightness","data":{"device":"keys","percent":70}}"#).unwrap();
        let mut sent = SentOutputs::default();
        let all = [Part::ScreenBrightness, Part::Image(1), Part::Image(3)];
        assert_eq!(drain(&outputs, KEYS, &mut sent), all);
        assert!(drain(&outputs, KEYS, &mut sent).is_empty());
        assert!(drain(&outputs, FADERS, &mut SentOutputs::default()).is_empty());
        assert_eq!(drain(&outputs, KEYS, &mut SentOutputs::default()), all);
    }

    #[test]
    fn moving_pictures_take_turns() {
        let outputs = Outputs::default();
        let mut sent = SentOutputs::default();
        let mut order = Vec::new();
        for round in 0..4 {
            // The pictures change faster than they can be sent.
            for slot in 0..4 { outputs.accept(&image(slot, &format!("{:02x}", round * 4 + slot))).unwrap(); }
            for _ in 0..2 { order.push(outputs.take_next(KEYS, &mut sent).unwrap().0); }
        }
        assert_eq!(order, [0, 1, 2, 3, 0, 1, 2, 3].map(Part::Image));
        let now = Instant::now();
        assert!(sent.worth_logging(Part::Image(0), now) && !sent.worth_logging(Part::Image(0), now + Duration::from_millis(50)));
    }

    #[test]
    fn only_the_newest_picture_is_sent() {
        let outputs = Outputs::default();
        outputs.accept(&image(0, "01")).unwrap();
        outputs.accept(&image(0, "02")).unwrap();
        let mut sent = SentOutputs::default();
        let (_, reports) = outputs.take_next(KEYS, &mut sent).unwrap();
        assert!(matches!(&reports[0], HostReport::Output(bytes) if bytes[10] == 2));
        assert_eq!(outputs.take_next(KEYS, &mut sent), None);
    }

    #[test]
    fn the_newest_light_arrives_and_is_sent_again_after_a_replug() {
        let (outputs, start) = (Outputs::default(), Instant::now());
        for red in 1..=3 { outputs.accept(&light(red)).unwrap(); }
        let send_all = |from: u64| {
            let mut sent = SentOutputs::default();
            (0..10).filter_map(|step| outputs.next_light(FADERS, &mut sent, start + Duration::from_millis(from + step * 50)).0).collect::<Vec<_>>()
        };
        for from in [100, 5000] {
            let reports = send_all(from);
            assert_eq!(reports.len(), 3);
            assert!(matches!(&reports[2], HostReport::Output(bytes) if bytes[1] == 0x2D && bytes[4] == 3));
        }
        assert_eq!(outputs.next_light(KEYS, &mut SentOutputs::default(), start), (None, Duration::MAX));
    }

    #[test]
    fn wrong_commands_are_refused() {
        for line in ["", "{}", r#"{"kind":"firmware","data":{}}"#, &image(15, "01"), &image(0, "0"), &image(0, "zz"), &light(1).replace("faders", "roller")] {
            assert!(Outputs::default().accept(line).is_err(), "{line}");
        }
    }
}
