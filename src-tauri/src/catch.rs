//! A free knob takes the volume of the program that plays, and gives it back after a while of silence.
//!
//! Based on `catch.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use action_executor_windows::Heard;
use std::collections::{BTreeMap, HashMap};
use std::time::{Duration, Instant};

/// How often to listen.
pub const LISTEN_PAUSE: Duration = Duration::from_secs(1);
/// A short sound, for example of a message, is not a program that plays.
const HEARD_TIMES: u8 = 2;
/// A pause between songs or films must not free the knob.
const KEEPS: Duration = Duration::from_secs(60);

struct Caught { path: String, seen: Instant }

#[derive(Default)]
pub struct Catch {
    by: BTreeMap<String, Caught>,
    /// The knob that a program had the last time, so that it comes back to the same one.
    home: HashMap<String, String>,
    heard: HashMap<String, u8>,
}

fn name(path: &str) -> &str { path.rsplit('\\').next().unwrap_or(path) }

impl Catch {
    /// `free` are knobs without their own turning, `taken` are file names of programs with their own control. Returns whether anything has changed.
    pub fn hear(&mut self, sounds: &[Heard], free: &[impl AsRef<str>], taken: &[String], now: Instant) -> bool {
        let before = self.by.len();
        self.by.retain(|knob, caught| free.iter().any(|own| own.as_ref() == knob) && !taken.iter().any(|program| program == name(&caught.path)) && now.saturating_duration_since(caught.seen) < KEEPS);
        let mut changed = self.by.len() != before;
        self.heard.retain(|path, _| sounds.iter().any(|sound| sound.loud && sound.path == *path));
        for sound in sounds {
            if taken.iter().any(|program| program == name(&sound.path)) { continue; }
            if let Some(caught) = self.by.values_mut().find(|caught| name(&caught.path) == name(&sound.path)) {
                // Muted with this knob, so it has to stay to be heard again.
                if sound.loud || sound.muted { caught.seen = now; }
                continue;
            }
            if !sound.loud { continue; }
            let times = self.heard.entry(sound.path.clone()).or_default();
            *times = times.saturating_add(1);
            if *times < HEARD_TIMES { continue; }
            let empty = || free.iter().map(AsRef::as_ref).filter(|knob: &&str| !self.by.contains_key(*knob));
            let home = self.home.get(&sound.path).and_then(|knob| empty().find(|empty| *empty == knob));
            let new = || empty().find(|knob| !self.home.values().any(|home| home == *knob));
            let Some(knob) = home.or_else(new).or_else(|| empty().next()).map(|knob| knob.to_string()) else { continue };
            self.home.retain(|_, home| *home != knob);
            self.home.insert(sound.path.clone(), knob.clone());
            self.by.insert(knob, Caught { path: sound.path.clone(), seen: now });
            changed = true;
        }
        changed
    }

    /// Paths of the programs by the knobs.
    pub fn caught(&self) -> HashMap<String, String> { self.by.iter().map(|(knob, caught)| (knob.clone(), caught.path.clone())).collect() }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sound(program: &str, loud: bool, muted: bool) -> Heard { Heard { path: format!(r"c:\x\{program}"), loud, level: 50, muted } }
    fn knobs(catch: &Catch) -> Vec<(String, String)> {
        let mut all: Vec<_> = catch.caught().into_iter().map(|(knob, path)| (knob, name(&path).to_string())).collect();
        all.sort();
        all
    }

    #[test]
    fn a_program_that_goes_on_playing_takes_a_free_knob() {
        let (mut catch, start) = (Catch::default(), Instant::now());
        let free = ["knob-2", "knob-3"];
        assert!(!catch.hear(&[sound("game.exe", true, false)], &free, &[], start));
        assert!(!catch.hear(&[], &free, &[], start), "a short sound is forgotten");
        assert!(!catch.hear(&[sound("game.exe", true, false)], &free, &[], start));
        assert!(catch.hear(&[sound("game.exe", true, false), sound("own.exe", true, false)], &free, &["own.exe".into()], start));
        assert!(!catch.hear(&[sound("own.exe", true, false)], &free, &["own.exe".into()], start));
        assert_eq!(knobs(&catch), [("knob-2".into(), "game.exe".into())]);
    }

    #[test]
    fn a_program_comes_back_to_its_knob_after_silence() {
        let (mut catch, start) = (Catch::default(), Instant::now());
        let free = ["knob-1", "knob-2"];
        let at = |seconds| start + Duration::from_secs(seconds);
        let both = [sound("a.exe", true, false), sound("b.exe", true, false)];
        catch.hear(&both, &free, &[], at(0));
        catch.hear(&both, &free, &[], at(1));
        assert_eq!(knobs(&catch).len(), 2);
        assert!(!catch.hear(&[sound("b.exe", false, true)], &free, &[], at(50)), "a muted one stays");
        assert!(catch.hear(&[sound("b.exe", false, true)], &free, &[], at(61)));
        assert_eq!(knobs(&catch), [("knob-2".into(), "b.exe".into())]);
        catch.hear(&[], &free, &[], at(200));
        for second in [201, 202] { catch.hear(&[both[1].clone()], &free, &[], at(second)); }
        assert_eq!(knobs(&catch), [("knob-2".into(), "b.exe".into())]);
        assert!(catch.hear(&[both[1].clone()], &["knob-1"], &[], at(203)), "the user gave the knob its own action");
        assert_eq!(knobs(&catch), [("knob-1".into(), "b.exe".into())]);
    }
}
