//! Decides which HID modules need a reader, independent of real hardware.
//!
//! One slot exists per HID path and holds at most one worker. A path is never
//! reopened before its previous worker has finished, so a module cannot end up
//! with two readers. A failure in one slot does not touch the others.

use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    time::{Duration, Instant},
};

const FIRST_RETRY_DELAY: Duration = Duration::from_millis(500);
const MAX_RETRY_DELAY: Duration = Duration::from_secs(10);
/// A removed device normally ends its worker through a read error. Missing two
/// scans in a row is the fallback, so one incomplete scan does not drop a module.
const MISSED_SCANS_BEFORE_STOP: u8 = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DeviceState {
    Offline,
    Initializing,
    Ready,
    Error,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FoundDevice {
    pub path: String,
    pub product_id: u16,
}

/// Sent by a worker. `generation` rejects late messages from a previous worker.
#[derive(Clone, Debug)]
pub struct WorkerUpdate {
    pub path: String,
    pub generation: u64,
    pub state: DeviceState,
    pub detail: String,
}

pub struct ModuleStatus {
    /// Only of a connected module.
    pub path: Option<String>,
    pub connected: bool,
    pub state: DeviceState,
    pub detail: String,
}

pub trait Worker {
    fn request_stop(&self);
    fn is_finished(&self) -> bool;
    fn join(self: Box<Self>);
}

pub trait Backend {
    fn scan(&mut self) -> Result<Vec<FoundDevice>, String>;
    /// Opens the device and starts its reader. `hotplugged` is false only for
    /// devices already present in the first scan.
    fn start(
        &mut self,
        device: &FoundDevice,
        generation: u64,
        hotplugged: bool,
    ) -> Result<Box<dyn Worker>, String>;
}

struct Slot {
    product_id: u16,
    worker: Option<Box<dyn Worker>>,
    generation: u64,
    stopping: bool,
    state: DeviceState,
    detail: String,
    missed_scans: u8,
    retry_at: Instant,
    retry_delay: Duration,
}

impl Slot {
    fn schedule_retry(&mut self, now: Instant) {
        self.retry_at = now + self.retry_delay;
        self.retry_delay = (self.retry_delay * 2).min(MAX_RETRY_DELAY);
    }
}

#[derive(Default)]
pub struct Supervisor {
    slots: HashMap<String, Slot>,
    next_generation: u64,
    scanned_once: bool,
}

impl Supervisor {
    pub fn apply_update(&mut self, update: WorkerUpdate) {
        let Some(slot) = self.slots.get_mut(&update.path) else { return };
        if slot.worker.is_none() || slot.stopping || slot.generation != update.generation {
            return;
        }
        if update.state == DeviceState::Ready {
            slot.retry_delay = FIRST_RETRY_DELAY;
        }
        slot.state = update.state;
        slot.detail = update.detail;
    }

    /// Joins workers that ended on their own, for example after a USB removal.
    pub fn reap(&mut self, now: Instant) {
        for slot in self.slots.values_mut() {
            if !slot.worker.as_ref().is_some_and(|worker| worker.is_finished()) {
                continue;
            }
            if let Some(worker) = slot.worker.take() {
                worker.join();
            }
            slot.stopping = false;
            // Keep an error the worker reported before it gave up.
            if slot.state != DeviceState::Error {
                slot.state = DeviceState::Offline;
                slot.detail = "Odłączony".into();
            }
            slot.schedule_retry(now);
        }
    }

    /// Compares connected devices with running workers. A failed scan changes
    /// nothing: it is not evidence that devices were removed.
    pub fn scan(&mut self, backend: &mut impl Backend, now: Instant) -> Result<(), String> {
        let found = backend.scan()?;
        let hotplugged = self.scanned_once;
        self.scanned_once = true;

        self.slots.retain(|path, slot| {
            if found.iter().any(|device| &device.path == path) {
                slot.missed_scans = 0;
                return true;
            }
            slot.missed_scans = slot.missed_scans.saturating_add(1);
            let Some(worker) = slot.worker.as_ref() else { return false };
            if slot.missed_scans >= MISSED_SCANS_BEFORE_STOP && !slot.stopping {
                worker.request_stop();
                slot.stopping = true;
                slot.state = DeviceState::Offline;
                slot.detail = "Odłączony".into();
            }
            true
        });

        for device in &found {
            let is_new = !self.slots.contains_key(&device.path);
            let slot = self.slots.entry(device.path.clone()).or_insert_with(|| Slot {
                product_id: device.product_id,
                worker: None,
                generation: 0,
                stopping: false,
                state: DeviceState::Offline,
                detail: String::new(),
                missed_scans: 0,
                retry_at: now,
                retry_delay: FIRST_RETRY_DELAY,
            });
            if slot.worker.is_some() || now < slot.retry_at {
                continue;
            }
            self.next_generation += 1;
            match backend.start(device, self.next_generation, hotplugged || !is_new) {
                Ok(worker) => {
                    slot.worker = Some(worker);
                    slot.generation = self.next_generation;
                    slot.state = DeviceState::Initializing;
                    slot.detail = "Inicjalizacja".into();
                }
                Err(error) => {
                    slot.state = DeviceState::Error;
                    slot.detail = error;
                    slot.schedule_retry(now);
                }
            }
        }
        Ok(())
    }

    /// State of a module type. With several units of one type the best one wins.
    pub fn module(&self, product_id: u16) -> ModuleStatus {
        let rank = |state: DeviceState| match state {
            DeviceState::Offline => 0,
            DeviceState::Error => 1,
            DeviceState::Initializing => 2,
            DeviceState::Ready => 3,
        };
        self.slots
            .iter()
            .filter(|(_, slot)| slot.product_id == product_id)
            .max_by_key(|(_, slot)| rank(slot.state))
            .map_or(
                ModuleStatus { path: None, connected: false, state: DeviceState::Offline, detail: "Odłączony".into() },
                |(path, slot)| ModuleStatus {
                    path: (slot.worker.is_some() && !slot.stopping).then(|| path.clone()),
                    connected: slot.worker.is_some() && !slot.stopping,
                    state: slot.state,
                    detail: slot.detail.clone(),
                },
            )
    }

    pub fn stop_all(&mut self) {
        for slot in self.slots.values() {
            if let Some(worker) = slot.worker.as_ref() {
                worker.request_stop();
            }
        }
        for (_, mut slot) in self.slots.drain() {
            if let Some(worker) = slot.worker.take() {
                worker.join();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{cell::Cell, rc::Rc};

    const KEYS: u16 = 0x01FE;
    const FADERS: u16 = 0x0200;

    #[derive(Clone, Default)]
    struct FakeWorker {
        stop: Rc<Cell<bool>>,
        finished: Rc<Cell<bool>>,
        joined: Rc<Cell<bool>>,
    }

    impl Worker for FakeWorker {
        fn request_stop(&self) { self.stop.set(true); }
        fn is_finished(&self) -> bool { self.finished.get() }
        fn join(self: Box<Self>) { self.joined.set(true); }
    }

    #[derive(Default)]
    struct FakeBackend {
        present: Vec<FoundDevice>,
        scan_fails: bool,
        open_fails: bool,
        started: Vec<(String, u64, bool, FakeWorker)>,
        attempts: usize,
    }

    impl FakeBackend {
        fn plug(&mut self, path: &str, product_id: u16) {
            self.present.push(FoundDevice { path: path.into(), product_id });
        }
        fn unplug(&mut self, path: &str) { self.present.retain(|device| device.path != path); }
        fn starts(&self, path: &str) -> usize { self.started.iter().filter(|entry| entry.0 == path).count() }
        fn last(&self, path: &str) -> &(String, u64, bool, FakeWorker) {
            self.started.iter().rev().find(|entry| entry.0 == path).unwrap()
        }
    }

    impl Backend for FakeBackend {
        fn scan(&mut self) -> Result<Vec<FoundDevice>, String> {
            if self.scan_fails { Err("scan".into()) } else { Ok(self.present.clone()) }
        }
        fn start(&mut self, device: &FoundDevice, generation: u64, hotplugged: bool) -> Result<Box<dyn Worker>, String> {
            self.attempts += 1;
            if self.open_fails { return Err("open".into()); }
            let worker = FakeWorker::default();
            self.started.push((device.path.clone(), generation, hotplugged, worker.clone()));
            Ok(Box::new(worker))
        }
    }

    fn ready(path: &str, generation: u64) -> WorkerUpdate {
        WorkerUpdate { path: path.into(), generation, state: DeviceState::Ready, detail: "ok".into() }
    }

    fn setup() -> (Supervisor, FakeBackend, Instant) {
        let (mut supervisor, mut backend, now) = (Supervisor::default(), FakeBackend::default(), Instant::now());
        backend.plug("keys", KEYS);
        backend.plug("faders", FADERS);
        supervisor.scan(&mut backend, now).unwrap();
        for path in ["keys", "faders"] {
            let generation = backend.last(path).1;
            supervisor.apply_update(ready(path, generation));
        }
        (supervisor, backend, now)
    }

    #[test]
    fn repeated_scans_never_start_a_second_worker() {
        let (mut supervisor, mut backend, now) = setup();
        for second in 1..20 {
            supervisor.scan(&mut backend, now + Duration::from_secs(second)).unwrap();
        }
        assert_eq!(backend.started.len(), 2);
        assert!(!backend.last("keys").2, "present at startup, so not hot-plugged");
    }

    #[test]
    fn unplugging_one_module_leaves_the_other_and_replug_restarts_it() {
        let (mut supervisor, mut backend, now) = setup();
        backend.unplug("keys");
        backend.last("keys").3.finished.set(true);
        supervisor.reap(now);
        assert_eq!(supervisor.module(KEYS).state, DeviceState::Offline);
        assert_eq!(supervisor.module(FADERS).state, DeviceState::Ready);
        assert!(backend.last("keys").3.joined.get());

        supervisor.scan(&mut backend, now + Duration::from_secs(1)).unwrap();
        backend.plug("keys", KEYS);
        supervisor.scan(&mut backend, now + Duration::from_secs(2)).unwrap();
        assert_eq!(backend.starts("keys"), 2);
        assert_eq!(backend.starts("faders"), 1);
        assert!(backend.last("keys").2, "replugged device is hot-plugged");
        assert_eq!(supervisor.module(KEYS).state, DeviceState::Initializing);
    }

    #[test]
    fn replug_between_two_scans_is_handled_on_the_same_path() {
        let (mut supervisor, mut backend, now) = setup();
        backend.last("keys").3.finished.set(true);
        supervisor.reap(now);
        supervisor.scan(&mut backend, now + Duration::from_secs(1)).unwrap();
        assert_eq!(backend.starts("keys"), 2);
        assert!(backend.last("keys").2);
    }

    #[test]
    fn missing_device_is_stopped_after_two_scans_and_not_reopened_while_running() {
        let (mut supervisor, mut backend, now) = setup();
        backend.unplug("keys");
        supervisor.scan(&mut backend, now + Duration::from_secs(1)).unwrap();
        assert!(!backend.last("keys").3.stop.get(), "one missed scan is tolerated");
        supervisor.scan(&mut backend, now + Duration::from_secs(2)).unwrap();
        assert!(backend.last("keys").3.stop.get());

        backend.plug("keys", KEYS);
        supervisor.scan(&mut backend, now + Duration::from_secs(3)).unwrap();
        assert_eq!(backend.starts("keys"), 1, "old worker has not finished yet");
        backend.last("keys").3.finished.set(true);
        supervisor.reap(now + Duration::from_secs(3));
        supervisor.scan(&mut backend, now + Duration::from_secs(4)).unwrap();
        assert_eq!(backend.starts("keys"), 2);
    }

    #[test]
    fn failed_scan_does_not_disconnect_anything() {
        let (mut supervisor, mut backend, now) = setup();
        backend.scan_fails = true;
        for second in 1..5 {
            assert!(supervisor.scan(&mut backend, now + Duration::from_secs(second)).is_err());
        }
        assert_eq!(supervisor.module(KEYS).state, DeviceState::Ready);
        assert!(!backend.last("keys").3.stop.get());
    }

    #[test]
    fn open_failures_back_off_and_recover() {
        let (mut supervisor, mut backend, now) = (Supervisor::default(), FakeBackend::default(), Instant::now());
        backend.plug("keys", KEYS);
        backend.open_fails = true;
        for second in 0..60 {
            supervisor.scan(&mut backend, now + Duration::from_secs(second)).unwrap();
        }
        assert_eq!(supervisor.module(KEYS).state, DeviceState::Error);
        assert_eq!(supervisor.module(KEYS).detail, "open");
        assert!(!supervisor.module(KEYS).connected);
        assert!(backend.attempts < 15, "attempts={}", backend.attempts);
        backend.open_fails = false;
        supervisor.scan(&mut backend, now + Duration::from_secs(80)).unwrap();
        assert_eq!(backend.starts("keys"), 1);
    }

    #[test]
    fn late_update_from_a_previous_worker_is_ignored() {
        let (mut supervisor, mut backend, now) = setup();
        let old_generation = backend.last("keys").1;
        backend.last("keys").3.finished.set(true);
        supervisor.reap(now);
        supervisor.scan(&mut backend, now + Duration::from_secs(1)).unwrap();
        supervisor.apply_update(ready("keys", old_generation));
        assert_eq!(supervisor.module(KEYS).state, DeviceState::Initializing);
    }

    #[test]
    fn stop_all_stops_and_joins_every_worker() {
        let (mut supervisor, backend, _) = setup();
        supervisor.stop_all();
        assert!(backend.started.iter().all(|entry| entry.3.stop.get() && entry.3.joined.get()));
    }
}
