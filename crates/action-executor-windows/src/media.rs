//! What is playing now: the title, the artist, the cover and the time, as the program tells Windows.
//!
//! Based on `media.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::input;
use std::cell::RefCell;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionMediaProperties as Properties, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Storage::Streams::DataReader;

/// They are shown before other programs, for example a film in a browser.
const MUSIC_PROGRAMS: [&str; 9] = ["spotify", "zunemusic", "applemusic", "tidal", "deezer", "musicbee", "foobar2000", "itunes", "amazonmusic"];
/// Players say for a moment between two songs that nothing plays.
const BETWEEN_SONGS: Duration = Duration::from_millis(2500);
/// The cover may come after the title.
const COVER_COMES: Duration = Duration::from_secs(8);
const LARGEST_COVER: u64 = 8 * 1024 * 1024;
/// Units of time in Windows.
const TICKS: i64 = 10_000_000;
/// From the year 1601, where Windows starts, to 1970.
const EPOCH_TICKS: i64 = 116_444_736_000_000_000;

/// When play or pause was pressed here. What stops then has not stopped between two songs.
static PRESSED: Mutex<Option<Instant>> = Mutex::new(None);

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Song {
    pub title: String,
    pub artist: String,
    pub playing: bool,
    /// Seconds from the start, and of the whole song. Some players do not tell.
    pub time: Option<(u32, u32)>,
}

impl Song {
    fn is_same(&self, other: &Self) -> bool { self.title == other.title && self.artist == other.artist }
}

/// Asked about once a second, always on the same thread.
#[derive(Default)]
pub struct MediaWatcher {
    song: Option<Song>,
    heard: Option<Instant>,
    /// Missing since then.
    no_cover: Option<Instant>,
    cover: Option<Vec<u8>>,
}

impl MediaWatcher {
    pub fn song(&self) -> Option<&Song> { self.song.as_ref() }
    /// The file as the player gives it.
    pub fn cover(&self) -> Option<&[u8]> { self.cover.as_deref() }

    /// Reads the state again. Returns whether the cover is another one.
    pub fn refresh(&mut self) -> bool {
        let found = read();
        let pressed = PRESSED.lock().ok().and_then(|at| *at);
        let recent = |at: Option<Instant>| at.is_some_and(|at| at.elapsed() < BETWEEN_SONGS);
        if is_between(self.song.as_ref(), found.as_ref().map(|(song, _)| song)) && recent(self.heard) && !recent(pressed) { return false; }
        let Some((song, properties)) = found else {
            self.song = None;
            return self.cover.take().is_some();
        };
        if song.playing { self.heard = Some(Instant::now()); }
        let new = !self.song.as_ref().is_some_and(|known| known.is_same(&song));
        if new { self.no_cover = Some(Instant::now()); }
        self.song = Some(song);
        if self.no_cover.is_none_or(|since| since.elapsed() > COVER_COMES) { return false; }
        let cover = thumbnail(&properties);
        if cover.is_some() { self.no_cover = None; }
        // Until its own cover comes, a new song must not have the old one.
        let changed = cover != self.cover;
        self.cover = cover;
        changed
    }
}

/// A song has played, and now there is another one that does not play yet, or nothing.
fn is_between(known: Option<&Song>, found: Option<&Song>) -> bool {
    known.is_some_and(|known| known.playing && !found.is_some_and(|found| found.playing || found.is_same(known)))
}

thread_local! {
    /// Asking Windows for it takes longer than all the rest.
    static MANAGER: RefCell<Option<Manager>> = const { RefCell::new(None) };
}

fn manager() -> Option<Manager> {
    MANAGER.with_borrow_mut(|known| {
        if known.is_none() { *known = Manager::RequestAsync().ok().and_then(|operation| operation.join().ok()); }
        known.clone()
    })
}

fn is_playing(session: &Session) -> bool { session.GetPlaybackInfo().and_then(|info| info.PlaybackStatus()).is_ok_and(|status| status == Status::Playing) }

fn is_music(session: &Session) -> bool {
    let program = session.SourceAppUserModelId().map(|id| id.to_string().to_lowercase()).unwrap_or_default();
    MUSIC_PROGRAMS.iter().any(|name| program.contains(name))
}

/// Music that plays, then anything that plays, then paused music, then what Windows itself would choose.
fn session() -> Option<Session> {
    let manager = manager()?;
    let all: Vec<Session> = manager.GetSessions().ok()?.into_iter().collect();
    all.iter().find(|session| is_playing(session) && is_music(session)).or_else(|| all.iter().find(|session| is_playing(session)))
        .or_else(|| all.iter().find(|session| is_music(session))).cloned().or_else(|| manager.GetCurrentSession().ok())
}

fn read() -> Option<(Song, Properties)> {
    let session = session()?;
    let properties = session.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
    let text = |text: windows_core::Result<windows_core::HSTRING>| text.map(|text| text.to_string()).unwrap_or_default();
    let (title, artist) = (text(properties.Title()), text(properties.Artist()));
    if title.is_empty() && artist.is_empty() { return None; }
    let playing = is_playing(&session);
    Some((Song { title, artist, playing, time: time(&session, playing) }, properties))
}

/// Players tell the time only now and then, so the rest is counted from that moment.
fn time(session: &Session, playing: bool) -> Option<(u32, u32)> {
    let timeline = session.GetTimelineProperties().ok()?;
    let (at, end) = (timeline.Position().ok()?.Duration, timeline.EndTime().ok()?.Duration);
    let now = i64::try_from(SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_micros()).ok()? * 10 + EPOCH_TICKS;
    since(at, end, timeline.LastUpdatedTime().ok()?.UniversalTime, now, playing)
}

fn since(at: i64, end: i64, told: i64, now: i64, playing: bool) -> Option<(u32, u32)> {
    if end < TICKS { return None; }
    let passed = if playing && told > EPOCH_TICKS { (now - told).max(0) } else { 0 };
    let seconds = |ticks: i64| u32::try_from(ticks / TICKS).ok();
    Some((seconds((at + passed).clamp(0, end))?, seconds(end)?))
}

fn thumbnail(properties: &Properties) -> Option<Vec<u8>> {
    let stream = properties.Thumbnail().ok()?.OpenReadAsync().ok()?.join().ok()?;
    let size = stream.Size().ok().filter(|size| (1..=LARGEST_COVER).contains(size))?;
    let reader = DataReader::CreateDataReader(&stream).ok()?;
    let read = reader.LoadAsync(u32::try_from(size).ok()?).ok()?.join().ok()?;
    let mut bytes = vec![0; read as usize];
    reader.ReadBytes(&mut bytes).ok()?;
    Some(bytes)
}

/// Ids of the programs that play now.
pub fn playing_players() -> Vec<String> {
    let all = || Some(manager()?.GetSessions().ok()?.into_iter().filter(is_playing).filter_map(|session| Some(session.SourceAppUserModelId().ok()?.to_string())).collect());
    all().unwrap_or_default()
}

/// Nothing happens when the player is gone or already does it.
pub fn set_playing(player: &str, play: bool) {
    if let Ok(mut pressed) = PRESSED.lock() { *pressed = Some(Instant::now()); }
    let Some(sessions) = manager().and_then(|manager| manager.GetSessions().ok()) else { return };
    for session in sessions.into_iter().filter(|session| session.SourceAppUserModelId().is_ok_and(|id| id == player) && is_playing(session) != play) {
        let _ = if play { session.TryPlayAsync() } else { session.TryPauseAsync() }.and_then(|operation| operation.join());
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Command { PlayPause, Previous, Next }

/// For the player that the screens show. Without one, or when it refuses, the media key is pressed.
pub fn command(command: Command) -> Result<(), String> {
    crate::init_thread();
    if command == Command::PlayPause { if let Ok(mut pressed) = PRESSED.lock() { *pressed = Some(Instant::now()); } }
    let accepted = session().is_some_and(|session| match command {
        Command::PlayPause => session.TryTogglePlayPauseAsync(),
        Command::Previous => session.TrySkipPreviousAsync(),
        Command::Next => session.TrySkipNextAsync(),
    }.and_then(|operation| operation.join()).unwrap_or(false));
    if accepted { return Ok(()); }
    input::press(&[match command { Command::PlayPause => input::MEDIA_PLAY_PAUSE, Command::Previous => input::MEDIA_PREVIOUS, Command::Next => input::MEDIA_NEXT }])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(title: &str, playing: bool) -> Song { Song { title: title.into(), playing, ..Default::default() } }

    #[test]
    fn a_short_silence_between_songs_is_not_the_end() {
        assert!(is_between(Some(&song("a", true)), None));
        assert!(is_between(Some(&song("a", true)), Some(&song("b", false))));
        assert!(!is_between(Some(&song("a", true)), Some(&song("b", true))));
        // The same song has been paused.
        assert!(!is_between(Some(&song("a", true)), Some(&song("a", false))));
        assert!(!is_between(Some(&song("a", false)), None));
        assert!(!is_between(None, None));
    }

    #[test]
    fn time_goes_on_only_while_the_song_plays() {
        let told = EPOCH_TICKS + 50 * TICKS;
        assert_eq!(since(10 * TICKS, 200 * TICKS, told, told + 5 * TICKS, true), Some((15, 200)));
        assert_eq!(since(10 * TICKS, 200 * TICKS, told, told + 5 * TICKS, false), Some((10, 200)));
        assert_eq!(since(190 * TICKS, 200 * TICKS, told, told + 60 * TICKS, true), Some((200, 200)));
        assert_eq!(since(0, 0, told, told, true), None);
        assert_eq!(since(3 * TICKS, 9 * TICKS, 0, told, true), Some((3, 9)));
    }

    #[test]
    #[ignore = "depends on what plays on this computer"]
    fn reads_what_plays_now() {
        crate::init_thread();
        let mut watcher = MediaWatcher::default();
        let start = Instant::now();
        watcher.refresh();
        println!("{:?}, cover {:?} B, {:?}", watcher.song().map(|song| (song.playing, song.time, song.title.len())), watcher.cover().map(<[u8]>::len), start.elapsed());
    }
}
