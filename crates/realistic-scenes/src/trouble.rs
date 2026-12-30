//! What the driver of the graphics card has broken on. A driver can end the whole program while it opens the card or prepares a scene, and
//! then every start would end in the same way. So this work is noted in a file while it runs. A note found at the next start counts against
//! the scene, and after two of them it is left alone until the next version. The idea comes from `gpu_guard.rs` of HubDeck
//! (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

/// The work of opening the card, next to the names of the scenes.
pub const CARD: &str = "card";
const LIMIT: usize = 2;

/// The file has the version in its first line, and then one line for every failure. The last one is `now` and what is being done.
#[derive(Debug, Default, PartialEq, Eq)]
struct Notes { file: PathBuf, version: String, failures: Vec<String> }

impl Notes {
    fn read(file: PathBuf, version: &str) -> Self {
        let text = std::fs::read_to_string(&file).unwrap_or_default();
        let mut lines = text.lines();
        let failures = if lines.next() == Some(version) { lines.map(|line| line.strip_prefix("now ").unwrap_or(line).to_string()).collect() } else { Vec::new() };
        let notes = Self { file, version: version.into(), failures };
        if !text.is_empty() { notes.write(None); }
        notes
    }

    fn write(&self, now: Option<&str>) {
        if self.failures.is_empty() && now.is_none() { let _ = std::fs::remove_file(&self.file); return; }
        let mut lines = vec![self.version.clone()];
        lines.extend(self.failures.iter().cloned());
        lines.extend(now.map(|name| format!("now {name}")));
        if let Some(folder) = self.file.parent() { let _ = std::fs::create_dir_all(folder); }
        let _ = std::fs::write(&self.file, lines.join("\n"));
    }

    fn refuses(&self, name: &str) -> bool { self.failures.iter().filter(|failure| *failure == name).count() >= LIMIT }
}

static NOTES: Mutex<Option<Notes>> = Mutex::new(None);
fn notes() -> MutexGuard<'static, Option<Notes>> { NOTES.lock().unwrap_or_else(PoisonError::into_inner) }

/// Before the first scene. Without it nothing is noted. Gives what has broken before.
pub fn keep_notes(file: &Path, version: &str) -> Vec<String> {
    let found = Notes::read(file.into(), version);
    let failures = found.failures.clone();
    *notes() = Some(found);
    failures
}

/// The program ends on purpose, so what the driver is doing is not its failure.
pub fn forget_work() { if let Some(notes) = notes().take() { notes.write(None); } }

pub fn refuses(name: &str) -> bool { notes().as_ref().is_some_and(|notes| notes.refuses(name)) }

pub fn noted<T>(name: &str, work: impl FnOnce() -> T) -> T {
    if let Some(notes) = notes().as_ref() { notes.write(Some(name)); }
    let done = work();
    if let Some(notes) = notes().as_ref() { notes.write(None); }
    done
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_has_broken_twice_is_left_alone() {
        let file = std::env::temp_dir().join(format!("masterhubx-trouble-{}", std::process::id()));
        let read = || Notes::read(file.clone(), "1");
        assert_eq!(read().failures.len(), 0);
        assert!(!file.exists());
        read().write(Some("koi"));
        let once = read();
        assert!(!once.refuses("koi") && once.failures == ["koi"]);
        assert_eq!(read(), once, "a start that goes well changes nothing");
        once.write(Some("koi"));
        let twice = read();
        assert!(twice.refuses("koi") && !twice.refuses(CARD));
        assert!(!Notes::read(file.clone(), "2").refuses("koi"), "a new version tries again");
        assert!(!file.exists());
    }
}
