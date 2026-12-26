use crate::{encoded, form, Outside, FORM, TOKENS};
use action_engine::{Adjust, SpotifyTask};
use serde::{Deserialize, Serialize};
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
/// The volume is sent at most this often. The movements in between are joined.
const VOLUME_PAUSE: Duration = Duration::from_millis(250);
/// The volume may also be changed on the device itself.
const VOLUME_VALID: Duration = Duration::from_secs(10);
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
    /// The device that plays.
    pub device: Option<Device>,
    /// The track after this one.
    pub upcoming: Option<Upcoming>,
    /// Id of the playlist that plays.
    pub playlist: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Device {
    /// Spotify may change it, so the name counts as well.
    pub id: String,
    pub name: String,
    /// Percent. Nothing when the device does not let Spotify change it, which is usual for phones.
    pub volume: Option<u8>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Upcoming { pub title: String, pub artist: String }

/// What the screens and the controls need to know. Without it nothing is asked.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct Wanted { pub like: bool, pub queue: bool, pub device: bool, pub playlist: bool }

impl Wanted { fn any(self) -> bool { self.like || self.queue || self.device || self.playlist } }

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Playlist { pub id: String, pub name: String, /** Address of the picture. It works for less than a day. */ pub cover: Option<String> }

type Done = Box<dyn FnOnce(Result<(), String>) + Send>;
type GotDevices = Box<dyn FnOnce(Result<Vec<Device>, String>) + Send>;
type GotCover = Box<dyn FnOnce(Result<Option<String>, String>) + Send>;
type GotPlaylists = Box<dyn FnOnce(Result<Vec<Playlist>, String>) + Send>;
enum Order {
    /// Id of the app of the user. Also after signing in or out.
    Setup(String),
    Watch(Wanted),
    TrackChanged,
    Playlists(GotPlaylists),
    Cover(String, GotCover),
    Devices(GotDevices),
    Perform(SpotifyTask, Done),
}

/// Works on its own thread, so that nothing waits for the internet.
pub struct SpotifyLink { sender: Sender<Order> }

impl SpotifyLink {
    pub fn start(outside: Arc<dyn Outside>, changed: impl Fn(&Snapshot) + Send + 'static) -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || Worker { outside, client_id: String::new(), access: None, state: Snapshot::default(), known: None, silent_until: None, volume: None, volume_read: None }.run(&receiver, &changed));
        Self { sender }
    }

    pub fn setup(&self, client_id: String) { self.send(Order::Setup(client_id)); }
    pub fn watch(&self, wanted: Wanted) { self.send(Order::Watch(wanted)); }
    pub fn track_changed(&self) { self.send(Order::TrackChanged); }
    pub fn playlists(&self, got: impl FnOnce(Result<Vec<Playlist>, String>) + Send + 'static) { self.send(Order::Playlists(Box::new(got))); }
    /// Address of the picture of one playlist.
    pub fn cover(&self, playlist: String, got: impl FnOnce(Result<Option<String>, String>) + Send + 'static) { self.send(Order::Cover(playlist, Box::new(got))); }
    pub fn devices(&self, got: impl FnOnce(Result<Vec<Device>, String>) + Send + 'static) { self.send(Order::Devices(Box::new(got))); }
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
    /// The track whose like was asked about, the answer, and when.
    known: Option<(String, bool, Instant)>,
    /// Spotify wants no requests until then.
    silent_until: Option<Instant>,
    /// Waits to be sent. The state already has it.
    volume: Option<Volume>,
    volume_read: Option<Instant>,
}

struct Volume { level: u8, due: Instant, waiting: Vec<Done> }

impl Worker {
    fn run(mut self, receiver: &Receiver<Order>, changed: &dyn Fn(&Snapshot)) {
        let mut wanted = Wanted::default();
        let mut next: Option<Instant> = None;
        let mut told = None;
        loop {
            if told.as_ref() != Some(&self.state) { changed(&self.state); told = Some(self.state.clone()); }
            if self.volume.as_ref().is_some_and(|volume| volume.due <= Instant::now()) { self.send_volume(); continue; }
            let order = match [next, self.volume.as_ref().map(|volume| volume.due)].into_iter().flatten().min() { Some(at) => receiver.recv_timeout(at.saturating_duration_since(Instant::now())), None => receiver.recv().map_err(|_| RecvTimeoutError::Disconnected) };
            match order {
                Ok(Order::Setup(client_id)) => {
                    self.client_id = client_id;
                    self.access = None;
                    self.known = None;
                    let signed = matches!(self.outside.token(), Ok(Some(_)));
                    self.state = Snapshot { phase: if signed && !self.client_id.is_empty() { Phase::Connected } else { Phase::Off }, ..Snapshot::default() };
                    if wanted.any() { next = Some(Instant::now()); }
                }
                Ok(Order::Watch(new)) => {
                    wanted = new;
                    next = new.any().then(Instant::now);
                    // An old answer must not stay on a screen that comes back later.
                    if !new.like { self.state.liked = None; self.known = None; }
                    if !new.queue { self.state.upcoming = None; }
                }
                Ok(Order::TrackChanged) => if wanted.any() {
                    // It belongs to the previous track.
                    self.state.liked = None;
                    next = Some(Instant::now() + AFTER_CHANGE);
                },
                Ok(Order::Devices(got)) => got(self.devices().map(|all| all.into_iter().map(|(device, _)| device).collect())),
                Ok(Order::Perform(SpotifyTask::Volume(adjust), done)) => self.change_volume(adjust, done),
                Ok(Order::Perform(task @ (SpotifyTask::Device(_) | SpotifyTask::Play(_)), done)) => {
                    done(self.perform(&task));
                    if wanted.any() { next = Some(Instant::now() + AFTER_CHANGE); }
                }
                Ok(Order::Playlists(got)) => got(self.playlists()),
                Ok(Order::Cover(playlist, got)) => got(self.cover(&playlist)),
                Ok(Order::Perform(task, done)) => done(self.perform(&task)),
                // It was the volume that had to be sent.
                Err(RecvTimeoutError::Timeout) if next.is_none_or(|at| at > Instant::now()) => {}
                Err(RecvTimeoutError::Timeout) => {
                    next = Some(Instant::now() + CHECK);
                    if self.state.phase == Phase::Connected { if let Err(error) = self.check(wanted) { eprintln!("[SPOTIFY] {error}"); } }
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
            self.state = Snapshot { phase: Phase::Refused, ..Snapshot::default() };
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
        if reply.status == 404 && path.starts_with("/me/player") { return Err((404, "Spotify nie gra teraz na żadnym urządzeniu.".into())); }
        Err((reply.status, format!("Spotify odrzucił polecenie: {detail}")))
    }

    fn playing(&mut self) -> Result<Option<Playing>, String> {
        let answer = self.call("GET", "/me/player", None).map_err(|(_, message)| message)?;
        // The answer is older than a volume that has not been sent yet.
        if self.volume.is_none() {
            self.state.device = device(&answer["device"]).map(|(device, _)| device);
            self.volume_read = Some(Instant::now());
        }
        let playlist = answer["context"]["uri"].as_str().and_then(|uri| uri.strip_prefix("spotify:playlist:")).map(String::from);
        self.state.playlist.clone_from(&playlist);
        // Podcasts and files from the disk cannot be liked.
        let Some(track) = answer["item"]["uri"].as_str().filter(|uri| uri.starts_with("spotify:track:")) else { return Ok(None) };
        Ok(Some(Playing { track: track.into(), playlist }))
    }

    fn is_liked(&mut self, track: &str) -> Result<bool, String> {
        let answer = self.call("GET", &format!("/me/library/contains?uris={}", encoded(track)), None).map_err(|(_, message)| message)?;
        Ok(answer[0] == true)
    }

    fn know(&mut self, track: String, liked: bool) { self.known = Some((track, liked, Instant::now())); self.state.liked = Some(liked); }

    fn check(&mut self, wanted: Wanted) -> Result<(), String> {
        let playing = self.playing()?;
        if wanted.queue { self.state.upcoming = if self.state.device.is_some() { self.upcoming()? } else { None }; }
        if !wanted.like { return Ok(()); }
        let Some(Playing { track, .. }) = playing else { self.known = None; self.state.liked = None; return Ok(()); };
        if let Some((_, liked, _)) = self.known.as_ref().filter(|(known, _, at)| *known == track && at.elapsed() < LIKE_AGAIN) { self.state.liked = Some(*liked); return Ok(()); }
        let liked = self.is_liked(&track)?;
        self.know(track, liked);
        Ok(())
    }

    fn upcoming(&mut self) -> Result<Option<Upcoming>, String> {
        let answer = self.call("GET", "/me/player/queue", None).map_err(|(_, message)| message)?;
        let track = &answer["queue"][0];
        let names = |list: &Value| list.as_array().into_iter().flatten().filter_map(|artist| artist["name"].as_str()).collect::<Vec<_>>().join(", ");
        // An episode has a show instead of artists.
        let artist = Some(names(&track["artists"])).filter(|text| !text.is_empty()).or_else(|| track["show"]["name"].as_str().map(String::from)).unwrap_or_default();
        Ok(track["name"].as_str().map(|title| Upcoming { title: title.into(), artist }))
    }

    fn cover(&mut self, playlist: &str) -> Result<Option<String>, String> {
        if playlist.is_empty() || !playlist.bytes().all(|byte| byte.is_ascii_alphanumeric()) { return Ok(None); }
        self.call("GET", &format!("/playlists/{playlist}/images"), None).map(|images| picture(&images)).map_err(|(_, message)| message)
    }

    /// Together with whether each of them takes commands.
    fn devices(&mut self) -> Result<Vec<(Device, bool)>, String> {
        let answer = self.call("GET", "/me/player/devices", None).map_err(|(_, message)| message)?;
        Ok(answer["devices"].as_array().into_iter().flatten().filter_map(device).collect())
    }

    fn move_to(&mut self, wanted: Option<&(String, String)>) -> Result<(), String> {
        let all = self.devices()?;
        let target = match wanted {
            Some((id, name)) => all.iter().find(|(device, _)| device.id == *id).or_else(|| all.iter().find(|(device, _)| device.name == *name))
                .ok_or_else(|| format!("Spotify nie widzi teraz urządzenia: {name}. Włącz na nim Spotify."))?,
            None => {
                let open: Vec<_> = all.iter().filter(|(_, open)| *open).collect();
                let now = self.state.device.as_ref().and_then(|now| open.iter().position(|(device, _)| device.id == now.id));
                *open.get(now.map_or(0, |at| (at + 1) % open.len())).ok_or("Spotify nie widzi teraz żadnego urządzenia. Włącz Spotify na jednym z nich.")?
            }
        };
        if !target.1 { return Err(format!("To urządzenie nie przyjmuje poleceń Spotify: {}", target.0.name)); }
        self.call("PUT", "/me/player", Some(json!({ "device_ids": [target.0.id] }))).map_err(|(_, message)| message)?;
        self.state.device = Some(target.0.clone());
        self.volume_read = Some(Instant::now());
        Ok(())
    }

    /// The new level is known at once, and Spotify gets it a moment later.
    fn change_volume(&mut self, adjust: Adjust, done: Done) {
        if self.volume.is_none() && self.volume_read.is_none_or(|at| at.elapsed() > VOLUME_VALID) { if let Err(message) = self.playing() { return done(Err(message)); } }
        let Some(device) = &mut self.state.device else { return done(Err("Spotify nie gra teraz na żadnym urządzeniu.".into())) };
        let Some(now) = device.volume else { return done(Err(format!("To urządzenie nie pozwala zmieniać głośności przez Spotify: {}", device.name))) };
        let level = match adjust { Adjust::By(points) => (i32::from(now) + points).clamp(0, 100) as u8, Adjust::To(level) => level.min(100) };
        device.volume = Some(level);
        self.volume_read = Some(Instant::now());
        let volume = self.volume.get_or_insert_with(|| Volume { level, due: Instant::now() + VOLUME_PAUSE, waiting: Vec::new() });
        volume.level = level;
        volume.waiting.push(done);
    }

    fn send_volume(&mut self) {
        let Some(Volume { level, waiting, .. }) = self.volume.take() else { return };
        let result = self.call("PUT", &format!("/me/player/volume?volume_percent={level}"), None).map(|_| ()).map_err(|(_, message)| message);
        // What the device really has is read again.
        if result.is_err() { self.volume_read = None; }
        for done in waiting { done(result.clone()); }
    }

    fn perform(&mut self, task: &SpotifyTask) -> Result<(), String> {
        let told = |(_, message)| message;
        if let SpotifyTask::Device(wanted) = task { return self.move_to(wanted.as_ref()); }
        if let SpotifyTask::Play(playlist) = task {
            let address = format!("spotify:playlist:{playlist}");
            return match self.call("PUT", "/me/player/play", Some(json!({ "context_uri": address }))) {
                Ok(_) => { self.state.playlist = Some(playlist.clone()); Ok(()) }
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
            SpotifyTask::Play(_) | SpotifyTask::Device(_) | SpotifyTask::Volume(_) => {}
        }
        Ok(())
    }

    fn playlists(&mut self) -> Result<Vec<Playlist>, String> {
        let mut found = Vec::new();
        for page in 0..PLAYLIST_PAGES {
            let answer = self.call("GET", &format!("/me/playlists?limit=50&offset={}", page * 50), None).map_err(|(_, message)| message)?;
            let items = answer["items"].as_array().cloned().unwrap_or_default();
            found.extend(items.iter().filter_map(|item| Some(Playlist { id: item["id"].as_str()?.into(), name: item["name"].as_str()?.into(), cover: picture(&item["images"]) })));
            if items.len() < 50 { break; }
        }
        Ok(found)
    }
}

/// The smallest picture that fills the screen of the dial. Some playlists have only one, without a size.
fn picture(images: &Value) -> Option<String> {
    let all = images.as_array()?;
    let large = all.iter().filter(|image| image["height"].as_u64().is_some_and(|height| height >= 240)).min_by_key(|image| image["height"].as_u64());
    large.or(all.first())?["url"].as_str().map(String::from)
}

/// A device, and whether it takes commands. Without an id nothing can be done with it.
fn device(answer: &Value) -> Option<(Device, bool)> {
    let volume = answer["volume_percent"].as_u64().filter(|_| answer["supports_volume"] != false).map(|level| level.min(100) as u8);
    Some((Device { id: answer["id"].as_str()?.into(), name: answer["name"].as_str()?.into(), volume }, answer["is_restricted"] != true))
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
                ("GET", "/me/player") if *self.silent.lock().unwrap() => Ok(Reply { status: 204, ..Reply::default() }),
                ("GET", "/me/player") => reply(200, json!({ "device": { "id": "d1", "name": "Komputer", "volume_percent": 40, "supports_volume": true }, "item": { "uri": "spotify:track:t1" }, "context": { "uri": "spotify:playlist:p1" } })),
                ("GET", "/me/player/queue") => reply(200, json!({ "queue": [{ "name": "Dalej", "artists": [{ "name": "A" }, { "name": "B" }] }, { "name": "Potem" }] })),
                ("GET", "/me/player/devices") => reply(200, json!({ "devices": [{ "id": "d1", "name": "Komputer", "volume_percent": 40 }, { "id": null, "name": "Stary" }, { "id": "d2", "name": "Zamknięty", "is_restricted": true }, { "id": "d3", "name": "Telefon", "volume_percent": 90, "supports_volume": false }] })),
                ("GET", "/me/library/contains?uris=spotify%3Atrack%3At1") => reply(200, json!([*self.liked.lock().unwrap()])),
                ("PUT", "/me/library?uris=spotify%3Atrack%3At1") => { *self.liked.lock().unwrap() = true; reply(200, json!({})) }
                ("DELETE", "/me/library?uris=spotify%3Atrack%3At1") => { *self.liked.lock().unwrap() = false; reply(200, json!({})) }
                ("GET", "/playlists/p7/images") => reply(200, json!([{ "url": "duzy", "height": 640 }, { "url": "sredni", "height": 300 }, { "url": "maly", "height": 60 }])),
                ("PUT", "/me/player/play") if body.contains("gra") => Ok(Reply { status: 204, ..Reply::default() }),
                ("PUT", "/me/player/play") => reply(404, json!({ "error": { "message": "No active device found" } })),
                ("GET", "/me/playlists?limit=50&offset=0") => reply(200, json!({ "items": (0..50).map(|at| json!({ "id": format!("p{at}"), "name": format!("Lista {at}") })).collect::<Vec<_>>() })),
                ("GET", _) => reply(200, json!({ "items": [{ "id": "last", "name": "Ostatnia", "images": [{ "url": "wlasny", "height": null }] }, null] })),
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
    fn covers_and_the_playlist_that_plays_are_known() {
        let (_, link, states) = start(Some("dobry"));
        let (sender, covers) = mpsc::channel();
        for id in ["p7", "a/b"] { let sender = sender.clone(); link.cover(id.into(), move |found| { let _ = sender.send(found); }); }
        let next = || covers.recv_timeout(Duration::from_secs(5)).unwrap();
        assert_eq!((next(), next()), (Ok(Some("sredni".into())), Ok(None)));
        let (sender, lists) = mpsc::channel();
        link.playlists(move |all| { let _ = sender.send(all); });
        let all = lists.recv_timeout(Duration::from_secs(5)).unwrap().unwrap();
        assert_eq!((all[0].cover.clone(), all.last().unwrap().cover.as_deref()), (None, Some("wlasny")));
        link.watch(Wanted { playlist: true, ..Wanted::default() });
        until(&states, |state| state.playlist.as_deref() == Some("p1"));
        assert_eq!(perform(&link, SpotifyTask::Play("gra".into())), Ok(()));
        until(&states, |state| state.playlist.as_deref() == Some("gra"));
    }

    #[test]
    fn a_like_is_switched_and_shown() {
        let (fake, link, states) = start(Some("dobry"));
        until(&states, |state| state.phase == Phase::Connected);
        assert!(fake.asked.lock().unwrap().is_empty(), "nothing is asked before it is needed");
        link.watch(Wanted { like: true, ..Wanted::default() });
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
    fn the_queue_and_the_device_are_known_only_when_needed() {
        let (fake, link, states) = start(Some("dobry"));
        link.watch(Wanted { queue: true, ..Wanted::default() });
        until(&states, |state| state.upcoming == Some(Upcoming { title: "Dalej".into(), artist: "A, B".into() }) && state.device.as_ref().is_some_and(|device| device.volume == Some(40)));
        assert!(!fake.asked.lock().unwrap().iter().any(|(path, _)| path.contains("library")), "nobody needs the like");
        link.watch(Wanted { device: true, ..Wanted::default() });
        until(&states, |state| state.upcoming.is_none());
    }

    #[test]
    fn the_music_moves_to_another_device() {
        let (fake, link, states) = start(Some("dobry"));
        // The id has changed, and the name has not.
        assert_eq!(perform(&link, SpotifyTask::Device(Some(("stary".into(), "Telefon".into())))), Ok(()));
        until(&states, |state| state.device.as_ref().is_some_and(|device| device.id == "d3" && device.volume.is_none()));
        assert_eq!(*fake.asked.lock().unwrap().last().unwrap(), ("PUT /me/player".to_string(), r#"{"device_ids":["d3"]}"#.to_string()));
        assert!(perform(&link, SpotifyTask::Volume(Adjust::To(5))).unwrap_err().contains("Telefon"));
        // The next one, without the closed one, after the last is the first.
        assert_eq!(perform(&link, SpotifyTask::Device(None)), Ok(()));
        until(&states, |state| state.device.as_ref().is_some_and(|device| device.id == "d1"));
        assert!(perform(&link, SpotifyTask::Device(Some(("d2".into(), "Zamknięty".into())))).unwrap_err().contains("nie przyjmuje"));
        assert!(perform(&link, SpotifyTask::Device(Some(("x".into(), "Salon".into())))).unwrap_err().contains("Salon"));
    }

    #[test]
    fn quick_movements_are_joined_into_one_volume() {
        let (fake, link, states) = start(Some("dobry"));
        let (sender, results) = mpsc::channel();
        for _ in 0..5 { let sender = sender.clone(); link.perform(SpotifyTask::Volume(Adjust::By(4)), move |result| { let _ = sender.send(result); }); }
        until(&states, |state| state.device.as_ref().is_some_and(|device| device.volume == Some(60)));
        for _ in 0..5 { assert_eq!(results.recv_timeout(Duration::from_secs(5)), Ok(Ok(()))); }
        let sent: Vec<_> = fake.asked.lock().unwrap().iter().filter(|(path, _)| path.contains("volume")).cloned().collect();
        assert_eq!(sent, [("PUT /me/player/volume?volume_percent=60".to_string(), String::new())]);
        *fake.silent.lock().unwrap() = true;
        assert!(perform(&link, SpotifyTask::Like).is_err());
        assert!(perform(&link, SpotifyTask::Volume(Adjust::To(5))).unwrap_err().contains("żadnym urządzeniu"));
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
