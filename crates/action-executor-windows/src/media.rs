//! What is playing now: the title, the artist, the cover and the time, as the program tells Windows.
//!
//! Based on `media.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::input;
use action_engine::Adjust;
use std::cell::RefCell;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionMediaProperties as Properties, GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Media::MediaPlaybackAutoRepeatMode as RepeatMode;
use windows::Storage::Streams::DataReader;

/// They are shown before other programs, for example a film in a browser.
const MUSIC_PROGRAMS: [&str; 9] = ["spotify", "zunemusic", "applemusic", "tidal", "deezer", "musicbee", "foobar2000", "itunes", "amazonmusic"];
/// Parts of the ids of browsers. The number is the one of Firefox.
const BROWSERS: [&str; 8] = ["chrome", "msedge", "firefox", "308046b0af4a39cb", "brave", "opera", "vivaldi", "chromium"];
/// Parts of titles and addresses, and what kind of page they belong to. The first one counts, so YouTube Music is before YouTube.
const SITES: [(&str, &str); 14] = [
    ("youtube music", "music"), ("music.youtube", "music"), ("soundcloud", "music"), ("spotify", "music"), ("deezer", "music"), ("tidal", "music"), ("bandcamp", "music"), ("apple music", "music"),
    ("youtube", "youtube"), ("twitch", "twitch"), ("facebook", "social"), ("instagram", "social"), ("tiktok", "social"), ("reddit", "social"),
];
/// The title of a tab may change later than the song.
const TAB_CHANGES: Duration = Duration::from_secs(4);
/// Players say for a moment between two songs that nothing plays.
const BETWEEN_SONGS: Duration = Duration::from_millis(2500);
/// The cover may come after the title.
const COVER_COMES: Duration = Duration::from_secs(8);
const LARGEST_COVER: u64 = 8 * 1024 * 1024;
/// A player gets the new position only after the last turn, because each change makes a gap in the sound.
const LAST_TURN: Duration = Duration::from_millis(180);
/// Until the player tells its new position.
const POSITION_COMES: Duration = Duration::from_millis(1500);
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
    /// Nothing when the player cannot do it.
    pub shuffle: Option<bool>,
    /// `off`, `track` or `list`.
    pub repeat: Option<&'static str>,
    /// Id of the player.
    pub player: String,
    /// `music`, `browser` or `other`.
    pub source: &'static str,
    /// What kind of page plays in a browser: `music`, `youtube`, `twitch` or `social`. Nothing when it is not known.
    pub site: Option<&'static str>,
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
    /// The page is looked for since then.
    no_site: Option<Instant>,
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
        let Some((mut song, properties)) = found else {
            self.song = None;
            return self.cover.take().is_some();
        };
        if song.playing { self.heard = Some(Instant::now()); }
        let new = !self.song.as_ref().is_some_and(|known| known.is_same(&song));
        if new { self.no_cover = Some(Instant::now()); self.no_site = Some(Instant::now()); }
        // Tabs are read only until the page is known, because it takes longer than the rest.
        song.site = if new { None } else { self.song.as_ref().and_then(|known| known.site) };
        if song.source == "browser" && song.site.is_none() && self.no_site.is_some_and(|since| since.elapsed() < TAB_CHANGES) {
            song.site = site_of(&song.player).or_else(|| site_of(&song.artist)).or_else(|| crate::tabs::tab_titles().iter().find_map(|tab| site_in(tab, &song.title)));
        }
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

fn is_music(session: &Session) -> bool { source_of(&session.SourceAppUserModelId().map(|id| id.to_string()).unwrap_or_default()) == "music" }

fn source_of(player: &str) -> &'static str {
    let player = player.to_lowercase();
    let is = |names: &[&str]| names.iter().any(|name| player.contains(name));
    // A page kept as an application has its address in the id.
    if is(&BROWSERS) || player.contains(".com-") { "browser" } else if is(&MUSIC_PROGRAMS) { "music" } else { "other" }
}

fn site_of(text: &str) -> Option<&'static str> { let text = text.to_lowercase(); SITES.iter().find(|(name, _)| text.contains(name)).map(|(_, site)| *site) }

/// The name of the page stands after the title of what it plays. A page without a title for it gives its own one.
fn site_in(tab: &str, title: &str) -> Option<&'static str> {
    let title = title.trim();
    if title.is_empty() { return None; }
    let after = &tab[tab.find(title)? + title.len()..];
    site_of(after).or_else(|| after.trim().is_empty().then(|| site_of(tab.rsplit([" - ", " | ", " • "].iter().copied().find(|mark| tab.contains(mark)).unwrap_or(" - ")).next().unwrap_or(tab))).flatten())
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
    let info = session.GetPlaybackInfo().ok();
    let shuffle = info.as_ref().and_then(|info| info.IsShuffleActive().ok()?.Value().ok());
    let repeat = info.as_ref().and_then(|info| info.AutoRepeatMode().ok()?.Value().ok()).map(|mode| match mode { RepeatMode::Track => "track", RepeatMode::List => "list", _ => "off" });
    let mut song = Song { title, artist, playing, time: time(&session, playing), shuffle, repeat, source: "", site: None, player: text(session.SourceAppUserModelId()) };
    song.source = source_of(&song.player);
    if let Some(moved) = moved().as_ref() { song.time = moved.time(&song); }
    Some((song, properties))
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

const SILENCE: &str = "Nic teraz nie gra.";

pub fn shuffle() -> Result<(), String> {
    crate::init_thread();
    let session = session().ok_or(SILENCE)?;
    let on = session.GetPlaybackInfo().and_then(|info| info.IsShuffleActive()).and_then(|on| on.Value());
    let changed = on.and_then(|on| session.TryChangeShuffleActiveAsync(!on)).and_then(|operation| operation.join());
    if changed.unwrap_or(false) { Ok(()) } else { Err("Ten odtwarzacz nie pozwala zmieniać kolejności.".into()) }
}

pub fn repeat() -> Result<(), String> {
    crate::init_thread();
    let session = session().ok_or(SILENCE)?;
    let mode = session.GetPlaybackInfo().and_then(|info| info.AutoRepeatMode()).and_then(|mode| mode.Value());
    let next = |mode| match mode { RepeatMode::None => RepeatMode::List, RepeatMode::List => RepeatMode::Track, _ => RepeatMode::None };
    let changed = mode.and_then(|mode| session.TryChangeAutoRepeatModeAsync(next(mode))).and_then(|operation| operation.join());
    if changed.unwrap_or(false) { Ok(()) } else { Err("Ten odtwarzacz nie pozwala zmieniać powtarzania.".into()) }
}

/// Where the user has moved the song. Shown until the player tells the same.
struct Moved { title: String, to: u32, at: Instant, /** The player knows. */ sent: bool }
static MOVED: Mutex<Option<Moved>> = Mutex::new(None);
fn moved() -> std::sync::MutexGuard<'static, Option<Moved>> { MOVED.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

impl Moved {
    fn time(&self, song: &Song) -> Option<(u32, u32)> {
        let passed = self.at.elapsed();
        let (_, whole) = song.time?;
        if song.title != self.title || (self.sent && passed >= POSITION_COMES) { return song.time; }
        let since = if self.sent && song.playing { u32::try_from(passed.as_secs()).unwrap_or_default() } else { 0 };
        Some(((self.to + since).min(whole), whole))
    }
}

/// The end itself would start the next song.
fn position((now, whole): (u32, u32), adjust: Adjust) -> u32 {
    let to = match adjust { Adjust::By(seconds) => i64::from(now) + i64::from(seconds), Adjust::To(percent) => i64::from(whole) * i64::from(percent.min(100)) / 100 };
    u32::try_from(to.clamp(0, i64::from(whole.saturating_sub(1)))).unwrap_or_default()
}

type Done = Box<dyn FnOnce(Result<(), String>) + Send>;

/// Moves inside the song on its own thread. The new position is shown at once, and the player gets only the last one.
/// The way of doing it comes from HubDeck (see THIRD_PARTY_NOTICES.md).
pub struct SeekControl { sender: Sender<(Adjust, Done)> }

impl SeekControl {
    /// `changed` tells that there is something new to show.
    pub fn start(changed: impl Fn() + Send + 'static) -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || { crate::init_thread(); while let Ok(first) = receiver.recv() { seek(first, &receiver, &changed); } });
        Self { sender }
    }

    pub fn by(&self, adjust: Adjust, done: impl FnOnce(Result<(), String>) + Send + 'static) {
        if self.sender.send((adjust, Box::new(done))).is_err() { eprintln!("[SEEK-THREAD-GONE]"); }
    }
}

fn seek((adjust, done): (Adjust, Done), receiver: &Receiver<(Adjust, Done)>, changed: &dyn Fn()) {
    let can = |session: &Session| session.GetPlaybackInfo().and_then(|info| info.Controls()).and_then(|can| can.IsPlaybackPositionEnabled()).unwrap_or(false);
    let Some((song, _)) = read() else { return done(Err(SILENCE.into())) };
    let Some((session, time)) = session().filter(can).zip(song.time) else { return done(Err("Ten odtwarzacz nie pozwala przewijać utworu.".into())) };
    let mut to = position(time, adjust);
    let mut waiting = vec![done];
    loop {
        *moved() = Some(Moved { title: song.title.clone(), to, at: Instant::now(), sent: false });
        changed();
        match receiver.recv_timeout(LAST_TURN) {
            Ok((adjust, done)) => { to = position((to, time.1), adjust); waiting.push(done); }
            Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => break,
        }
    }
    let accepted = session.TryChangePlaybackPositionAsync(i64::from(to) * TICKS).and_then(|operation| operation.join()).unwrap_or(false);
    *moved() = accepted.then(|| Moved { title: song.title, to, at: Instant::now(), sent: true });
    changed();
    let result = if accepted { Ok(()) } else { Err("Odtwarzacz nie przewinął utworu.".to_string()) };
    for done in waiting { done(result.clone()); }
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
    fn a_player_says_what_it_is() {
        assert_eq!(["Spotify.exe", "MSEdge", "308046B0AF4A39CB", "music.youtube.com-1A2B_x!App", "vlc.exe"].map(source_of), ["music", "browser", "browser", "browser", "other"]);
    }

    #[test]
    fn the_page_is_known_by_the_end_of_its_title() {
        let site = |tab: &str, title: &str| site_in(tab, title);
        assert_eq!(site("(3) Song about Facebook - YouTube", "Song about Facebook"), Some("youtube"));
        assert_eq!(site("Song | YouTube Music", "Song"), Some("music"));
        assert_eq!([site("(3) Facebook", "(3) Facebook"), site("anna - Twitch", "anna")], [Some("social"), Some("twitch")]);
        assert_eq!([site("Song - My page", "Song"), site("Other - YouTube", "Song"), site("YouTube", "")], [None; 3]);
        assert_eq!(site_of("www.tiktok.com"), Some("social"));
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
    fn a_moved_song_shows_its_new_place_at_once() {
        assert_eq!([Adjust::By(10), Adjust::By(-60), Adjust::By(500), Adjust::To(50)].map(|adjust| position((30, 200), adjust)), [40, 0, 199, 100]);
        let song = Song { time: Some((30, 200)), ..song("a", true) };
        let at = |to, title: &str, ago, sent| Moved { title: title.into(), to, at: Instant::now().checked_sub(Duration::from_millis(ago)).unwrap(), sent }.time(&song);
        assert_eq!(at(90, "a", 60, false), Some((90, 200)));
        assert_eq!(at(90, "a", 1200, true), Some((91, 200)));
        // The player already tells its own time, or it is another song.
        assert_eq!(at(90, "a", 1600, true), Some((30, 200)));
        assert_eq!(at(90, "b", 60, false), Some((30, 200)));
    }

    #[test]
    #[ignore = "depends on what plays on this computer"]
    fn reads_what_plays_now() {
        crate::init_thread();
        let mut watcher = MediaWatcher::default();
        let start = Instant::now();
        watcher.refresh();
        for session in manager().unwrap().GetSessions().unwrap() {
            let info = session.GetPlaybackInfo().unwrap();
            let can = info.Controls().unwrap();
            println!("{} plays {}, can shuffle {:?} repeat {:?} move {:?}; shuffle {:?} repeat {:?}", session.SourceAppUserModelId().unwrap(), is_playing(&session), can.IsShuffleEnabled(), can.IsRepeatEnabled(), can.IsPlaybackPositionEnabled(),
                info.IsShuffleActive().and_then(|on| on.Value()), info.AutoRepeatMode().and_then(|mode| mode.Value()));
        }
        println!("{:?}, cover {:?} B, {:?}", watcher.song().map(|song| (song.playing, song.time, song.title.len())), watcher.cover().map(<[u8]>::len), start.elapsed());
    }
}
