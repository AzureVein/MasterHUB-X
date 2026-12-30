#![forbid(unsafe_code)]

mod lights;
mod outputs;
mod seats;
mod supervisor;

use hardware_core::{
    ControlId, DeviceIdentity, DeviceKind, EventKind, HardwareCore, HardwareEvent,
    RotationDirection,
};
use hardware_protocol::{output::HostReport, placement::{base_ports, placement}};
use hidapi::{HidApi, HidDevice, HidError};
use outputs::{Outputs, Part, SentOutputs};
use seats::{device_name, key_of, Seats};
use usb_ports_windows::{hid_devices, usb_place, UsbPlace};
use serde::{Deserialize, Serialize};
use supervisor::{Backend, DeviceState, FoundDevice, Supervisor, Worker, WorkerUpdate};
use std::{
    ffi::CString,
    collections::{HashMap, VecDeque},
    fmt,
    fs::{self, File},
    io::{self, BufRead, BufWriter, Write},
    process,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Mutex,
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const VENDOR_ID: u16 = 0x2516;
const DIAL_PRODUCT_ID: u16 = 0x0206;
const KNOBS_PRODUCT_ID: u16 = 0x0202;
const FADERS_PRODUCT_ID: u16 = 0x0200;
const BASE_PRODUCT_ID: u16 = 0x01F6;
const KEYS_PRODUCT_ID: u16 = 0x01FE;
// The original Master Hub capture shows these two 32-byte Feature reports
// sent to PID 01FE, report ID 0x03, command 0x3A, with selector 0x00 then 0x01.
const KEYS_INIT_REPORTS: [[u8; 32]; 2] = [
    [
     0x03, 0x3A, 0x00, 0x03, 0x05, 0x0F, 0xE0, 0x01,
     0x10, 0x01, 0x01, 0x48, 0x48, 0x00, 0x00, 0x00,
     0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
     0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
    ],
    [
     0x03, 0x3A, 0x01, 0x03, 0x05, 0x0F, 0xE0, 0x01,
     0x10, 0x01, 0x01, 0x48, 0x48, 0x00, 0x00, 0x00,
     0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
     0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
    ],
];
// The reference trace has approximately 3.99 s between the two 0x3A reports.
const KEYS_INIT_INTER_COMMAND_DELAY_MS: u64 = 4000;
const READ_TIMEOUT_MS: i32 = 100;
/// A module with a screen looks for a new picture more often, because it waits for input and for pictures in turns.
const READ_TIMEOUT_WITH_SCREEN_MS: i32 = 20;
/// Between two sends, so that input is still read while pictures are being sent. Windows can stretch a longer timeout to 16 ms.
const READ_TIMEOUT_WHILE_SENDING_MS: i32 = 0;
/// While pictures move, the next one must not be late. A sleep is exact, a timeout of a read is not.
const MOVING_PAUSE: Duration = Duration::from_millis(3);
const MOVING_FOR: Duration = Duration::from_millis(500);
const MAX_CONSECUTIVE_READ_ERRORS: u32 = 3;
/// Pictures sent in this time before a module is lost are counted in the log.
const RECENT: Duration = Duration::from_secs(10);
// Same delay as in the hardware probe that worked after a replug (examples/dial_probe.rs).
const HOTPLUG_SETTLE_MS: u64 = 3000;
const SCAN_INTERVAL: Duration = Duration::from_millis(1000);
const SUPERVISOR_TICK: Duration = Duration::from_millis(50);
/// Set to any value to write raw reports to `captures/` in bridge mode.
const CAPTURE_VARIABLE: &str = "MASTERHUBX_CAPTURE";
/// Feature report with the positions of the faders. It is only read, once after the start.
const FADER_POSITIONS_REPORT_ID: u8 = 0x33;
const DIAL_FEATURE_REPORT_LENGTH: usize = 32;
const DIAL_FIRMWARE_VERSION_REPORT_ID: u8 = 0x48;
const DIAL_MODE_SETTLE_MS: u64 = 200;
// Report 0x03, command 0x49 (set mode), 0x01 = software mode. The non-zero tail
// seen in the MasterCTRL capture is leftover buffer data, not part of the command.
const DIAL_SOFTWARE_MODE_REPORT: [u8; DIAL_FEATURE_REPORT_LENGTH] = {
    let mut report = [0u8; DIAL_FEATURE_REPORT_LENGTH];
    report[0] = 0x03;
    report[1] = 0x49;
    report[2] = 0x01;
    report
};
const DIAL_REPLUG_MESSAGE: &str = "IPS Dial nie przeszedł w tryb software. Odłącz i podłącz ponownie hub USB. Aplikacja wykryje go sama.";
const JSONL_BRIDGE_ARGUMENT: &str = "--jsonl-bridge";

const KNOWN_PRODUCTS: &[(u16, &'static str, &'static str)] = &[
    (BASE_PRODUCT_ID, "base", "Base 4×6"),
    (0x01FE, "keys", "15 IPS Buttons"),
    (FADERS_PRODUCT_ID, "faders", "5 Faders"),
    (0x0202, "knobs", "3 Knobs"),
    (DIAL_PRODUCT_ID, "dial", "IPS Dial"),
    (0x0204, "roller", "Dual Roller"),
];

struct OpenDevice {
    identity: DeviceIdentity,
    /// Its number among the modules of its kind, from 0.
    seat: u8,
    label: &'static str,
    handle: HidDevice,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeviceStatus {
    id: String,
    label: String,
    product_id: Option<u16>,
    connected: bool,
    supported: bool,
    state: DeviceState,
    detail: String,
    /// The same for this module every time it is connected. Nothing while no module has had this number.
    unit: Option<String>,
    /// `unit` of the base that the module stands on, or has stood on lately.
    hub: Option<String>,
    /// Known only for a module on the base.
    place: Option<ModulePlace>,
}

/// Cells of the base taken by a module, from 1. They may reach beyond the base.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ModulePlace {
    column: i8,
    row: i8,
    width: i8,
    height: i8,
    /// Clockwise, in degrees.
    turn: u16,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HardwareEventPayload {
    device_id: String,
    control_type: String,
    control_index: Option<u8>,
    event_type: String,
    value: Option<u8>,
    previous: Option<u8>,
    direction: Option<String>,
    raw_direction: Option<u8>,
    timestamp_ms: u128,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", content = "data", rename_all = "snake_case")]
enum BridgeMessage {
    /// Sent once, after the first scan.
    Ready(Vec<DeviceStatus>),
    /// Sent whenever a module is plugged, unplugged or changes state.
    Status(Vec<DeviceStatus>),
    Event(HardwareEventPayload),
    Error(String),
    /// For the log file of the application. It never holds a device path.
    Log(String),
    /// The base has told its position. Windows may take that for use of the computer.
    BaseReport,
    /// The keys did not take a picture in time. They are about to disconnect.
    KeysStuck(String),
    /// How long a module takes a picture of all its keys.
    Pace { device: String, milliseconds: u16 },
    Stopped,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum LogMode {
    Console,
    JsonlBridge,
}

fn timestamp_ms() -> Result<u128, Box<dyn std::error::Error + Send + Sync>> {
    Ok(SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis())
}

fn label_for(pid: u16) -> Option<(&'static str, &'static str)> {
    KNOWN_PRODUCTS
        .iter()
        .find(|(known_pid, _, _)| *known_pid == pid)
        .map(|(_, id, label)| (*id, *label))
}

fn log_line(output: &Mutex<()>, mode: LogMode, line: &str) {
    let _guard = output.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    match mode {
        LogMode::Console => println!("{line}"),
        // In bridge mode stdout is a machine-readable JSONL protocol only.
        // Human-readable diagnostics go to stderr so they cannot corrupt IPC.
        LogMode::JsonlBridge => eprintln!("{line}"),
    }
}

fn send_bridge_message(
    output: &Arc<Mutex<BufWriter<io::Stdout>>>,
    message: &BridgeMessage,
) -> io::Result<()> {
    let mut writer = output.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    serde_json::to_writer(&mut *writer, message)
        .map_err(|error| io::Error::new(io::ErrorKind::Other, error))?;
    writer.write_all(b"\n")?;
    writer.flush()
}

fn bridge_error(output: &Arc<Mutex<BufWriter<io::Stdout>>>, message: impl Into<String>) {
    let _ = send_bridge_message(output, &BridgeMessage::Error(message.into()));
}

/// For lines that also belong in the log file of the application.
fn note(context: &WorkerContext, line: &str) {
    log_line(&context.log, context.mode, line);
    if let Some(sender) = &context.bridge { let _ = send_bridge_message(sender, &BridgeMessage::Log(line.into())); }
}

/// Times of the pictures sent lately, to tell what a module was doing when it was lost.
#[derive(Default)]
struct RecentPictures(VecDeque<Instant>);

impl RecentPictures {
    fn add(&mut self, now: Instant) {
        self.0.push_back(now);
        while self.0.front().is_some_and(|first| now.duration_since(*first) > RECENT) { self.0.pop_front(); }
    }

    fn summary(&self, now: Instant) -> String {
        let count = self.0.iter().filter(|time| now.duration_since(**time) <= RECENT).count();
        let last = self.0.back().map_or("none yet".into(), |last| format!("{} ms ago", now.duration_since(*last).as_millis()));
        format!("pictures in the last {} s: {count}, last picture: {last}", RECENT.as_secs())
    }
}

/// How long the module takes one picture of all its keys. Several modules on one cable may be slower than one.
#[derive(Default)]
struct Pace { usual: f32, told: f32 }

impl Pace {
    /// A faster module than this needs no slowing down.
    const QUICK: f32 = 30.0;

    /// The usual time in milliseconds when it has changed enough to tell.
    fn add(&mut self, took: Duration) -> Option<u16> {
        let took = took.as_secs_f32() * 1000.0;
        self.usual = if self.usual == 0.0 { took } else { self.usual * 0.85 + took * 0.15 };
        let (old, new) = (self.told.max(Self::QUICK), self.usual.max(Self::QUICK));
        ((new - old).abs() > old * 0.25).then(|| { self.told = new; new as u16 })
    }
}

fn device_id(kind: DeviceKind) -> &'static str {
    match kind {
        DeviceKind::Base4x6 => "base",
        DeviceKind::Keys15Ips => "keys",
        DeviceKind::Faders5 => "faders",
        DeviceKind::Knobs3 => "knobs",
        DeviceKind::DialIps => "dial",
        DeviceKind::Roller2 => "roller",
        DeviceKind::Unknown { .. } => "unknown",
    }
}

/// Controls on one module of each kind. The second module goes on with the numbers.
fn numbered(event: &HardwareEvent, index: u8, seat: u8) -> u8 {
    let count = match event.device { DeviceKind::Keys15Ips => 15, DeviceKind::Faders5 => 5, DeviceKind::Knobs3 => 3, DeviceKind::Roller2 => 2, _ => 1 };
    index.saturating_add(count * seat)
}

fn event_to_payload(event: HardwareEvent, seat: u8) -> HardwareEventPayload {
    let (control_type, control_index) = match event.control {
        ControlId::Button(index) => ("button", Some(index)),
        ControlId::Fader(index) => ("fader", Some(index)),
        // Keep the mapping verified in Alpha 0.4.x: wire IDs 1, 0, 2
        // correspond to physical top, lower-left, lower-right.
        ControlId::Knob(index) => ("knob", Some(match index { 1 => 2, 0 => 1, 2 => 3, other => other })),
        ControlId::KnobButton(index) => ("knobButton", Some(match index { 1 => 2, 0 => 1, 2 => 3, other => other })),
        ControlId::DialRotation => ("dialRotation", (seat > 0).then_some(1)),
        ControlId::DialButton => ("dialButton", (seat > 0).then_some(1)),
        ControlId::Roller(index) => ("roller", Some(index)),
        ControlId::Base => ("base", None),
    };

    let control_index = control_index.map(|index| numbered(&event, index, seat));
    let mut payload = HardwareEventPayload {
        device_id: device_name(device_id(event.device), seat),
        control_type: control_type.into(),
        control_index,
        event_type: "unknown".into(),
        value: None,
        previous: None,
        direction: None,
        raw_direction: None,
        timestamp_ms: timestamp_ms().unwrap_or_default(),
    };

    match event.kind {
        EventKind::ButtonPressed => payload.event_type = "buttonPressed".into(),
        EventKind::ButtonReleased => payload.event_type = "buttonReleased".into(),
        EventKind::FaderValueChanged { previous, value } => {
            payload.event_type = "faderValueChanged".into();
            payload.previous = previous;
            payload.value = Some(value);
        }
        EventKind::FaderPosition { value } => {
            payload.event_type = "faderPosition".into();
            payload.value = Some(value);
        }
        EventKind::BaseTurned { upright } => {
            payload.event_type = "baseTurned".into();
            payload.direction = Some(if upright { "upright" } else { "flat" }.into());
        }
        EventKind::KnobRotated { direction, raw_direction } => {
            payload.event_type = "knobRotated".into();
            payload.raw_direction = Some(raw_direction);
            payload.direction = Some(match direction {
                RotationDirection::Clockwise => "clockwise",
                RotationDirection::CounterClockwise => "counterClockwise",
            }.into());
        }
        EventKind::DialRotated { raw_direction } => {
            payload.event_type = "dialRotated".into();
            payload.raw_direction = Some(raw_direction);
            payload.direction = Some(match raw_direction {
                0 => "clockwise",
                1 => "counterClockwise",
                _ => "unknown",
            }.into());
        }
        EventKind::RollerRotated { up } => {
            payload.event_type = "rollerRotated".into();
            payload.direction = Some(if up { "up" } else { "down" }.into());
        }
        EventKind::DialButtonPressed => payload.event_type = "dialButtonPressed".into(),
        EventKind::DialButtonReleased => payload.event_type = "dialButtonReleased".into(),
    }

    payload
}

/// The two Feature operations dial startup needs, so tests can check their order.
trait DialFeaturePort {
    fn set_feature(&self, report: &[u8]) -> Result<(), HidError>;
    fn get_feature(&self, buffer: &mut [u8]) -> Result<usize, HidError>;
}

impl DialFeaturePort for HidDevice {
    fn set_feature(&self, report: &[u8]) -> Result<(), HidError> {
        self.send_feature_report(report)
    }

    fn get_feature(&self, buffer: &mut [u8]) -> Result<usize, HidError> {
        self.get_feature_report(buffer)
    }
}

#[derive(Debug, PartialEq)]
enum DialInitError {
    /// A USB request failed, so the whole sequence can be tried again.
    Io(String),
    /// The firmware stayed in hardware mode. Only a replug helps.
    NotConfirmed,
}

impl fmt::Display for DialInitError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(match self {
            Self::Io(message) => message,
            Self::NotConfirmed => DIAL_REPLUG_MESSAGE,
        })
    }
}

/// Puts the IPS Dial in software mode and checks that the firmware obeyed.
///
/// Nothing may be read from the dial before the SET. On hardware, a GET_FEATURE
/// 0x48 sent first returned 0 bytes, and the dial then ignored software mode
/// until the hub was replugged (see examples/dial_probe.rs).
fn initialize_dial_device(
    device: &impl DialFeaturePort,
    output: &Mutex<()>,
    mode: LogMode,
) -> Result<(), DialInitError> {
    device
        .set_feature(&DIAL_SOFTWARE_MODE_REPORT)
        .map_err(|error| DialInitError::Io(format!("IPS Dial: nie udało się wysłać polecenia trybu software: {error}")))?;
    log_line(output, mode, "[DIAL-INIT] SET 03 49 01 (software mode) sent; Windows accepted it, firmware not checked yet.");
    thread::sleep(Duration::from_millis(DIAL_MODE_SETTLE_MS));

    // 0x48 (firmware version) returns data only in software mode, so it
    // confirms the switch. A successful SET only shows that Windows took it.
    let mut buffer = [0u8; DIAL_FEATURE_REPORT_LENGTH];
    buffer[0] = DIAL_FIRMWARE_VERSION_REPORT_ID;
    let length = device
        .get_feature(&mut buffer)
        .map_err(|error| DialInitError::Io(format!("IPS Dial: nie udało się sprawdzić trybu pracy: {error}")))?;
    if length == 0 {
        return Err(DialInitError::NotConfirmed);
    }
    log_line(output, mode, &format!("[DIAL-INIT-OK] Software mode confirmed by firmware (GET 0x48 returned {length} bytes)."));
    Ok(())
}

enum KeysInit {
    Sent,
    Failed,
    Stopped,
}

fn initialize_keys_device(
    device: &HidDevice,
    stop: &AtomicBool,
    output: &Mutex<()>,
    mode: LogMode,
) -> KeysInit {
    let mut result = KeysInit::Sent;
    log_line(output, mode, "[BUTTONS-INIT] Starting captured, experimental Feature-report initialization for PID=01FE.");
    log_line(output, mode, "[BUTTONS-INIT] Only the two captured Feature reports are sent; no Output reports or display/JPEG data are sent.");

    for (index, report) in KEYS_INIT_REPORTS.iter().enumerate() {
        let hex = report.iter().map(|byte| format!("{byte:02X}")).collect::<Vec<_>>().join(" ");
        match device.send_feature_report(report) {
            Ok(()) => {
                log_line(
                    output,
                    mode,
                    &format!("[BUTTONS-INIT-OK] step={} report_id=0x03 command=0x3A selector=0x{:02X} accepted=true report_length={} bytes data={hex}",
                        index + 1, report[2], report.len()),
                );
            }
            Err(error) => {
                result = KeysInit::Failed;
                log_line(
                    output,
                    mode,
                    &format!("[BUTTONS-INIT-ERROR] step={} report_id=0x03 command=0x3A selector=0x{:02X}: {error}",
                        index + 1, report[2]),
                );
            }
        }

        if index == 0 && stopped_while_waiting(stop, KEYS_INIT_INTER_COMMAND_DELAY_MS) {
            return KeysInit::Stopped;
        }
    }

    log_line(output, mode, "[BUTTONS-INIT] Feature-report sequence finished; starting the input reader.");
    result
}

/// Sleeps in short steps. Returns true when the worker was asked to stop.
fn stopped_while_waiting(stop: &AtomicBool, milliseconds: u64) -> bool {
    let deadline = Instant::now() + Duration::from_millis(milliseconds);
    while Instant::now() < deadline {
        if stop.load(Ordering::Relaxed) { return true; }
        thread::sleep(Duration::from_millis(20));
    }
    stop.load(Ordering::Relaxed)
}

fn create_capture(product_id: u16) -> io::Result<Option<(String, BufWriter<File>)>> {
    let prefix = match product_id {
        KEYS_PRODUCT_ID => "buttons-raw",
        KNOBS_PRODUCT_ID => "knobs-raw",
        DIAL_PRODUCT_ID => "dial-raw",
        _ => return Ok(None),
    };
    fs::create_dir_all("captures")?;
    let path = format!("captures/{prefix}-{}.tsv", timestamp_ms().unwrap_or_default());
    let mut writer = BufWriter::new(File::create(&path)?);
    writeln!(writer, "timestamp_ms\tlength\thex_bytes")?;
    writer.flush()?;
    Ok(Some((path, writer)))
}

fn hex(report: &[u8]) -> String {
    report.iter().map(|byte| format!("{byte:02X}")).collect::<Vec<_>>().join(" ")
}

/// Everything a reader thread shares with the rest of the transport.
#[derive(Clone)]
struct WorkerContext {
    log: Arc<Mutex<()>>,
    mode: LogMode,
    bridge: Option<Arc<Mutex<BufWriter<io::Stdout>>>>,
    updates: mpsc::Sender<WorkerUpdate>,
    outputs: Arc<Outputs>,
}

fn send_report(device: &HidDevice, report: &HostReport) -> Result<(), HidError> {
    match report {
        HostReport::Output(bytes) => device.write(bytes).map(|_| ()),
        HostReport::Feature(bytes) => device.send_feature_report(bytes),
    }
}

/// Initializes one module and reads it until asked to stop or until the device
/// stops responding. Returning closes the HID handle; the supervisor decides
/// whether to open the device again.
fn run_device_worker(
    device: OpenDevice,
    generation: u64,
    hotplugged: bool,
    stop: &AtomicBool,
    context: &WorkerContext,
) {
    let WorkerContext { log, mode, bridge, updates, outputs } = context;
    let mode = *mode;
    let product_id = device.identity.product_id;
    let (seat, unit) = (device.seat, (device.identity.product_id, device.seat));
    let is_dial = product_id == DIAL_PRODUCT_ID;
    let is_keys = product_id == KEYS_PRODUCT_ID;
    let report_state = |state: DeviceState, detail: &str| {
        let _ = updates.send(WorkerUpdate {
            path: device.identity.path.clone(), generation, state, detail: detail.into(),
        });
    };

    log_line(log, mode, &format!(
        "[WORKER-START] {} PID={product_id:04X} timeout={READ_TIMEOUT_MS}ms generation={generation}",
        device.label
    ));

    // A freshly plugged module may still be booting. This matters most for the
    // dial: a SET it misses would be followed by GET 0x48, which locks it.
    if hotplugged && stopped_while_waiting(stop, HOTPLUG_SETTLE_MS) { return; }

    let mut problem: Option<String> = None;
    if is_dial {
        match initialize_dial_device(&device.handle, log, mode) {
            Ok(()) => log_line(log, mode, "[DIAL-INPUT-READY] IPS Dial Input reader is now waiting for reports."),
            Err(error) => {
                let retry = matches!(error, DialInitError::Io(_));
                let message = error.to_string();
                note(context, &format!("[DIAL-INIT-ERROR] {message}"));
                if retry {
                    report_state(DeviceState::Error, &message);
                    return;
                }
                if let Some(sender) = bridge { bridge_error(sender, message.clone()); }
                problem = Some(message);
            }
        }
    }
    if is_keys {
        match initialize_keys_device(&device.handle, stop, log, mode) {
            KeysInit::Stopped => return,
            KeysInit::Sent => {}
            KeysInit::Failed => problem = Some("15 IPS Buttons: nie udało się wysłać poleceń inicjalizacji.".into()),
        }
        log_line(log, mode, "[BUTTONS-INPUT-READY] 15 IPS Buttons Input reader is now waiting for reports.");
    }
    match &problem {
        Some(message) => report_state(DeviceState::Error, message),
        None => report_state(DeviceState::Ready, "Działa"),
    }

    // Raw captures are a diagnostic aid. A failure to write them must never
    // stop input, for example when the app runs from a read-only directory.
    let mut capture = None;
    if mode == LogMode::Console || std::env::var_os(CAPTURE_VARIABLE).is_some() {
        match create_capture(product_id) {
            Ok(Some((path, writer))) => {
                log_line(log, mode, &format!("[CAPTURE] {} raw reports: {path}", device.label));
                capture = Some(writer);
            }
            Ok(None) => {}
            Err(error) => log_line(log, mode, &format!("[CAPTURE-ERROR] {}: {error}", device.label)),
        }
    }

    let mut core = HardwareCore::new();
    let mut buffer = [0u8; 1024];
    let mut report_count: u64 = 0;
    let mut consecutive_errors: u32 = 0;
    let mut sent = SentOutputs::default();
    let mut send_failed = false;
    let mut lights_failed = false;
    let mut last_picture: Option<Instant> = None;
    let mut pictures = RecentPictures::default();
    let mut pace = Pace::default();
    let started = Instant::now();

    // The faders tell where they stand only when asked, so without this the first movement would act for all five.
    if product_id == FADERS_PRODUCT_ID {
        let mut answer = [0u8; 256];
        answer[0] = FADER_POSITIONS_REPORT_ID;
        match device.handle.get_feature_report(&mut answer) {
            Ok(length) => {
                let events = core.ingest_fader_positions(&device.identity, &answer[..length.min(answer.len())]);
                log_line(log, mode, &format!("[FADERS-POSITIONS] length={length} hex={} understood={}", hex(&answer[..length.min(8)]), !events.is_empty()));
                for event in events {
                    if let (ControlId::Fader(fader), EventKind::FaderPosition { value }) = (&event.control, &event.kind) { sent.fader_moved(*fader, *value); }
                    if let Some(sender) = bridge { let _ = send_bridge_message(sender, &BridgeMessage::Event(event_to_payload(event, seat))); }
                }
            }
            Err(error) => log_line(log, mode, &format!("[FADERS-POSITIONS-ERROR] {error}; the positions stay unknown until a fader moves.")),
        }
    }

    while !stop.load(Ordering::Relaxed) {
        // A module that did not start correctly gets nothing.
        let next = if problem.is_none() { outputs.take_next(unit, &mut sent) } else { None };
        if let Some((part, reports)) = &next {
            let began = Instant::now();
            match reports.iter().try_for_each(|report| send_report(&device.handle, report)) {
                Ok(()) => {
                    // Only the keys have such a picture.
                    if let Some(milliseconds) = matches!(part, Part::Panel).then(|| pace.add(began.elapsed())).flatten() {
                        let name = device_name("keys", seat);
                        note(context, &format!("[PACE] {name}: {milliseconds} ms for a picture of all keys"));
                        if let Some(sender) = bridge { let _ = send_bridge_message(sender, &BridgeMessage::Pace { device: name, milliseconds }); }
                    }
                    send_failed = false;
                    if matches!(part, Part::Image(_) | Part::Panel) { last_picture = Some(Instant::now()); pictures.add(Instant::now()); }
                    if sent.worth_logging(*part, Instant::now()) { log_line(log, mode, &format!("[SEND-OK] {} {part:?} reports={}", device.label, reports.len())); }
                }
                Err(error) => {
                    let line = format!("[SEND-ERROR] {} {part:?}: {error}; {}", device.label, pictures.summary(Instant::now()));
                    // A picture that was cut off is sent once more. Keys that have stopped taking pictures are left alone.
                    if !send_failed && !error.to_string().contains("TimedOut") { sent.again(*part); }
                    // One failure is usually followed by many more.
                    if send_failed { log_line(log, mode, &line); } else { note(context, &line); }
                    if let (Some(sender), true, false) = (bridge, is_keys && error.to_string().contains("TimedOut"), send_failed) { let _ = send_bridge_message(sender, &BridgeMessage::KeysStuck(device_name("keys", seat))); }
                    if let (Some(sender), false) = (bridge, send_failed) { bridge_error(sender, format!("{}: nie udało się wysłać wyglądu do modułu.", device.label)); }
                    send_failed = true;
                }
            }
        }
        let moving = last_picture.is_some_and(|last| last.elapsed() < MOVING_FOR);
        let mut timeout = if next.is_some() || moving { READ_TIMEOUT_WHILE_SENDING_MS } else if is_dial || is_keys { READ_TIMEOUT_WITH_SCREEN_MS } else { READ_TIMEOUT_MS };
        if problem.is_none() {
            let (light, wait) = outputs.next_light(unit, &mut sent, Instant::now());
            if let Some(report) = light {
                let result = send_report(&device.handle, &report);
                // An effect sends many reports, so only a change of the result is logged.
                match &result {
                    Err(error) if !lights_failed => note(context, &format!("[LIGHT-ERROR] {}: {error}", device.label)),
                    Ok(()) if lights_failed => log_line(log, mode, &format!("[LIGHT-OK] {}", device.label)),
                    _ => {}
                }
                lights_failed = result.is_err();
            }
            timeout = timeout.min(wait.as_millis().clamp(1, READ_TIMEOUT_MS as u128) as i32);
        }
        let length = match device.handle.read_timeout(&mut buffer, timeout) {
            Ok(length) => length,
            Err(error) => {
                consecutive_errors += 1;
                if consecutive_errors >= MAX_CONSECUTIVE_READ_ERRORS {
                    note(context, &format!("[READ-ERROR] {} PID={product_id:04X}: {error}; closing the device.", device.label));
                    break;
                }
                thread::sleep(Duration::from_millis(20));
                continue;
            }
        };
        consecutive_errors = 0;
        if length == 0 {
            if moving && next.is_none() { thread::sleep(MOVING_PAUSE); }
            continue;
        }
        let report = &buffer[..length];
        report_count += 1;
        if let (BASE_PRODUCT_ID, [0x01, 0x2B, ..], Some(sender)) = (product_id, report, bridge) { let _ = send_bridge_message(sender, &BridgeMessage::BaseReport); }

        if let Some(writer) = capture.as_mut() {
            let written = writeln!(writer, "{}\t{length}\t{}", timestamp_ms().unwrap_or_default(), hex(report))
                .and_then(|()| writer.flush());
            if let Err(error) = written {
                log_line(log, mode, &format!("[CAPTURE-ERROR] {}: {error}", device.label));
                capture = None;
            }
        }
        if is_dial || is_keys {
            let tag = if is_dial { "DIAL-RAW" } else { "BUTTONS-RAW" };
            log_line(log, mode, &format!("[{tag}] report={report_count} length={length} hex={}", hex(report)));
        }

        match core.ingest_report(&device.identity, report) {
            Ok(events) => for event in events {
                if let (ControlId::Fader(fader), EventKind::FaderValueChanged { value, .. }) = (&event.control, &event.kind) { sent.fader_moved(*fader, *value); }
                log_line(log, mode, &format!("[EVENT] {} PID={product_id:04X} => {event:?}", device.label));
                if let Some(sender) = bridge {
                    if let Err(error) = send_bridge_message(sender, &BridgeMessage::Event(event_to_payload(event, seat))) {
                        log_line(log, mode, &format!("[BRIDGE-WRITE-ERROR] {error}"));
                    }
                }
            },
            Err(error) => log_line(log, mode, &format!("[DECODE-ERROR] {} PID={product_id:04X}: {error} | report={report:02X?}", device.label)),
        }
    }

    note(context, &format!("[WORKER-STOP] {} PID={product_id:04X} generation={generation} reports={report_count} worked for {} s; {}", device.label, started.elapsed().as_secs(), pictures.summary(Instant::now())));
}

struct HidWorker {
    label: &'static str,
    stop: Arc<AtomicBool>,
    thread: thread::JoinHandle<()>,
    context: WorkerContext,
}

impl Worker for HidWorker {
    fn request_stop(&self) { self.stop.store(true, Ordering::Relaxed); }
    fn is_finished(&self) -> bool { self.thread.is_finished() }
    fn join(self: Box<Self>) {
        if self.thread.join().is_err() {
            note(&self.context, &format!("[WORKER-PANIC] {} reader terminated unexpectedly.", self.label));
        }
    }
}

struct HidBackend {
    api: HidApi,
    units: Units,
    context: WorkerContext,
}

/// Which modules are connected and where.
#[derive(Default)]
struct Units {
    seats: Seats,
    /// By HID path.
    present: HashMap<String, PresentUnit>,
    /// The base that each module has stood on lately. A module may come back before its base.
    homes: HashMap<String, String>,
}

struct PresentUnit { key: String, product_id: u16, place: UsbPlace }

impl Units {
    fn update(&mut self, found: &[FoundDevice], place_of: impl Fn(&FoundDevice) -> UsbPlace) {
        self.present.retain(|path, _| found.iter().any(|device| device.path == *path));
        for device in found {
            if self.present.contains_key(&device.path) { continue; }
            let place = place_of(device);
            let identity = place.serial.clone().unwrap_or_else(|| if place.ports.is_empty() { device.path.clone() } else { format!("{}{:?}", place.controller, place.ports) });
            let mut key = key_of(device.product_id, &identity);
            // Two modules with the same serial number would otherwise be one.
            if self.present.values().any(|other| other.key == key) { key = key_of(device.product_id, &device.path); }
            self.present.insert(device.path.clone(), PresentUnit { key, product_id: device.product_id, place });
        }
        for (product_id, ..) in KNOWN_PRODUCTS {
            let mut present: Vec<&PresentUnit> = self.present.values().filter(|unit| unit.product_id == *product_id).collect();
            present.sort_by(|a, b| (&a.place.controller, &a.place.ports, &a.key).cmp(&(&b.place.controller, &b.place.ports, &b.key)));
            self.seats.seat(*product_id, &present.iter().map(|unit| unit.key.clone()).collect::<Vec<_>>());
        }
        let homes: Vec<_> = self.present.values().filter_map(|unit| Some((unit.key.clone(), self.base_of(unit)?.0.key.clone()))).collect();
        self.homes.extend(homes);
    }

    fn seat_of(&self, path: &str) -> Option<u8> { let unit = self.present.get(path)?; self.seats.of(unit.product_id, &unit.key) }

    /// The base under a module, with the ports that lead to its first hub.
    fn base_of(&self, unit: &PresentUnit) -> Option<(&PresentUnit, &[u8])> {
        self.present.values().filter(|base| base.product_id == BASE_PRODUCT_ID && base.place.controller == unit.place.controller)
            .filter_map(|base| Some((base, base_ports(&base.place.ports)?)))
            .filter(|(_, ports)| unit.place.ports.starts_with(ports))
            .max_by_key(|(_, ports)| ports.len())
    }
}

impl Backend for HidBackend {
    fn scan(&mut self) -> Result<Vec<FoundDevice>, String> {
        // Only Windows is asked. hidapi would open every module and read its names each second, also in the middle of a picture.
        let found: Vec<_> = hid_devices(VENDOR_ID)?.into_iter()
            .filter(|(_, product_id)| label_for(*product_id).is_some())
            .map(|(path, product_id)| FoundDevice { path, product_id })
            .collect();
        let context = &self.context;
        self.units.update(&found, |device| {
            let place = usb_place(&device.path);
            let text = place.as_ref().map(|place| format!("{} {:?} serial={}", place.controller, place.ports, place.serial.is_some()));
            log_line(&context.log, context.mode, &format!("[USB-PORTS] PID={:04X} {text:?}", device.product_id));
            place.unwrap_or_default()
        });
        Ok(found)
    }

    fn start(&mut self, device: &FoundDevice, generation: u64, hotplugged: bool) -> Result<Box<dyn Worker>, String> {
        let context = self.context.clone();
        let (_, label) = label_for(device.product_id).ok_or("Nieobsługiwane urządzenie")?;
        let seat = self.units.seat_of(&device.path).ok_or("Podłączono zbyt wiele modułów tego rodzaju")?;
        let path = CString::new(device.path.as_str()).map_err(|error| error.to_string())?;
        let handle = self.api.open_path(&path).map_err(|error| {
            note(&context, &format!("[OPEN-ERROR] {label} PID={:04X}: {error}", device.product_id));
            format!("Nie można otworzyć HID: {error}")
        })?;
        log_line(&context.log, context.mode, &format!("[OPEN] {label} PID={:04X} hotplugged={hotplugged} | {}", device.product_id, device.path));
        let open = OpenDevice {
            identity: DeviceIdentity { vendor_id: VENDOR_ID, product_id: device.product_id, path: device.path.clone() },
            seat,
            label,
            handle,
        };
        let stop = Arc::new(AtomicBool::new(false));
        let (worker_stop, worker_context) = (Arc::clone(&stop), context.clone());
        let thread = thread::Builder::new()
            .name(format!("hid-{label}-{seat}"))
            .spawn(move || run_device_worker(open, generation, hotplugged, &worker_stop, &worker_context))
            .map_err(|error| format!("Nie można uruchomić odczytu: {error}"))?;
        Ok(Box::new(HidWorker { label, stop, thread, context }))
    }
}

fn device_statuses(supervisor: &Supervisor, units: &Units) -> Vec<DeviceStatus> {
    let mut statuses = Vec::new();
    for &(product_id, id, label) in KNOWN_PRODUCTS {
        let keys = units.seats.keys(product_id);
        for seat in 0..keys.len().max(1) {
            let found = keys.get(seat).and_then(|key| units.present.iter().find(|(_, unit)| unit.key == *key));
            let module = supervisor.status(found.map(|(path, _)| path.as_str()));
            let place = found.and_then(|(_, unit)| placement(DeviceKind::from_vid_pid(VENDOR_ID, product_id), units.base_of(unit)?.1, &unit.place.ports))
                .map(|place| ModulePlace { column: place.column, row: place.row, width: place.width, height: place.height, turn: place.turn });
            statuses.push(DeviceStatus {
                id: device_name(id, seat as u8), label: if seat == 0 { label.into() } else { format!("{label} {}", seat + 1) }, product_id: Some(product_id),
                connected: module.connected, supported: true, state: module.state, detail: module.detail,
                unit: keys.get(seat).cloned(), hub: keys.get(seat).and_then(|key| units.homes.get(key).cloned()), place: place.filter(|_| module.connected),
            });
        }
    }
    statuses
}

/// Keeps readers matched to the connected modules until `stop` is set.
fn supervise(
    stop: &AtomicBool,
    mode: LogMode,
    log: Arc<Mutex<()>>,
    bridge: Option<Arc<Mutex<BufWriter<io::Stdout>>>>,
    outputs: Arc<Outputs>,
) -> Result<(), Box<dyn std::error::Error>> {
    let (updates, incoming) = mpsc::channel();
    let context = WorkerContext { log: Arc::clone(&log), mode, bridge: bridge.clone(), updates, outputs };
    let notes = context.clone();
    let mut backend = HidBackend { api: HidApi::new()?, units: Units::default(), context };
    let mut supervisor = Supervisor::default();
    let mut published: Vec<DeviceStatus> = Vec::new();
    let mut last_scan_error: Option<String> = None;
    let mut next_scan = Instant::now();

    while !stop.load(Ordering::Relaxed) {
        for update in incoming.try_iter() { supervisor.apply_update(update); }
        let now = Instant::now();
        supervisor.reap(now);
        if now >= next_scan {
            let scan_error = supervisor.scan(&mut backend, now).err();
            if let Some(error) = scan_error.as_ref().filter(|_| scan_error != last_scan_error) {
                note(&notes, &format!("[SCAN-ERROR] {error}"));
            }
            last_scan_error = scan_error;
            next_scan = Instant::now() + SCAN_INTERVAL;
        }

        let statuses = device_statuses(&supervisor, &backend.units);
        if statuses != published {
            for status in statuses.iter().filter(|status| status.supported && !published.contains(status)) {
                note(&notes, &format!("[STATUS] {} connected={} state={:?} | {}", status.label, status.connected, status.state, status.detail));
            }
            if let Some(sender) = bridge.as_ref() {
                let message = if published.is_empty() { BridgeMessage::Ready(statuses.clone()) } else { BridgeMessage::Status(statuses.clone()) };
                if let Err(error) = send_bridge_message(sender, &message) {
                    log_line(&log, mode, &format!("[BRIDGE-WRITE-ERROR] {error}"));
                    break;
                }
            }
            published = statuses;
        }
        thread::sleep(SUPERVISOR_TICK);
    }

    supervisor.stop_all();
    Ok(())
}

fn run_jsonl_bridge() -> Result<(), Box<dyn std::error::Error>> {
    let output = Arc::new(Mutex::new(BufWriter::new(io::stdout())));
    let log = Arc::new(Mutex::new(()));
    log_line(&log, LogMode::JsonlBridge, &format!("[HID-BRIDGE] hardware-transport-windows {} starting.", env!("CARGO_PKG_VERSION")));

    let stop = Arc::new(AtomicBool::new(false));
    let stdin_stop = Arc::clone(&stop);
    let outputs = Arc::new(Outputs::default());
    let (stdin_outputs, stdin_log) = (Arc::clone(&outputs), Arc::clone(&log));
    // Not joined: it may be blocked on stdin and ends with the process.
    thread::spawn(move || {
        for line in io::stdin().lock().lines() {
            let Ok(text) = line else { break };
            let text = text.trim();
            if text.eq_ignore_ascii_case("STOP") { break; }
            if let Err(error) = stdin_outputs.accept(text) {
                log_line(&stdin_log, LogMode::JsonlBridge, &format!("[HOST-COMMAND-ERROR] {error}"));
            }
        }
        // STOP, a read error, or stdin closed because the app has exited.
        stdin_stop.store(true, Ordering::Relaxed);
    });

    supervise(&stop, LogMode::JsonlBridge, Arc::clone(&log), Some(Arc::clone(&output)), outputs)?;
    log_line(&log, LogMode::JsonlBridge, "[HID-BRIDGE-STOP] Transport stopped.");
    let _ = send_bridge_message(&output, &BridgeMessage::Stopped);
    Ok(())
}

fn run_console() -> Result<(), Box<dyn std::error::Error>> {
    println!("MasterHUB X Hardware Transport for Windows {}", env!("CARGO_PKG_VERSION"));
    println!("Mode: HID INPUT + software-mode initialization (Feature reports only) for IPS Dial and 15 IPS Buttons.");
    println!("Modules can be plugged and unplugged while this runs. Press Ctrl+C to stop.\n");

    let stop = Arc::new(AtomicBool::new(false));
    let stop_handler = Arc::clone(&stop);
    ctrlc::set_handler(move || stop_handler.store(true, Ordering::Relaxed))?;
    supervise(&stop, LogMode::Console, Arc::new(Mutex::new(())), None, Arc::default())?;
    println!("\nStopped.");
    Ok(())
}

fn main() {
    let bridge_mode = std::env::args().skip(1).any(|argument| argument == JSONL_BRIDGE_ARGUMENT);
    let result = if bridge_mode { run_jsonl_bridge() } else { run_console() };
    if let Err(error) = result {
        if bridge_mode {
            eprintln!("[HID-BRIDGE-FATAL] {error}");
            process::exit(1);
        }
        eprintln!("Fatal error: {error}");
        process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_recent_pictures_are_counted() {
        let (mut pictures, start) = (RecentPictures::default(), Instant::now());
        assert_eq!(pictures.summary(start), "pictures in the last 10 s: 0, last picture: none yet");
        for second in 0..30 { pictures.add(start + Duration::from_secs(second)); }
        assert_eq!(pictures.summary(start + Duration::from_millis(29_250)), "pictures in the last 10 s: 10, last picture: 250 ms ago");
    }

    use std::cell::{Cell, RefCell};
    use std::collections::HashSet;
    use std::rc::Rc;

    /// The UI finds a module by its id, so a second entry would look like a disconnected module.
    #[test]
    fn every_module_is_reported_once() {
        let ids: Vec<_> = device_statuses(&Supervisor::default(), &Units::default()).into_iter().map(|status| status.id).collect();
        assert_eq!(ids, ["base", "keys", "faders", "knobs", "dial", "roller"]);
    }

    /// Two bases on the same port numbers of two controllers, with two modules of keys on the first one.
    #[test]
    fn every_module_belongs_to_its_own_base() {
        let device = |path: &str, product_id| FoundDevice { path: path.into(), product_id };
        let found = [device("a/base", BASE_PRODUCT_ID), device("b/base", BASE_PRODUCT_ID), device("a/keys/2", KEYS_PRODUCT_ID), device("a/keys/1", KEYS_PRODUCT_ID), device("b/keys/1", KEYS_PRODUCT_ID), device("b/dial", DIAL_PRODUCT_ID)];
        let place = |device: &FoundDevice| UsbPlace {
            controller: device.path[..1].into(), serial: Some(device.path.clone()),
            ports: [&[8, 1][..], match &device.path[2..] { "base" => &[1, 4, 4], "keys/1" => &[2, 2], "keys/2" => &[1, 3, 2], _ => &[1, 1, 1] }].concat(),
        };
        let mut units = Units::default();
        units.update(&found, place);
        let read = |units: &Units| device_statuses(&Supervisor::default(), units);
        let key = |path: &str, product_id| Some(key_of(product_id, path));
        let hub_of = |id: &str, units: &Units| { let all = read(units); all.iter().find(|status| status.id == id).unwrap().hub.clone() };
        let (a, b) = (key("a/base", BASE_PRODUCT_ID), key("b/base", BASE_PRODUCT_ID));
        assert_eq!(read(&units).iter().map(|status| status.id.as_str()).collect::<Vec<_>>(), ["base", "base.2", "keys", "keys.2", "keys.3", "faders", "knobs", "dial", "roller"]);
        assert_eq!(["base", "base.2", "keys", "keys.2", "keys.3", "dial", "faders"].map(|id| hub_of(id, &units)), [a.clone(), b.clone(), a.clone(), a.clone(), b.clone(), b.clone(), None]);
        // The numbers and the bases stay when the first keys and the second base are away for a moment.
        let left: Vec<_> = found.iter().filter(|device| !["a/keys/2", "b/base"].contains(&device.path.as_str())).cloned().collect();
        let before: Vec<_> = read(&units).into_iter().map(|status| (status.id, status.unit, status.hub)).collect();
        units.update(&left, place);
        assert_eq!(read(&units).into_iter().map(|status| (status.id, status.unit, status.hub)).collect::<Vec<_>>(), before);
    }

    #[test]
    fn the_second_module_goes_on_with_the_numbers() {
        let number = |device, control, seat| event_to_payload(HardwareEvent { device, control, kind: EventKind::ButtonPressed }, seat).control_index;
        assert_eq!([number(DeviceKind::Keys15Ips, ControlId::Button(1), 1), number(DeviceKind::Faders5, ControlId::Fader(5), 1), number(DeviceKind::Knobs3, ControlId::Knob(1), 2), number(DeviceKind::Roller2, ControlId::Roller(2), 1)], [Some(16), Some(10), Some(8), Some(4)]);
        assert_eq!([0, 1, 2].map(|seat| number(DeviceKind::DialIps, ControlId::DialButton, seat)), [None, Some(2), Some(3)]);
    }

    #[derive(Clone, Default)]
    struct FakeReader { path: String, generation: u64, stop: Rc<Cell<bool>>, finished: Rc<Cell<bool>> }

    impl Worker for FakeReader {
        fn request_stop(&self) { self.stop.set(true); }
        fn is_finished(&self) -> bool { self.finished.get() }
        fn join(self: Box<Self>) { assert!(self.finished.get(), "joining a reader that still works would stop every module"); }
    }

    /// Three bases with two keys, two dials and one of each other module, all with the numbering of the real transport.
    #[derive(Default)]
    struct Desk { all: Vec<FoundDevice>, away: HashSet<String>, units: Units, readers: Vec<FakeReader>, starts: HashMap<String, usize>, scan_fails: bool, stuck: HashSet<String> }

    impl Desk {
        fn place(device: &FoundDevice) -> UsbPlace {
            let ports: &[u8] = if device.product_id == BASE_PRODUCT_ID { &[1, 4, 4] } else { &[2, 2] };
            UsbPlace { controller: device.path[..1].into(), serial: Some(device.path.clone()), ports: [&[8, 1][..], ports].concat() }
        }
        fn unplug(&mut self, path: &str) { self.away.insert(path.into()); }
    }

    impl Backend for Desk {
        fn scan(&mut self) -> Result<Vec<FoundDevice>, String> {
            if self.scan_fails { return Err("scan".into()); }
            let found: Vec<_> = self.all.iter().filter(|device| !self.away.contains(&device.path)).cloned().collect();
            self.units.update(&found, Self::place);
            Ok(found)
        }
        fn start(&mut self, device: &FoundDevice, generation: u64, _: bool) -> Result<Box<dyn Worker>, String> {
            assert!(self.units.seat_of(&device.path).is_some());
            assert!(!self.readers.iter().any(|reader| reader.path == device.path && !reader.finished.get()), "two readers of {}", device.path);
            if self.stuck.contains(&device.path) { return Err("open".into()); }
            let reader = FakeReader { path: device.path.clone(), generation, ..FakeReader::default() };
            self.readers.push(reader.clone());
            *self.starts.entry(device.path.clone()).or_default() += 1;
            Ok(Box::new(reader))
        }
    }

    /// Days of a desk with three bases, one second in every turn: modules come and go, whole bases are unplugged, the computer sleeps,
    /// readers break, and Windows refuses to list or to open. Afterwards everything has to work again, with the same numbers.
    #[test]
    fn three_bases_survive_days_of_trouble() {
        let mut random = 0x9E37_79B9_u32;
        let mut dice = move |sides: usize| { random ^= random << 13; random ^= random >> 17; random ^= random << 5; random as usize % sides };
        let kinds = [BASE_PRODUCT_ID, KEYS_PRODUCT_ID, KEYS_PRODUCT_ID, DIAL_PRODUCT_ID, DIAL_PRODUCT_ID, 0x0200, 0x0202, 0x0204];
        let all: Vec<_> = ["a", "b", "c"].iter().flat_map(|base| kinds.iter().enumerate().map(move |(index, product_id)| FoundDevice { path: format!("{base}/{index}"), product_id: *product_id })).collect();
        let (mut desk, mut supervisor, mut now) = (Desk { all: all.clone(), ..Desk::default() }, Supervisor::default(), Instant::now());
        let mut numbers: Option<Vec<_>> = None;
        for round in 0..2000 {
            let before = desk.starts.clone();
            let mut touched = HashSet::new();
            for second in 0..240 {
                now += Duration::from_secs(1);
                // The last minutes of a round are quiet.
                if second < 180 && dice(6) == 0 {
                    let one = all[dice(all.len())].path.clone();
                    let mut touch = |paths: Vec<String>| { touched.extend(paths.iter().cloned()); paths };
                    match dice(8) {
                        0 | 1 => for path in touch(vec![one]) { desk.unplug(&path); },
                        2 => for path in touch(all.iter().filter(|device| device.path[..1] == one[..1]).map(|device| device.path.clone()).collect()) { desk.unplug(&path); },
                        3 if dice(10) == 0 => for path in touch(all.iter().map(|device| device.path.clone()).collect()) { desk.unplug(&path); },
                        4 => desk.scan_fails = !desk.scan_fails,
                        5 => { for path in touch(vec![one]) { for reader in desk.readers.iter().filter(|reader| reader.path == path) { reader.finished.set(true); } } }
                        6 => { touch(vec![one.clone()]); if !desk.stuck.remove(&one) { desk.stuck.insert(one); } }
                        _ => { desk.away.remove(&one); }
                    }
                }
                if second == 180 { desk.away.clear(); desk.stuck.clear(); desk.scan_fails = false; }
                for reader in &desk.readers {
                    // An unplugged module usually ends its reader, and sometimes only when it is asked to.
                    if (reader.stop.get() || desk.away.contains(&reader.path)) && dice(3) == 0 { reader.finished.set(true); }
                    let state = if dice(2) == 0 { DeviceState::Ready } else { continue };
                    supervisor.apply_update(WorkerUpdate { path: reader.path.clone(), generation: reader.generation, state, detail: String::new() });
                }
                supervisor.reap(now);
                desk.readers.retain(|reader| !reader.finished.get());
                let _ = supervisor.scan(&mut desk, now);
            }
            let statuses = device_statuses(&supervisor, &desk.units);
            for status in &statuses { assert!(status.connected && status.state == DeviceState::Ready, "round {round}: {} {:?}", status.id, status.state); }
            let current: Vec<_> = statuses.into_iter().map(|status| (status.id, status.unit, status.hub)).collect();
            assert_eq!(current.len(), all.len());
            assert_eq!(numbers.get_or_insert_with(|| current.clone()), &current, "round {round}");
            for device in all.iter().filter(|device| round > 0 && !touched.contains(&device.path)) { assert_eq!(before[&device.path], desk.starts[&device.path], "round {round}: {} was left alone", device.path); }
            assert_eq!((desk.readers.len(), desk.units.present.len(), desk.units.homes.len()), (all.len(), all.len(), all.len()), "nothing piles up");
        }
    }

    /// Records the order of Feature operations. Like the real firmware, it stays
    /// in hardware mode if 0x48 is queried before software mode is requested.
    #[derive(Default)]
    struct FakeDial {
        operations: RefCell<Vec<String>>,
        software_mode: Cell<bool>,
        locked: Cell<bool>,
    }

    impl DialFeaturePort for FakeDial {
        fn set_feature(&self, report: &[u8]) -> Result<(), HidError> {
            self.operations.borrow_mut().push(format!("SET {:02X?}", &report[..3]));
            if !self.locked.get() && report[..3] == [0x03, 0x49, 0x01] {
                self.software_mode.set(true);
            }
            Ok(())
        }

        fn get_feature(&self, buffer: &mut [u8]) -> Result<usize, HidError> {
            self.operations.borrow_mut().push(format!("GET {:02X}", buffer[0]));
            if self.software_mode.get() {
                Ok(buffer.len())
            } else {
                self.locked.set(true);
                Ok(0)
            }
        }
    }

    #[test]
    fn dial_software_mode_is_requested_before_any_feature_read() {
        let dial = FakeDial::default();
        let result = initialize_dial_device(&dial, &Mutex::new(()), LogMode::JsonlBridge);
        assert!(result.is_ok());
        assert_eq!(*dial.operations.borrow(), ["SET [03, 49, 01]", "GET 48"]);
    }

    #[test]
    fn dial_that_stays_in_hardware_mode_is_reported() {
        let dial = FakeDial::default();
        dial.locked.set(true);
        let result = initialize_dial_device(&dial, &Mutex::new(()), LogMode::JsonlBridge);
        assert_eq!(result.unwrap_err(), DialInitError::NotConfirmed);
    }

    #[test]
    fn dial_init_report_is_the_bare_software_mode_command() {
        assert_eq!(DIAL_SOFTWARE_MODE_REPORT[..3], [0x03, 0x49, 0x01]);
        assert!(DIAL_SOFTWARE_MODE_REPORT[3..].iter().all(|byte| *byte == 0));
    }

    #[test]
    fn dial_rotation_maps_to_frontend_event() {
        let payload = event_to_payload(HardwareEvent {
            device: DeviceKind::DialIps,
            control: ControlId::DialRotation,
            kind: EventKind::DialRotated { raw_direction: 0 },
        }, 0);
        assert_eq!(payload.device_id, "dial");
        assert_eq!(payload.event_type, "dialRotated");
        assert_eq!(payload.direction.as_deref(), Some("clockwise"));
    }

    #[test]
    fn dial_push_maps_to_frontend_events() {
        let pressed = event_to_payload(HardwareEvent {
            device: DeviceKind::DialIps,
            control: ControlId::DialButton,
            kind: EventKind::DialButtonPressed,
        }, 0);
        let released = event_to_payload(HardwareEvent {
            device: DeviceKind::DialIps,
            control: ControlId::DialButton,
            kind: EventKind::DialButtonReleased,
        }, 0);
        assert_eq!(pressed.event_type, "dialButtonPressed");
        assert_eq!(released.event_type, "dialButtonReleased");
    }

    #[test]
    fn knob_physical_mapping_is_preserved() {
        for (wire, expected) in [(1, 2), (0, 1), (2, 3)] {
            let payload = event_to_payload(HardwareEvent {
                device: DeviceKind::Knobs3,
                control: ControlId::Knob(wire),
                kind: EventKind::KnobRotated { direction: RotationDirection::Clockwise, raw_direction: 1 },
            }, 0);
            assert_eq!(payload.control_index, Some(expected));
        }
    }
}
