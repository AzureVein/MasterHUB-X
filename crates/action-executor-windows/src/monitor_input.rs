//! The input of a monitor (HDMI, DisplayPort and others), changed through DDC/CI. Based on HubDeck (see THIRD_PARTY_NOTICES.md).

use crate::brightness::{external_monitors, for_each_physical};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;
use windows::Win32::Devices::Display::{GetVCPFeatureAndVCPFeatureReply, SetVCPFeature};
use windows::Win32::Foundation::HANDLE;

const INPUT: u8 = 0x60;
/// Some monitors do not say which input they show, so the last chosen one is remembered.
static CHOSEN: Mutex<Option<HashMap<usize, u8>>> = Mutex::new(None);

fn on_monitor<T>(monitor: usize, mut work: impl FnMut(HANDLE) -> T) -> Result<T, String> {
    let screen = *external_monitors().get(monitor.saturating_sub(1)).ok_or_else(|| format!("Nie ma takiego monitora: {monitor}"))?;
    let mut result = None;
    for_each_physical(screen, |handle| if result.is_none() { result = Some(work(handle)); });
    result.ok_or_else(|| "Ten monitor nie przyjmuje poleceń z komputera. W jego menu sprawdź, czy DDC/CI jest włączone.".into())
}

fn read(handle: HANDLE) -> Option<u8> {
    let mut current = 0;
    // A busy line often fails once. Some monitors put other data in the high byte.
    // SAFETY: a valid handle and a place for the number.
    (0..2).any(|_| unsafe { GetVCPFeatureAndVCPFeatureReply(handle, INPUT, None, &mut current, None) } != 0).then_some((current & 0xFF) as u8).filter(|input| *input != 0)
}

/// Number of the input that the monitor shows now.
pub fn monitor_input(monitor: usize) -> Result<u8, String> {
    on_monitor(monitor, read)?.ok_or_else(|| "Ten monitor nie podaje swojego wejścia.".into())
}

/// A monitor needs seconds for a change, so only the input where the turning stops is chosen.
const TURN_PAUSE: Duration = Duration::from_millis(700);
/// Where the turning of each monitor has come to, and how many times it moved.
static TURNED: Mutex<Option<HashMap<usize, (usize, u64)>>> = Mutex::new(None);

/// Waits until the turning stops.
pub fn turn(monitor: usize, inputs: &[u8], steps: i32) -> Result<(), String> {
    let turned = || TURNED.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mine = {
        let mut turned = turned();
        let turned = turned.get_or_insert_default();
        let (at, count) = match turned.get(&monitor) {
            Some(&(at, count)) => (Some(at), count),
            None => {
                let current = on_monitor(monitor, read)?.or_else(|| CHOSEN.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).as_ref().and_then(|chosen| chosen.get(&monitor).copied()));
                (current.and_then(|current| inputs.iter().position(|input| *input == current)), 0)
            }
        };
        let moved = (beside(at, inputs.len(), steps), count + 1);
        turned.insert(monitor, moved);
        moved
    };
    std::thread::sleep(TURN_PAUSE);
    {
        let mut turned = turned();
        let turned = turned.get_or_insert_default();
        if turned.get(&monitor) != Some(&mine) { return Ok(()); }
        turned.remove(&monitor);
    }
    choose(monitor, inputs[mine.0.min(inputs.len() - 1)], None)
}

/// From an input outside of the list the turning goes to one of its ends.
fn beside(at: Option<usize>, count: usize, steps: i32) -> usize {
    match at { Some(at) => (at as i32 + steps).rem_euclid(count as i32) as usize, None if steps > 0 => 0, None => count - 1 }
}

fn next(current: Option<u8>, first: u8, second: Option<u8>) -> u8 {
    match second { Some(second) if current == Some(first) => second, _ => first }
}

pub fn choose(monitor: usize, first: u8, second: Option<u8>) -> Result<(), String> {
    let mut chosen = CHOSEN.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let chosen = chosen.get_or_insert_default();
    let wanted = on_monitor(monitor, |handle| {
        let current = if second.is_some() { read(handle).or_else(|| chosen.get(&monitor).copied()) } else { None };
        let wanted = next(current, first, second);
        // SAFETY: a valid handle.
        (unsafe { SetVCPFeature(handle, INPUT, wanted.into()) } != 0).then_some(wanted)
    })?;
    chosen.insert(monitor, wanted.ok_or("Monitor nie przyjął zmiany wejścia.")?);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_inputs_take_turns() {
        assert_eq!([next(Some(17), 17, Some(18)), next(Some(18), 17, Some(18)), next(Some(15), 17, Some(18)), next(None, 17, Some(18)), next(Some(17), 17, None)], [18, 17, 17, 17, 17]);
    }

    #[test]
    fn turning_goes_around_the_list() {
        assert_eq!([beside(Some(0), 3, 1), beside(Some(2), 3, 1), beside(Some(0), 3, -1), beside(None, 3, 1), beside(None, 3, -1)], [1, 0, 2, 0, 2]);
    }

    #[test]
    #[ignore = "asks the first external monitor"]
    fn reads_the_input() { println!("{:?}", monitor_input(1)); }
}
