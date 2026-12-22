//! Windows performance counters. English names work in every language of Windows.

use crate::Metric;
use std::collections::{BTreeMap, BTreeSet};
use windows::core::{HSTRING, PCWSTR};
use windows::Win32::System::Performance::{
    PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhOpenQueryW, PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_FMT, PDH_HCOUNTER, PDH_HQUERY,
};

/// Both are successful results of a single instance.
const VALID_DATA: u32 = 0;
const NEW_DATA: u32 = 1;
/// Not in the `windows` crate. Without it a busy processor or disk would be cut to 100 before the correction.
const PDH_FMT_NOCAP100: u32 = 0x8000;

const BASE_CLOCK: &str = r"\Processor Information(_Total)\Processor Frequency";

fn path(metric: Metric) -> Option<&'static str> {
    Some(match metric {
        // The same counter as in Task Manager.
        Metric::Cpu => r"\Processor Information(_Total)\% Processor Utility",
        Metric::CpuClock => r"\Processor Information(_Total)\% Processor Performance",
        Metric::Gpu => r"\GPU Engine(*)\Utilization Percentage",
        Metric::GpuMemory => r"\GPU Adapter Memory(*)\Dedicated Usage",
        Metric::Disk => r"\PhysicalDisk(*)\% Idle Time",
        Metric::DiskRead => r"\PhysicalDisk(_Total)\Disk Read Bytes/sec",
        Metric::DiskWrite => r"\PhysicalDisk(_Total)\Disk Write Bytes/sec",
        _ => return None,
    })
}

pub struct Counters {
    query: PDH_HQUERY,
    counters: BTreeMap<Metric, PDH_HCOUNTER>,
    base_clock: Option<PDH_HCOUNTER>,
}

impl Counters {
    /// `None` when no wanted metric needs a counter.
    pub fn open(wanted: &BTreeSet<Metric>) -> Option<Self> {
        if !wanted.iter().any(|metric| path(*metric).is_some()) { return None; }
        let mut query = PDH_HQUERY::default();
        // SAFETY: `query` outlives the call.
        if unsafe { PdhOpenQueryW(PCWSTR::null(), 0, &mut query) } != 0 { return None; }
        let mut opened = Self { query, counters: BTreeMap::new(), base_clock: None };
        for &metric in wanted {
            if let Some(counter) = path(metric).and_then(|path| opened.add(path)) { opened.counters.insert(metric, counter); }
        }
        if wanted.contains(&Metric::CpuClock) { opened.base_clock = opened.add(BASE_CLOCK); }
        opened.collect();
        Some(opened)
    }

    fn add(&self, path: &str) -> Option<PDH_HCOUNTER> {
        let mut counter = PDH_HCOUNTER::default();
        // SAFETY: the query is open and `counter` outlives the call.
        (unsafe { PdhAddEnglishCounterW(self.query, &HSTRING::from(path), 0, &mut counter) } == 0).then_some(counter)
    }

    pub fn collect(&self) {
        // SAFETY: the query is open. A failure leaves the counters without data, which `values` handles.
        unsafe { PdhCollectQueryData(self.query); }
    }

    pub fn base_clock(&self) -> Option<f64> { read(self.base_clock?).first().map(|(_, value)| *value) }

    /// Every instance with its name.
    pub fn values(&self, metric: Metric) -> Vec<(String, f64)> {
        let mut values = self.counters.get(&metric).map(|counter| read(*counter)).unwrap_or_default();
        // An average of all disks would hide a busy one.
        if metric == Metric::Disk { values.retain(|(name, _)| name != "_Total"); }
        values
    }
}

impl Drop for Counters {
    fn drop(&mut self) {
        // SAFETY: the query was opened in `open` and is closed only here.
        unsafe { PdhCloseQuery(self.query); }
    }
}

fn read(counter: PDH_HCOUNTER) -> Vec<(String, f64)> {
    let format = PDH_FMT(PDH_FMT_DOUBLE.0 | PDH_FMT_NOCAP100);
    let (mut bytes, mut count) = (0, 0);
    // SAFETY: without a buffer the call only reports the needed size.
    unsafe { PdhGetFormattedCounterArrayW(counter, format, &mut bytes, &mut count, None) };
    if bytes == 0 { return Vec::new(); }
    // The names follow the items in the same buffer, so it is allocated as whole items to keep the alignment.
    let mut buffer = vec![PDH_FMT_COUNTERVALUE_ITEM_W::default(); (bytes as usize).div_ceil(size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>())];
    // SAFETY: the buffer has at least `bytes` bytes.
    if unsafe { PdhGetFormattedCounterArrayW(counter, format, &mut bytes, &mut count, Some(buffer.as_mut_ptr())) } != 0 { return Vec::new(); }
    buffer.iter().take(count as usize).filter(|item| matches!(item.FmtValue.CStatus, VALID_DATA | NEW_DATA)).filter_map(|item| {
        // SAFETY: the names point into `buffer`, and the double is valid because of the requested format.
        unsafe { Some((item.szName.to_string().ok()?, item.FmtValue.Anonymous.doubleValue)) }
    }).collect()
}
