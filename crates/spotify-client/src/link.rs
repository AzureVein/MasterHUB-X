use crate::{encoded, form, Outside, FORM, TOKENS};
use action_engine::SpotifyTask;
use serde::Serialize;
use serde_json::{json, Value};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

const API: &str = "https://api.spotify.com/v1";
/// How often the playing track is checked while a screen shows whether it is liked. Spotify blocks an app that asks too often.
const CHECK: Duration = Duration::from_secs(30);
/// The like of the same track is asked about again only after this time, because it may be changed in Spotify itself.
const LIKE_AGAIN: Duration = Duration::from_secs(120);
/// Windows knows about a new track sooner than the servers of Spotify.
const AFTER_CHANGE: Duration = Duration::from_millis(1500);
/// Pages of 50 playlists.
const PLAYLIST_PAGES: usize = 6;

const SIGNED_OUT: &str = "Najpierw połącz Spotify w zakładce Integracje.";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    #[default]
    Off,
    Connected,
    /// Spotify does not accept the stored sign-in any more.
    Refused,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Snapshot {
    pub phase: Phase,
    /// Unknown while nothing plays or no screen needs it.
    pub liked: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Playlist { pub id: String, pub name: String }

type Done = Box<dyn FnOnce(Result<(), String>) + Send>;
type GotPlaylists = Box<dyn FnOnce(Result<Vec<Playlist>, String>) + Send>;
enum Order {
    /// Id of the app of the user. Also after signing in or out.
    Setup(String),
    /// Whether a screen shows the like.
    Watch(bool),
    TrackChanged,
    Playlists(GotPlaylists),
    Perform(SpotifyTask, Done),
}

/// Works on its own thread, so that nothing waits for the internet.
pub struct SpotifyLink { sender: Sender<Order> }

impl SpotifyLink {
    pub fn start(outside: Arc<dyn Outside>, changed: impl Fn(&Snapshot) + Send + 'static) -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || Worker { outside, client_id: String::new(), access: None, state: Snapshot::default(), known: None, silent_until: None }.run(&receiver, &changed));
        Self { sender }
    }

    pub fn setup(&self, client_id: String) { self.send(Order::Setup(client_id)); }
    pub fn watch(&self, on: bool) { self.send(Order::Watch(on)); }
    pub fn track_changed(&self) { self.send(Order::TrackChanged); }
    pub fn playlists(&self, got: impl FnOnce(Result<Vec<Playlist>, String>) + Send + 'static) { self.send(Order::Playlists(Box::new(got))); }
    pub fn perform(&self, task: SpotifyTask, done: impl FnOnce(Result<(), String>) + Send + 'static) { self.send(Order::Perform(task, Box::new(done))); }

    fn send(&self, order: Order) { if self.sender.send(order).is_err() { eprintln!("[SPOTIFY-THREAD-GONE]"); } }
}

struct Playing { track: String, /** The playlist that it comes from. */ playlist: Option<String> }

struct Worker {
    outside: Arc<dyn Outside>,
    client_id: String,
    /// Works for an hour.
    access: Option<(String, Instant)>,
    state: Snapshot,
    /// The track whose like was asked about, and when.
    known: Option<(String, Instant)>,
    /// Spotify wants no requests until then.
    silent_until: Option<Instant>,
}

impl Worker {
    fn run(mut self, receiver: &Receiver<Order>, changed: &dyn Fn(&Snapshot)) {
        let mut watching = false;
        let mut next: Option<Instant> = None;
        let mut told = None;
        loop {
            if told.as_ref() != Some(&self.state) { changed(&self.state); told = Some(self.state.clone()); }
            let order = match next { Some(at) => receiver.recv_timeout(at.saturating_duration_since(Instant::now())), None => receiver.recv().map_err(|_| RecvTimeoutError::Disconnected) };
            match order {
                Ok(Order::Setup(client_id)) => {
                    self.client_id = client_id;
                    self.access = None;
                    self.known = None;
                    let signed = matches!(self.outside.token(), Ok(Some(_)));
                    self.state = Snapshot { phase: if signed && !self.client_id.is_empty() { Phase::Connected } else { Phase::Off }, liked: None };
                    if watching { next = Some(Instant::now()); }
                }
                Ok(Order::Watch(on)) => {
                    watching = on;
                    next = on.then(Instant::now);
                    // An old answer must not stay on a screen that comes back later.
                    if !on { self.state.liked = None; self.known = None; }
                }
                Ok(Order::TrackChanged) => if watching { next = Some(Instant::now() + AFTER_CHANGE); },
                Ok(Order::Playlists(got)) => got(self.playlists()),
                Ok(Order::Perform(task, done)) => done(self.perform(&task)),
                Err(RecvTimeoutError::Timeout) => {
                    next = Some(Instant::now() + CHECK);
                    if self.state.phase == Phase::Connected { if let Err(error) = self.check() { eprintln!("[SPOTIFY] {error}"); } }
                }
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    }

    fn sign(&mut self) -> Result<String, String> {
        if let Some((token, until)) = &self.access { if Instant::now() < *until { return Ok(token.clone()); } }
        if self.client_id.is_empty() { return Err(SIGNED_OUT.into()); }
        let stored = self.outside.token()?.ok_or(SIGNED_OUT)?;
        let reply = self.outside.send("POST", &[FORM.into()], TOKENS, &form(&[("grant_type", "refresh_token"), ("refresh_token", &stored), ("client_id", &self.client_id)]))?;
        let answer: Value = serde_json::from_str(&reply.body).unwrap_or_default();
        let Some(token) = answer["access_token"].as_str() else {
            // A server in trouble says nothing about the sign-in.
            if !(400..500).contains(&reply.status) || reply.status == 429 { return Err(format!("Spotify nie odpowiada poprawnie (kod {}). Spróbuj za chwilę.", reply.status)); }
            self.state = Snapshot { phase: Phase::Refused, liked: None };
            return Err("Spotify nie przyjął zapisanego logowania. Połącz go ponownie w zakładce Integracje.".into());
        };
        // The previous one stops working then.
        if let Some(newer) = answer["refresh_token"].as_str().filter(|newer| *newer != stored) { self.outside.store_token(Some(newer))?; }
        let lasts = Duration::from_secs(answer["expires_in"].as_u64().unwrap_or(3600).saturating_sub(60));
        self.access = Some((token.into(), Instant::now() + lasts));
        self.state.phase = Phase::Connected;
        Ok(token.into())
    }

    /// The status and the content of an answer that is not an error.
    fn call(&mut self, method: &str, path: &str, body: Option<Value>) -> Result<Value, (u16, String)> {
        if let Some(left) = self.silent_until.and_then(|until| until.checked_duration_since(Instant::now())) { return Err((429, format!("Spotify prosi o przerwę. Spróbuj za {} s.", left.as_secs() + 1))); }
        let token = self.sign().map_err(|message| (0, message))?;
        let body = body.map(|body| body.to_string()).unwrap_or_default();
        let mut headers = vec![format!("Authorization: Bearer {token}")];
        if !body.is_empty() { headers.push("Content-Type: application/json".into()); }
        let reply = self.outside.send(method, &headers, &format!("{API}{path}"), &body).map_err(|message| (0, message))?;
        let content: Value = serde_json::from_str(&reply.body).unwrap_or_default();
        match reply.status {
            200..=299 => return Ok(content),
            401 => self.access = None,
            429 => {
                let pause = reply.retry_after.unwrap_or(30).clamp(1, 3600);
                self.silent_until = Some(Instant::now() + Duration::from_secs(pause));
                return Err((429, format!("Spotify prosi o przerwę. Spróbuj za {pause} s.")));
            }
            _ => {}
        }
        let detail = content["error"]["message"].as_str().filter(|text| !text.is_empty()).map_or_else(|| reply.status.to_string(), String::from);
        Err((reply.status, format!("Spotify odrzucił polecenie: {detail}")))
    }

    fn playing(&mut self) -> Result<Option<Playing>, String> {
        let answer = self.call("GET", "/me/player/currently-playing", None).map_err(|(_, message)| message)?;
        // Podcasts and files from the disk cannot be liked.
        let Some(track) = answer["item"]["uri"].as_str().filter(|uri| uri.starts_with("spotify:track:")) else { return Ok(None) };
        let playlist = answer["context"]["uri"].as_str().and_then(|uri| uri.strip_prefix("spotify:playlist:")).map(String::from);
        Ok(Some(Playing { track: track.into(), playlist }))
    }

    fn is_liked(&mut self, track: &str) -> Result<bool, String> {
        let answer = self.call("GET", &format!("/me/library/contains?uris={}", encoded(track)), None).map_err(|(_, message)| message)?;
        Ok(answer[0] == true)
    }

    fn know(&mut self, track: String, liked: bool) { self.known = Some((track, Instant::now())); self.state.liked = Some(liked); }

    fn check(&mut self) -> Result<(), String> {
        let Some(Playing { track, .. }) = self.playing()? else { self.known = None; self.state.liked = None; return Ok(()); };
        if self.known.as_ref().is_some_and(|(known, at)| *known == track && at.elapsed() < LIKE_AGAIN) { return Ok(()); }
        let liked = self.is_liked(&track)?;
        self.know(track, liked);
        Ok(())
    }

    fn perform(&mut self, task: &SpotifyTask) -> Result<(), String> {
        let told = |(_, message)| message;
        if let SpotifyTask::Play(playlist) = task {
            let address = format!("spotify:playlist:{playlist}");
            return match self.call("PUT", "/me/player/play", Some(json!({ "context_uri": address }))) {
                Ok(_) => Ok(()),
                // No device plays now, so Spotify has to be opened first.
                Err((404, _)) => self.outside.open(&address),
                Err(error) => Err(told(error)),
            };
        }
        let Playing { track, playlist } = self.playing()?.ok_or("W Spotify nie gra teraz żaden utwór.")?;
        match task {
            SpotifyTask::Like => {
                let liked = self.is_liked(&track)?;
                self.call(if liked { "DELETE" } else { "PUT" }, &format!("/me/library?uris={}", encoded(&track)), None).map_err(told)?;
                self.know(track, !liked);
            }
            SpotifyTask::Add(target) => { self.call("POST", &format!("/playlists/{target}/items"), Some(json!({ "uris": [track] }))).map_err(told)?; }
            SpotifyTask::Remove => {
                let playlist = playlist.ok_or("Ten utwór nie gra z playlisty, więc nie ma skąd go usunąć.")?;
                self.call("DELETE", &format!("/playlists/{playlist}/items"), Some(json!({ "items": [{ "uri": track }] }))).map_err(told)?;
                // The track is already gone, so a failure here does not matter.
                let _ = self.call("POST", "/me/player/next", None);
            }
            SpotifyTask::Play(_) => {}
        }
        Ok(())
    }

    fn playlists(&mut self) -> Result<Vec<Playlist>, String> {
        let mut found = Vec::new();
        for page in 0..PLAYLIST_PAGES {
            let answer = self.call("GET", &format!("/me/playlists?limit=50&offset={}", page * 50), None).map_err(|(_, message)| message)?;
            let items = answer["items"].as_array().cloned().unwrap_or_default();
            found.extend(items.iter().filter_map(|item| Some(Playlist { id: item["id"].as_str()?.into(), name: item["name"].as_str()?.into() })));
            if items.len() < 50 { break; }
        }
        Ok(found)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Reply;
    use std::sync::Mutex;

    /// Speaks for Spotify and for Windows.
    #[derive(Default)]
    struct Fake { asked: Mutex<Vec<(String, String)>>, stored: Mutex<Option<String>>, liked: Mutex<bool>, silent: Mutex<bool>, busy: Mutex<bool>, opened: Mutex<Vec<String>> }

    impl Outside for Fake {
        fn send(&self, method: &str, headers: &[String], address: &str, body: &str) -> Result<Reply, String> {
            let reply = |status, body: Value| Ok(Reply { status, body: body.to_string(), retry_after: None });
            if address == TOKENS {
                if body.contains("refresh_token=stary") { return reply(400, json!({ "error": "invalid_grant" })); }
                return reply(200, json!({ "access_token": "a", "expires_in": 3600, "refresh_token": "nowszy" }));
            }
            assert_eq!(headers[0], "Authorization: Bearer a");
            let path = address.strip_prefix(API).unwrap();
            self.asked.lock().unwrap().push((format!("{method} {path}"), body.into()));
            if *self.busy.lock().unwrap() { return Ok(Reply { status: 429, retry_after: Some(7), ..Reply::default() }); }
            match (method, path) {
                (_, "/me/player/currently-playing") if *self.silent.lock().unwrap() => Ok(Reply { status: 204, ..Reply::default() }),
                (_, "/me/player/currently-playing") => reply(200, json!({ "item": { "uri": "spotify:track:t1" }, "context": { "uri": "spotify:playlist:p1" } })),
                ("GET", "/me/library/contains?uris=spotify%3Atrack%3At1") => reply(200, json!([*self.liked.lock().unwrap()])),
                ("PUT", "/me/library?uris=spotify%3Atrack%3At1") => { *self.liked.lock().unwrap() = true; reply(200, json!({})) }
                ("DELETE", "/me/library?uris=spotify%3Atrack%3At1") => { *self.liked.lock().unwrap() = false; reply(200, json!({})) }
                ("PUT", "/me/player/play") => reply(404, json!({ "error": { "message": "No active device found" } })),
                ("GET", "/me/playlists?limit=50&offset=0") => reply(200, json!({ "items": (0..50).map(|at| json!({ "id": format!("p{at}"), "name": format!("Lista {at}") })).collect::<Vec<_>>() })),
                ("GET", _) => reply(200, json!({ "items": [{ "id": "last", "name": "Ostatnia" }, null] })),
                (_, "/playlists/obca/items") => reply(403, json!({ "error": { "message": "Forbidden" } })),
                _ => reply(201, json!({})),
            }
        }
        fn token(&self) -> Result<Option<String>, String> { Ok(self.stored.lock().unwrap().clone()) }
        fn store_token(&self, token: Option<&str>) -> Result<(), String> { *self.stored.lock().unwrap() = token.map(String::from); Ok(()) }
        fn random(&self) -> Result<String, String> { Ok("r".repeat(64)) }
        fn open(&self, address: &str) -> Result<(), String> { self.opened.lock().unwrap().push(address.into()); Ok(()) }
    }

    fn start(token: Option<&str>) -> (Arc<Fake>, SpotifyLink, Receiver<Snapshot>) {
        let fake = Arc::new(Fake { stored: Mutex::new(token.map(String::from)), ..Fake::default() });
        let (sender, states) = mpsc::channel();
        let link = SpotifyLink::start(fake.clone(), move |state| { let _ = sender.send(state.clone()); });
        link.setup("klient".into());
        (fake, link, states)
    }

    fn until(states: &Receiver<Snapshot>, wanted: impl Fn(&Snapshot) -> bool) { while !wanted(&states.recv_timeout(Duration::from_secs(5)).expect("the state did not come")) {} }

    fn perform(link: &SpotifyLink, task: SpotifyTask) -> Result<(), String> {
        let (sender, result) = mpsc::channel();
        link.perform(task, move |outcome| { let _ = sender.send(outcome); });
        result.recv_timeout(Duration::from_secs(5)).unwrap()
    }

    #[test]
    fn a_like_is_switched_and_shown() {
        let (fake, link, states) = start(Some("dobry"));
        until(&states, |state| state.phase == Phase::Connected);
        assert!(fake.asked.lock().unwrap().is_empty(), "nothing is asked before it is needed");
        link.watch(true);
        until(&states, |state| state.liked == Some(false));
        assert_eq!(perform(&link, SpotifyTask::Like), Ok(()));
        until(&states, |state| state.liked == Some(true));
        assert_eq!(perform(&link, SpotifyTask::Like), Ok(()));
        until(&states, |state| state.liked == Some(false));
        assert_eq!(fake.stored.lock().unwrap().as_deref(), Some("nowszy"));
        *fake.silent.lock().unwrap() = true;
        link.track_changed();
        until(&states, |state| state.liked.is_none());
        assert!(perform(&link, SpotifyTask::Like).unwrap_err().contains("nie gra"));
    }

    #[test]
    fn playlists_are_changed_and_played() {
        let (fake, link, _states) = start(Some("dobry"));
        assert_eq!(perform(&link, SpotifyTask::Add("moja".into())), Ok(()));
        assert_eq!(perform(&link, SpotifyTask::Remove), Ok(()));
        let asked = fake.asked.lock().unwrap().clone();
        assert!(asked.contains(&("POST /playlists/moja/items".into(), r#"{"uris":["spotify:track:t1"]}"#.into())));
        assert!(asked.contains(&("DELETE /playlists/p1/items".into(), r#"{"items":[{"uri":"spotify:track:t1"}]}"#.into())));
        assert_eq!(asked.last().unwrap().0, "POST /me/player/next");
        assert_eq!(perform(&link, SpotifyTask::Add("obca".into())), Err("Spotify odrzucił polecenie: Forbidden".into()));
        assert_eq!(perform(&link, SpotifyTask::Play("p7".into())), Ok(()));
        assert_eq!(*fake.opened.lock().unwrap(), ["spotify:playlist:p7"]);
        let (sender, lists) = mpsc::channel();
        link.playlists(move |all| { let _ = sender.send(all); });
        let all = lists.recv_timeout(Duration::from_secs(5)).unwrap().unwrap();
        assert_eq!((all.len(), all[50].name.as_str()), (51, "Ostatnia"));
    }

    #[test]
    fn a_refused_sign_in_and_a_pause_are_told() {
        let (_, link, states) = start(Some("stary"));
        assert!(perform(&link, SpotifyTask::Like).unwrap_err().contains("ponownie"));
        until(&states, |state| state.phase == Phase::Refused);
        let (_, link, _states) = start(None);
        assert_eq!(perform(&link, SpotifyTask::Like), Err(SIGNED_OUT.into()));
        let (fake, link, _states) = start(Some("dobry"));
        *fake.busy.lock().unwrap() = true;
        assert!(perform(&link, SpotifyTask::Like).unwrap_err().contains("7 s"));
        *fake.busy.lock().unwrap() = false;
        assert!(perform(&link, SpotifyTask::Like).is_err());
        assert_eq!(fake.asked.lock().unwrap().len(), 1, "Spotify is left alone during the pause");
    }
}
