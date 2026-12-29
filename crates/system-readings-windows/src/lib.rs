#![cfg(windows)]
//! Reads what Windows knows about the computer without administrator rights and without a driver.

mod counters;
mod fonts;
mod gpu;
mod monitor;
mod network;
mod system;

pub use fonts::fonts;
pub use system::{local_clock, local_stamp, local_time};

use counters::Counters;
use gpu::Gpu;
use monitor::Monitor;
use network::Network;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::time::Instant;

/// Names are shared with `METRICS` in src/widgets.ts.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Metric {
    Cpu, CpuClock, CpuTemp,
    /// The graphics card with the most memory.
    Gpu, GpuTemp, GpuMemory,
    Ram,
    /// The busiest disk.
    Disk,
    /// The system disk.
    DiskFree,
    DiskRead, DiskWrite, Download, Upload, Battery, Uptime,
}

/// Percent, °C, GHz, bytes, bytes per second or seconds, depending on the metric.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Reading {
    pub value: f64,
    /// The whole that `value` is a part of, for example the size of the memory.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub of: Option<f64>,
}

impl Reading {
    fn plain(value: f64) -> Self { Self { value, of: None } }
    fn part(value: f64, of: f64) -> Self { Self { value, of: Some(of) } }
}

/// `None` means that this computer does not provide the value, or that it needs a moment more.
pub type Readings = BTreeMap<Metric, Option<Reading>>;

#[derive(Default)]
pub struct Reader {
    wanted: BTreeSet<Metric>,
    counters: Option<Counters>,
    gpu: Option<Gpu>,
    network: Network,
    monitor: Monitor,
}

impl Reader {
    pub fn read(&mut self, wanted: &BTreeSet<Metric>, now: Instant) -> Readings {
        use Metric::*;
        if self.wanted != *wanted {
            self.wanted = wanted.clone();
            let needs_gpu = wanted.iter().any(|metric| matches!(metric, Gpu | GpuTemp | GpuMemory));
            if needs_gpu && self.gpu.is_none() { self.gpu = gpu::Gpu::find(); }
            self.counters = Counters::open(wanted);
        }
        if let Some(counters) = &self.counters { counters.collect(); }
        let network = if wanted.contains(&Download) || wanted.contains(&Upload) { self.network.speed(now) } else { None };
        let counter = |metric| self.counters.as_ref().map(|counters| counters.values(metric)).unwrap_or_default();
        let highest = |metric| counter(metric).into_iter().map(|(_, value)| value).reduce(f64::max);
        let percent = |value: f64| Reading::plain(value.clamp(0.0, 100.0));
        wanted.iter().map(|&metric| (metric, match metric {
            Cpu => highest(Cpu).map(percent),
            CpuClock => highest(CpuClock).zip(self.counters.as_ref().and_then(Counters::base_clock)).map(|(performance, base)| Reading::plain(performance / 100.0 * base / 1000.0)),
            CpuTemp => self.monitor.cpu_temperature(now).map(Reading::plain),
            Gpu => self.gpu.as_ref().and_then(|gpu| gpu.usage(&counter(Gpu))).map(percent),
            GpuMemory => self.gpu.as_ref().and_then(|gpu| gpu.memory(&counter(GpuMemory))),
            GpuTemp => self.gpu.as_ref().and_then(|gpu| gpu.temperature()).map(Reading::plain),
            Ram => system::memory(),
            Disk => counter(Disk).into_iter().map(|(_, idle)| 100.0 - idle).reduce(f64::max).map(percent),
            DiskFree => system::free_disk(),
            DiskRead | DiskWrite => highest(metric).map(Reading::plain),
            Download => network.map(|(down, _)| down),
            Upload => network.map(|(_, up)| up),
            Battery => system::battery(),
            Uptime => Some(system::uptime()),
        })).collect()
    }
}

#[cfg(test)]
mod system_tests {
    use super::*;
    use std::time::Duration;

    #[test]
    #[ignore = "reads this computer"]
    fn reads_this_computer() {
        use Metric::*;
        let all: BTreeSet<_> = [Cpu, CpuClock, CpuTemp, Gpu, GpuTemp, GpuMemory, Ram, Disk, DiskFree, DiskRead, DiskWrite, Download, Upload, Battery, Uptime].into();
        let mut reader = Reader::default();
        reader.read(&all, Instant::now());
        for _ in 0..2 {
            std::thread::sleep(Duration::from_secs(1));
            let start = Instant::now();
            let readings = reader.read(&all, start);
            for (metric, reading) in &readings { println!("{metric:?}: {reading:?}"); }
            println!("took {:?}", start.elapsed());
            for metric in [Cpu, CpuClock, Ram, Disk, DiskFree, Download, Upload, Uptime] { assert!(readings[&metric].is_some(), "{metric:?}"); }
        }
    }
}
