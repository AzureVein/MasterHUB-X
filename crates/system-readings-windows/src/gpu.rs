//! The main graphics card: the one with the most memory of its own.

use crate::Reading;
use std::collections::BTreeMap;
use windows::Wdk::Graphics::Direct3D::{
    D3DKMTCloseAdapter, D3DKMTOpenAdapterFromLuid, D3DKMTQueryAdapterInfo, D3DKMT_ADAPTER_PERFDATA, D3DKMT_CLOSEADAPTER, D3DKMT_OPENADAPTERFROMLUID, D3DKMT_QUERYADAPTERINFO, KMTQAITYPE_ADAPTERPERFDATA,
};
use windows::Win32::Foundation::LUID;
use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE};

pub struct Gpu {
    luid: LUID,
    memory: f64,
}

impl Gpu {
    pub fn find() -> Option<Self> {
        // SAFETY: plain COM calls, the interfaces are released when they go out of scope.
        unsafe {
            let factory: IDXGIFactory1 = CreateDXGIFactory1().ok()?;
            (0..).map_while(|index| factory.EnumAdapters1(index).ok()).filter_map(|adapter| adapter.GetDesc1().ok())
                .filter(|description| description.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 == 0)
                .max_by_key(|description| description.DedicatedVideoMemory)
                .map(|description| Self { luid: description.AdapterLuid, memory: description.DedicatedVideoMemory as f64 })
        }
    }

    fn owns(&self, instance: &str) -> bool { instance.to_lowercase().contains(&luid_name(self.luid)) }

    /// Task Manager also shows the busiest kind of engine.
    pub fn usage(&self, engines: &[(String, f64)]) -> Option<f64> {
        let mut kinds: BTreeMap<&str, f64> = BTreeMap::new();
        for (name, value) in engines.iter().filter(|(name, _)| self.owns(name)) {
            // `pid_4_luid_0x0_0x1_phys_0_eng_0_engtype_3D`: one entry for each program.
            *kinds.entry(name.split_once("phys_").map_or(name.as_str(), |(_, engine)| engine)).or_default() += value;
        }
        kinds.into_values().reduce(f64::max)
    }

    pub fn memory(&self, adapters: &[(String, f64)]) -> Option<Reading> {
        let used = adapters.iter().find(|(name, _)| self.owns(name))?.1;
        (self.memory > 0.0).then(|| Reading::part(used, self.memory))
    }

    pub fn temperature(&self) -> Option<f64> {
        let mut data = D3DKMT_ADAPTER_PERFDATA::default();
        // SAFETY: every structure outlives the calls, the size matches the data and the adapter is closed at the end.
        let read = unsafe {
            let mut adapter = D3DKMT_OPENADAPTERFROMLUID { AdapterLuid: self.luid, ..Default::default() };
            if D3DKMTOpenAdapterFromLuid(&mut adapter).is_err() { return None; }
            let mut query = D3DKMT_QUERYADAPTERINFO {
                hAdapter: adapter.hAdapter, Type: KMTQAITYPE_ADAPTERPERFDATA,
                pPrivateDriverData: (&raw mut data).cast(), PrivateDriverDataSize: size_of::<D3DKMT_ADAPTER_PERFDATA>() as u32,
            };
            let result = D3DKMTQueryAdapterInfo(&mut query);
            let _ = D3DKMTCloseAdapter(&D3DKMT_CLOSEADAPTER { hAdapter: adapter.hAdapter });
            result.is_ok()
        };
        // Tenths of a degree. Zero means that the driver does not report it.
        (read && data.Temperature != 0).then(|| f64::from(data.Temperature) / 10.0)
    }
}

/// As in the names of the performance counters.
fn luid_name(luid: LUID) -> String { format!("luid_0x{:08x}_0x{:08x}", luid.HighPart, luid.LowPart) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn programs_are_added_up_for_each_engine_of_the_right_card() {
        let gpu = Gpu { luid: LUID { LowPart: 0xC1A2, HighPart: 0 }, memory: 8.0 };
        let engine = |pid: u32, luid: &str, engine: &str, value| (format!("pid_{pid}_luid_0x00000000_0x{luid}_phys_0_eng_{engine}"), value);
        let engines = [engine(4, "0000C1A2", "0_engtype_3D", 20.0), engine(8, "0000C1A2", "0_engtype_3D", 15.0), engine(8, "0000C1A2", "1_engtype_Copy", 30.0), engine(4, "0000FFFF", "0_engtype_3D", 90.0)];
        assert_eq!(gpu.usage(&engines), Some(35.0));
        assert_eq!(gpu.usage(&engines[3..]), None);
        assert_eq!(gpu.memory(&[("luid_0x00000000_0x0000C1A2_phys_0".into(), 2.0)]), Some(Reading::part(2.0, 8.0)));
    }
}
