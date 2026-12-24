//! Changes the system volume together with the volume window of Windows.
//!
//! Windows shows its window only for the volume keys. So the volume is set one key press short of the target, the key does
//! the rest, and the exact level is set once the key went through. The method comes from HubDeck
//! (https://github.com/Przemotar/hubdeck, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::{input, sound};
use action_engine::Adjust;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::time::Duration;

/// How long Windows takes to handle a volume key.
const KEY_SETTLES: Duration = Duration::from_millis(50);
/// What one press changes.
const KEY_STEP: f32 = 0.02;
const NO_TARGET: u8 = u8::MAX;

/// The level on its way, in percent. Between two steps the real one is a little off.
static TARGET: AtomicU8 = AtomicU8::new(NO_TARGET);

pub fn target() -> Option<u8> { Some(TARGET.load(Ordering::Relaxed)).filter(|level| *level != NO_TARGET) }

pub struct VolumePopup { sender: Sender<Adjust> }

impl VolumePopup {
    pub fn start() -> Self {
        let (sender, receiver) = mpsc::channel();
        std::thread::spawn(move || { crate::init_thread(); run(&receiver); });
        Self { sender }
    }

    /// Returns at once. Changes that come quickly are merged.
    pub fn set(&self, adjust: Adjust) -> Result<(), String> {
        sound::check_speakers()?;
        self.sender.send(adjust).map_err(|_| "Nie udało się zmienić głośności.".into())
    }
}

/// Where to set the volume before the key, and whether the key is volume up.
fn approach(from: f32, to: f32) -> (f32, bool) {
    // At the ends only one direction shows the window without moving past the target.
    let up = if to >= 1.0 { true } else if to <= 0.0 { false } else { to >= from };
    ((if up { to - KEY_STEP } else { to + KEY_STEP }).clamp(0.0, 1.0), up)
}

fn run(receiver: &Receiver<Adjust>) {
    while let Ok(first) = receiver.recv() {
        let mut from = sound::system_scalar().unwrap_or(0.0);
        let mut target = sound::adjusted(from, first);
        loop {
            for newer in receiver.try_iter() { target = sound::adjusted(target, newer); }
            TARGET.store(sound::percent(target), Ordering::Relaxed);
            let (short, up) = approach(from, target);
            let _ = sound::set_system_scalar(short);
            // A program with administrator rights in front blocks the key. The level is still set below.
            let _ = input::press(&[if up { input::VOLUME_UP } else { input::VOLUME_DOWN }]);
            std::thread::sleep(KEY_SETTLES);
            // While the knob still turns, the next round keeps the window open.
            let Ok(next) = receiver.try_recv() else { break };
            from = target;
            target = sound::adjusted(target, next);
        }
        let _ = sound::set_system_scalar(target);
        TARGET.store(NO_TARGET, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_key_always_ends_near_the_target() {
        for (from, to, short, up) in [(0.5, 0.6, 58, true), (0.5, 0.4, 42, false), (1.0, 1.0, 98, true), (0.0, 0.0, 2, false), (0.02, 0.01, 3, false), (0.0, 0.01, 0, true)] {
            let (level, key) = approach(from, to);
            assert_eq!((sound::percent(level), key), (short, up), "{from} -> {to}");
        }
    }

    #[test]
    #[ignore = "changes the system volume for a moment and shows the window of Windows"]
    fn sets_the_exact_level_and_restores_it() {
        crate::init_thread();
        let before = sound::system_scalar().unwrap();
        let popup = VolumePopup::start();
        for level in [31, 33, 47] { popup.set(Adjust::To(level)).unwrap(); }
        popup.set(Adjust::By(-4)).unwrap();
        std::thread::sleep(Duration::from_millis(400));
        let changed = sound::system_scalar().unwrap();
        sound::set_system_scalar(before).unwrap();
        println!("volume {before} -> {changed}");
        assert_eq!(sound::percent(changed), 43);
        assert_eq!(target(), None);
    }
}
