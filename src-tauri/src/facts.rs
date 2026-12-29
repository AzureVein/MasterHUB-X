//! What the scenes show about the computer: how busy it was in the last two minutes, and the time. It is measured only
//! while somebody looks at it.

use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};
use system_readings_windows::{Metric, Reader};

const EVERY: Duration = Duration::from_secs(1);
/// Two minutes, and a little that is already leaving the picture.
const KEPT: usize = 123;
/// Nobody has asked for so long, so the measuring ends.
const FORGOTTEN: Duration = Duration::from_secs(10);

#[derive(Default)]
struct Past { lists: [Vec<f32>; 2], last: Option<Instant>, asked: Option<Instant>, running: bool }

static PAST: Mutex<Past> = Mutex::new(Past { lists: [Vec::new(), Vec::new()], last: None, asked: None, running: false });

fn past() -> MutexGuard<'static, Past> { PAST.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

/// Percent of the processor and of the graphics card for each second, and the part of the second since the newest one.
/// Without readings of the graphics card the second list is the memory in use.
pub fn history() -> ([Vec<f32>; 2], f32) {
    let mut past = past();
    past.asked = Some(Instant::now());
    if !past.running { past.running = true; std::thread::spawn(measure); }
    (past.lists.clone(), past.last.map_or(0.0, |last| (last.elapsed().as_secs_f32() / EVERY.as_secs_f32()).min(1.0)))
}

fn measure() {
    let mut reader = Reader::default();
    let wanted = [Metric::Cpu, Metric::Gpu, Metric::Ram].into();
    loop {
        let begun = Instant::now();
        let readings = reader.read(&wanted, begun);
        let value = |metric| readings.get(&metric).copied().flatten().map(|reading| (reading.of.map_or(reading.value, |whole| reading.value / whole * 100.0)) as f32);
        {
            let mut past = past();
            if past.asked.is_none_or(|asked| asked.elapsed() > FORGOTTEN) { *past = Past::default(); return; }
            // The first look at a counter has nothing to compare with.
            if let Some(cpu) = value(Metric::Cpu) {
                for (list, value) in past.lists.iter_mut().zip([cpu, value(Metric::Gpu).or_else(|| value(Metric::Ram)).unwrap_or(0.0)]) {
                    list.push(value);
                    if list.len() > KEPT { list.remove(0); }
                }
                past.last = Some(Instant::now());
            }
        }
        std::thread::sleep(EVERY.saturating_sub(begun.elapsed()));
    }
}

/// For the small pictures in the list of scenes, which only show how a scene looks.
pub fn example() -> [Vec<f32>; 2] {
    [0.0f32, 2.0].map(|shift| (0..KEPT).map(|index| { let at = index as f32 * 0.13 + shift; 42.0 + 22.0 * at.sin() + 14.0 * (at * 2.7).sin() + 8.0 * (at * 6.1).sin() }).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_computer_is_measured_while_somebody_looks() {
        assert!(history().0[0].is_empty());
        let begun = Instant::now();
        while history().0[0].len() < 2 { assert!(begun.elapsed() < Duration::from_secs(8)); std::thread::sleep(Duration::from_millis(50)); }
        let (lists, moment) = history();
        assert!(lists.iter().flatten().all(|value| (0.0..=100.0).contains(value)) && lists[0].len() == lists[1].len() && moment < 1.0);
    }
}
