use crate::{encoded, renew, Outside};
use action_engine::{ChatMode, ClipLink, Switch, TwitchTask};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

const API: &str = "https://api.twitch.tv/helix";
const PANEL: &str = "https://dashboard.twitch.tv/stream-manager";
const CLIPS: &str = "https://clips.twitch.tv/";
/// How often the channel is checked while a screen shows something of it. Twitch counts the viewers about once a minute.
const CHECK: Duration = Duration::from_secs(30);
/// A clip is ready some seconds after it was asked for.
const CLIP_PAUSE: Duration = Duration::from_millis(1500);
const CLIP_TRIES: u8 = 20;
const SUGGESTIONS: usize = 20;

const SIGNED_OUT: &str = "Najpierw połącz Twitch w zakładce Integracje.";
const NOT_LIVE: &str = "Twitch pozwala na to tylko podczas transmisji na żywo.";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    #[default]
    Off,
    Connected,
    /// Twitch does not accept the stored sign-in any more.
    Refused,
}

/// `since` is in milliseconds from 1970.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Live { pub viewers: u64, pub since: i64 }

/// Of the chat. Nothing when they are unknown.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Modes { pub followers: Option<bool>, pub subscribers: Option<bool>, pub emotes: Option<bool>, pub slow: Option<bool>, pub shield: Option<bool> }

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Snapshot {
    pub phase: Phase,
    /// The name of the channel.
    pub name: Option<String>,
    /// Whether it is known if the channel is live.
    pub known: bool,
    pub live: Option<Live>,
    pub followers: Option<u64>,
    pub modes: Modes,
    pub title: Option<String>,
    pub category: Option<String>,
}

/// What the screens need to know. Without it nothing is asked.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct Wanted { pub live: bool, pub followers: bool, pub modes: bool, pub shield: bool, pub channel: bool }

impl Wanted { fn any(self) -> bool { self.live || self.followers || self.modes || self.shield || self.channel } }

type Done = Box<dyn FnOnce(Result<(), String>) + Send>;
type GotNames = Box<dyn FnOnce(Result<Vec<String>, String>) + Send>;
enum Order {
    /// Id of the app of the user. Also after signing in or out.
    Setup(String),
    Watch(Wanted),
    Categories(String, GotNames),
    Perform(TwitchTask, Done),
}

/// Works on its own thread, so that nothing waits for the internet.
pub struct TwitchLink { sender: Sender<Order> }

impl TwitchLink {
    pub fn start(outside: Arc<dyn Outside>, changed: impl Fn(&Snapshot) + Send + 'static) -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || Worker { outside, client_id: String::new(), access: None, me: None, state: Snapshot::default(), clip: None }.run(&receiver, &changed));
        Self { sender }
    }

    pub fn setup(&self, client_id: String) { self.send(Order::Setup(client_id)); }
    pub fn watch(&self, wanted: Wanted) { self.send(Order::Watch(wanted)); }
    /// Categories with this text in their names.
    pub fn categories(&self, text: String, got: impl FnOnce(Result<Vec<String>, String>) + Send + 'static) { self.send(Order::Categories(text, Box::new(got))); }
    pub fn perform(&self, task: TwitchTask, done: impl FnOnce(Result<(), String>) + Send + 'static) { self.send(Order::Perform(task, Box::new(done))); }

    fn send(&self, order: Order) { if self.sender.send(order).is_err() { eprintln!("[TWITCH-THREAD-GONE]"); } }
}

/// Twitch is still making it.
struct Clip { id: String, link: ClipLink, due: Instant, left: u8, done: Done }

struct Worker {
    outside: Arc<dyn Outside>,
    client_id: String,
    /// Works for about four hours.
    access: Option<(String, Instant)>,
    /// Id of the user, which is also the one of the channel.
    me: Option<String>,
    state: Snapshot,
    clip: Option<Clip>,
}

impl Worker {
    fn run(mut self, receiver: &Receiver<Order>, changed: &dyn Fn(&Snapshot)) {
        let mut wanted = Wanted::default();
        let mut next: Option<Instant> = None;
        let mut told = None;
        loop {
            if told.as_ref() != Some(&self.state) { changed(&self.state); told = Some(self.state.clone()); }
            if self.clip.as_ref().is_some_and(|clip| clip.due <= Instant::now()) { self.look_for_clip(); continue; }
            let order = match [next, self.clip.as_ref().map(|clip| clip.due)].into_iter().flatten().min() {
                Some(at) => receiver.recv_timeout(at.saturating_duration_since(Instant::now())),
                None => receiver.recv().map_err(|_| RecvTimeoutError::Disconnected),
            };
            match order {
                Ok(Order::Setup(client_id)) => {
                    self.client_id = client_id;
                    (self.access, self.me) = (None, None);
                    let signed = matches!(self.outside.token(), Ok(Some(_)));
                    self.state = Snapshot { phase: if signed && !self.client_id.is_empty() { Phase::Connected } else { Phase::Off }, ..Snapshot::default() };
                    // The window shows whose channel it is.
                    if self.state.phase == Phase::Connected { if let Err(error) = self.me() { eprintln!("[TWITCH] {error}"); } }
                    if wanted.any() { next = Some(Instant::now()); }
                }
                Ok(Order::Watch(new)) => { wanted = new; next = new.any().then(Instant::now); }
                Ok(Order::Categories(text, got)) => got(self.categories(&text)),
                Ok(Order::Perform(task, done)) => {
                    if let TwitchTask::Clip(link) = task { self.ask_for_clip(link, done); continue; }
                    done(self.perform(&task));
                }
                // It was the clip that had to be looked for.
                Err(RecvTimeoutError::Timeout) if next.is_none_or(|at| at > Instant::now()) => {}
                Err(RecvTimeoutError::Timeout) => {
                    next = Some(Instant::now() + CHECK);
                    if self.state.phase == Phase::Connected { if let Err(error) = self.check(wanted) { eprintln!("[TWITCH] {error}"); } }
                }
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    }

    fn sign(&mut self) -> Result<String, String> {
        if let Some((token, until)) = &self.access { if Instant::now() < *until { return Ok(token.clone()); } }
        if self.client_id.is_empty() { return Err(SIGNED_OUT.into()); }
        let stored = self.outside.token()?.ok_or(SIGNED_OUT)?;
        let (status, answer) = renew(&*self.outside, &self.client_id, &stored)?;
        let Some(token) = answer["access_token"].as_str() else {
            // A server in trouble says nothing about the sign-in.
            if !(400..500).contains(&status) || status == 429 { return Err(format!("Twitch nie odpowiada poprawnie (kod {status}). Spróbuj za chwilę.")); }
            self.state = Snapshot { phase: Phase::Refused, ..Snapshot::default() };
            return Err("Twitch nie przyjął zapisanego logowania. Połącz go ponownie w zakładce Integracje.".into());
        };
        // The previous one has just stopped working.
        if let Some(newer) = answer["refresh_token"].as_str() { self.outside.store_token(Some(newer))?; }
        let lasts = Duration::from_secs(answer["expires_in"].as_u64().unwrap_or(3600).saturating_sub(60));
        self.access = Some((token.into(), Instant::now() + lasts));
        self.state.phase = Phase::Connected;
        Ok(token.into())
    }

    /// The content of an answer that is not an error. A token that Twitch does not know any more is renewed once.
    fn call(&mut self, method: &str, path: &str, body: Option<&Value>) -> Result<Value, (u16, String)> {
        let text = body.map(Value::to_string).unwrap_or_default();
        for again in [true, false] {
            let token = self.sign().map_err(|message| (0, message))?;
            let mut headers = vec![format!("Authorization: Bearer {token}"), format!("Client-Id: {}", self.client_id)];
            if !text.is_empty() { headers.push("Content-Type: application/json".into()); }
            let reply = self.outside.send(method, &headers, &format!("{API}{path}"), &text).map_err(|message| (0, message))?;
            let content: Value = serde_json::from_str(&reply.body).unwrap_or_default();
            if reply.status < 300 { return Ok(content); }
            let detail = content["message"].as_str().filter(|text| !text.is_empty()).map_or_else(|| reply.status.to_string(), String::from);
            if detail.to_lowercase().contains("missing scope") { return Err((reply.status, "Twitch nie dał na to zgody. Połącz go ponownie w zakładce Integracje.".into())); }
            if reply.status == 401 && again { self.access = None; continue; }
            return Err((reply.status, format!("Twitch odrzucił polecenie: {detail}")));
        }
        Err((401, SIGNED_OUT.into()))
    }

    fn ask(&mut self, method: &str, path: &str, body: Option<&Value>) -> Result<Value, String> { self.call(method, path, body).map_err(|(_, message)| message) }

    /// For what works only while the channel is live.
    fn ask_live(&mut self, method: &str, path: &str, body: Option<&Value>) -> Result<Value, String> {
        self.call(method, path, body).map_err(|(status, message)| if status == 404 || message.to_lowercase().contains("live") { NOT_LIVE.into() } else { message })
    }

    fn me(&mut self) -> Result<String, String> {
        if let Some(me) = &self.me { return Ok(me.clone()); }
        let answer = self.ask("GET", "/users", None)?;
        let user = &answer["data"][0];
        let id = user["id"].as_str().filter(|id| !id.is_empty() && id.bytes().all(|byte| byte.is_ascii_digit())).ok_or("Twitch nie podał, czyj to kanał.")?.to_string();
        self.state.name = user["display_name"].as_str().or(user["login"].as_str()).map(String::from);
        self.me = Some(id.clone());
        Ok(id)
    }

    fn check(&mut self, wanted: Wanted) -> Result<(), String> {
        let id = self.me()?;
        if wanted.live {
            let answer = self.ask("GET", &format!("/streams?user_id={id}"), None)?;
            let stream = &answer["data"][0];
            self.state.live = stream["viewer_count"].as_u64().map(|viewers| Live { viewers, since: stream["started_at"].as_str().and_then(milliseconds).unwrap_or_default() });
            self.state.known = true;
        }
        if wanted.followers { self.state.followers = self.ask("GET", &format!("/channels/followers?broadcaster_id={id}&first=1"), None)?["total"].as_u64(); }
        if wanted.modes { let settings = self.settings(&id)?; self.know_modes(&settings); }
        if wanted.shield { self.state.modes.shield = self.ask("GET", &format!("/moderation/shield_mode?{}", both(&id)), None)?["data"][0]["is_active"].as_bool(); }
        if wanted.channel {
            let answer = self.ask("GET", &format!("/channels?broadcaster_id={id}"), None)?;
            self.state.title = answer["data"][0]["title"].as_str().map(String::from);
            self.state.category = answer["data"][0]["game_name"].as_str().map(String::from);
        }
        Ok(())
    }

    fn settings(&mut self, id: &str) -> Result<Value, String> { self.ask("GET", &format!("/chat/settings?{}", both(id)), None).map(|answer| answer["data"][0].clone()) }

    fn know_modes(&mut self, settings: &Value) {
        let modes = &mut self.state.modes;
        for (known, field) in [(&mut modes.followers, "follower_mode"), (&mut modes.subscribers, "subscriber_mode"), (&mut modes.emotes, "emote_mode"), (&mut modes.slow, "slow_mode")] { *known = settings[field].as_bool(); }
    }

    fn categories(&mut self, text: &str) -> Result<Vec<String>, String> {
        let answer = self.ask("GET", &format!("/search/categories?first={SUGGESTIONS}&query={}", encoded(text)), None)?;
        Ok(answer["data"].as_array().into_iter().flatten().filter_map(|category| category["name"].as_str().map(String::from)).collect())
    }

    fn say(&mut self, id: &str, text: &str) -> Result<(), String> {
        let answer = self.ask("POST", "/chat/messages", Some(&json!({ "broadcaster_id": id, "sender_id": id, "message": text })))?;
        // Twitch may take a message and still not show it.
        if answer["data"][0]["is_sent"] == false { return Err(format!("Czat nie przyjął wiadomości: {}", answer["data"][0]["drop_reason"]["message"].as_str().unwrap_or("?"))); }
        Ok(())
    }

    fn set_mode(&mut self, id: &str, mode: ChatMode, on: Switch) -> Result<(), String> {
        let wanted = |now: bool| match on { Switch::On => true, Switch::Off => false, Switch::Toggle => !now };
        if mode == ChatMode::Shield {
            let address = format!("/moderation/shield_mode?{}", both(id));
            let on = wanted(on == Switch::Toggle && self.ask("GET", &address, None)?["data"][0]["is_active"] == true);
            self.ask("PUT", &address, Some(&json!({ "is_active": on })))?;
            self.state.modes.shield = Some(on);
            return Ok(());
        }
        let (field, more) = match mode {
            ChatMode::Followers(minutes) => ("follower_mode", Some(("follower_mode_duration", minutes))),
            ChatMode::Slow(seconds) => ("slow_mode", Some(("slow_mode_wait_time", seconds))),
            ChatMode::Subscribers => ("subscriber_mode", None),
            ChatMode::Emotes | ChatMode::Shield => ("emote_mode", None),
        };
        let on = wanted(on == Switch::Toggle && self.settings(id)?[field] == true);
        let mut body = json!({ field: on });
        if let (true, Some((name, value))) = (on, more) { body[name] = value.into(); }
        let answer = self.ask("PATCH", &format!("/chat/settings?{}", both(id)), Some(&body))?;
        let mut settings = answer["data"][0].clone();
        settings[field] = on.into();
        self.know_modes(&settings);
        Ok(())
    }

    fn describe(&mut self, id: &str, title: &str, category: &str) -> Result<(), String> {
        let mut body = json!({});
        if !title.is_empty() { body["title"] = title.into(); }
        if !category.is_empty() {
            let answer = self.ask("GET", &format!("/games?name={}", encoded(category)), None)?;
            body["game_id"] = answer["data"][0]["id"].as_str().ok_or_else(|| format!("Twitch nie zna kategorii: {category}"))?.into();
        }
        self.ask("PATCH", &format!("/channels?broadcaster_id={id}"), Some(&body))?;
        if !title.is_empty() { self.state.title = Some(title.into()); }
        if !category.is_empty() { self.state.category = Some(category.into()); }
        Ok(())
    }

    fn perform(&mut self, task: &TwitchTask) -> Result<(), String> {
        // The panel opens also when nobody is signed in here.
        if *task == TwitchTask::Panel { return self.outside.open(PANEL); }
        let id = self.me()?;
        match task {
            TwitchTask::Say(text) => self.say(&id, text),
            TwitchTask::ClearChat => self.ask("DELETE", &format!("/moderation/chat?{}", both(&id)), None).map(|_| ()),
            TwitchTask::Mode { mode, on } => self.set_mode(&id, *mode, *on),
            TwitchTask::Advert(length) => self.ask_live("POST", "/channels/commercial", Some(&json!({ "broadcaster_id": id, "length": length }))).map(|_| ()),
            TwitchTask::Marker(text) => {
                let mut body = json!({ "user_id": id });
                if !text.is_empty() { body["description"] = text.as_str().into(); }
                self.ask_live("POST", "/streams/markers", Some(&body)).map(|_| ())
            }
            TwitchTask::Describe { title, category } => self.describe(&id, title, category),
            TwitchTask::Panel | TwitchTask::Clip(_) => Ok(()),
        }
    }

    fn ask_for_clip(&mut self, link: ClipLink, done: Done) {
        if self.clip.is_some() { return done(Err("Twitch robi jeszcze poprzedni klip.".into())); }
        let asked = self.me().and_then(|id| self.ask_live("POST", &format!("/clips?broadcaster_id={id}"), None));
        // Its id becomes a part of an address.
        let id = asked.and_then(|answer| answer["data"][0]["id"].as_str().filter(|id| !id.is_empty() && id.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')).map(String::from).ok_or_else(|| "Twitch nie zrobił klipu.".into()));
        match id { Ok(id) => self.clip = Some(Clip { id, link, due: Instant::now() + CLIP_PAUSE, left: CLIP_TRIES, done }), Err(message) => done(Err(message)) }
    }

    fn look_for_clip(&mut self) {
        let Some(mut clip) = self.clip.take() else { return };
        let there = self.ask("GET", &format!("/clips?id={}", clip.id), None).is_ok_and(|answer| answer["data"][0]["id"].is_string());
        clip.left -= 1;
        if !there {
            if clip.left == 0 { return (clip.done)(Err("Twitch nie skończył klipu.".into())); }
            clip.due = Instant::now() + CLIP_PAUSE;
            self.clip = Some(clip);
            return;
        }
        let address = format!("{CLIPS}{}", clip.id);
        (clip.done)(match clip.link {
            ClipLink::Copy => self.outside.copy(&address),
            ClipLink::Open => self.outside.open(&address),
            ClipLink::Say => self.me().and_then(|id| self.say(&id, &address)),
            ClipLink::Nothing => Ok(()),
        });
    }
}

/// The user moderates their own channel.
fn both(id: &str) -> String { format!("broadcaster_id={id}&moderator_id={id}") }

/// `2021-03-10T15:04:21Z` in milliseconds from 1970.
fn milliseconds(text: &str) -> Option<i64> {
    let number = |from: usize, to: usize| text.get(from..to)?.parse::<i64>().ok();
    let (year, month, day) = (number(0, 4)?, number(5, 7)?, number(8, 10)?);
    // Years that begin in March have the odd day at their end.
    let (year, month) = if month > 2 { (year, month - 3) } else { (year - 1, month + 9) };
    let days = 365 * year + year / 4 - year / 100 + year / 400 + (153 * month + 2) / 5 + day - 1 - 719_468;
    Some((((days * 24 + number(11, 13)?) * 60 + number(14, 16)?) * 60 + number(17, 19)?) * 1000)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Reply, TOKENS};
    use std::sync::Mutex;

    #[derive(Default)]
    struct Fake {
        stored: Mutex<Option<String>>,
        asked: Mutex<Vec<(String, String)>>,
        done: Mutex<Vec<String>>,
        /// How many times the access token was refused.
        refusals: Mutex<u8>,
        offline: Mutex<bool>,
        /// Answers without a clip before it is ready.
        making: Mutex<u8>,
    }

    impl Outside for Fake {
        fn send(&self, method: &str, headers: &[String], address: &str, body: &str) -> Result<Reply, String> {
            let reply = |status, body: Value| Ok(Reply { status, body: body.to_string() });
            if address == TOKENS {
                if body.contains("refresh_token=stary") { return reply(400, json!({ "message": "Invalid refresh token" })); }
                return reply(200, json!({ "access_token": "a", "expires_in": 14_000, "refresh_token": "nowszy" }));
            }
            assert_eq!(headers[..2], ["Authorization: Bearer a".to_string(), "Client-Id: klient".to_string()]);
            if *self.refusals.lock().unwrap() > 0 { *self.refusals.lock().unwrap() -= 1; return reply(401, json!({ "message": "Invalid OAuth token" })); }
            let path = address.strip_prefix(API).unwrap();
            self.asked.lock().unwrap().push((format!("{method} {path}"), body.into()));
            let offline = *self.offline.lock().unwrap();
            match (method, path) {
                ("GET", "/users") => reply(200, json!({ "data": [{ "id": "7", "login": "kanal", "display_name": "Kanał" }] })),
                ("GET", "/streams?user_id=7") if offline => reply(200, json!({ "data": [] })),
                ("GET", "/streams?user_id=7") => reply(200, json!({ "data": [{ "viewer_count": 42, "started_at": "2021-03-10T15:04:21Z" }] })),
                ("GET", "/channels/followers?broadcaster_id=7&first=1") => reply(200, json!({ "total": 1234, "data": [] })),
                ("GET", "/chat/settings?broadcaster_id=7&moderator_id=7") => reply(200, json!({ "data": [{ "follower_mode": true, "subscriber_mode": false, "emote_mode": false, "slow_mode": false }] })),
                ("GET", "/moderation/shield_mode?broadcaster_id=7&moderator_id=7") => reply(200, json!({ "data": [{ "is_active": false }] })),
                ("GET", "/channels?broadcaster_id=7") => reply(200, json!({ "data": [{ "title": "Stary", "game_name": "Chess" }] })),
                ("GET", "/games?name=Chess") => reply(200, json!({ "data": [{ "id": "743", "name": "Chess" }] })),
                ("GET", "/games?name=Brak") => reply(200, json!({ "data": [] })),
                ("GET", "/search/categories?first=20&query=che%20s") => reply(200, json!({ "data": [{ "name": "Chess" }, { "name": "Cheese" }] })),
                ("POST", "/clips?broadcaster_id=7" | "/streams/markers") if offline => reply(404, json!({ "message": "Clipping is not possible for an offline channel." })),
                ("POST", "/clips?broadcaster_id=7") => reply(202, json!({ "data": [{ "id": "Klip-1" }] })),
                ("GET", "/clips?id=Klip-1") => { let mut making = self.making.lock().unwrap(); if *making > 0 { *making -= 1; return reply(200, json!({ "data": [] })); } reply(200, json!({ "data": [{ "id": "Klip-1" }] })) }
                ("POST", "/chat/messages") if body.contains("zakazane") => reply(200, json!({ "data": [{ "is_sent": false, "drop_reason": { "message": "held" } }] })),
                ("POST", "/channels/commercial") => reply(401, json!({ "message": "Missing scope: channel:edit:commercial" })),
                _ => reply(200, json!({ "data": [{}] })),
            }
        }
        fn token(&self) -> Result<Option<String>, String> { Ok(self.stored.lock().unwrap().clone()) }
        fn store_token(&self, token: Option<&str>) -> Result<(), String> { *self.stored.lock().unwrap() = token.map(String::from); Ok(()) }
        fn open(&self, address: &str) -> Result<(), String> { self.done.lock().unwrap().push(format!("open {address}")); Ok(()) }
        fn copy(&self, text: &str) -> Result<(), String> { self.done.lock().unwrap().push(format!("copy {text}")); Ok(()) }
    }

    fn start(token: Option<&str>) -> (Arc<Fake>, TwitchLink, Receiver<Snapshot>) {
        let fake = Arc::new(Fake { stored: Mutex::new(token.map(String::from)), ..Fake::default() });
        let (sender, states) = mpsc::channel();
        let link = TwitchLink::start(fake.clone(), move |state| { let _ = sender.send(state.clone()); });
        link.setup("klient".into());
        (fake, link, states)
    }

    fn until(states: &Receiver<Snapshot>, wanted: impl Fn(&Snapshot) -> bool) { while !wanted(&states.recv_timeout(Duration::from_secs(5)).expect("the state did not come")) {} }

    /// What was sent last. The order of the fields means nothing.
    fn sent(fake: &Fake) -> (String, Value) { let (what, body) = fake.asked.lock().unwrap().last().cloned().unwrap(); (what, serde_json::from_str(&body).unwrap_or_default()) }

    fn perform(link: &TwitchLink, task: TwitchTask) -> Result<(), String> {
        let (sender, result) = mpsc::channel();
        link.perform(task, move |outcome| { let _ = sender.send(outcome); });
        result.recv_timeout(Duration::from_secs(8)).unwrap()
    }

    #[test]
    fn screens_get_only_what_they_show() {
        let (fake, link, states) = start(Some("dobry"));
        until(&states, |state| state.phase == Phase::Connected && state.name.as_deref() == Some("Kanał"));
        assert_eq!(fake.stored.lock().unwrap().as_deref(), Some("nowszy"));
        link.watch(Wanted { live: true, ..Wanted::default() });
        until(&states, |state| state.known && state.live == Some(Live { viewers: 42, since: 1_615_388_661_000 }));
        assert_eq!(fake.asked.lock().unwrap().len(), 2, "only the user and the stream");
        link.watch(Wanted { followers: true, modes: true, shield: true, channel: true, ..Wanted::default() });
        until(&states, |state| state.followers == Some(1234) && state.modes.followers == Some(true) && state.modes.shield == Some(false) && state.category.as_deref() == Some("Chess"));
        *fake.offline.lock().unwrap() = true;
        link.watch(Wanted { live: true, ..Wanted::default() });
        until(&states, |state| state.known && state.live.is_none());
    }

    #[test]
    fn the_chat_is_controlled() {
        let (fake, link, states) = start(Some("dobry"));
        let last = || sent(&fake);
        assert_eq!(perform(&link, TwitchTask::Say("Hi".into())), Ok(()));
        assert_eq!(last(), ("POST /chat/messages".into(), json!({ "broadcaster_id": "7", "message": "Hi", "sender_id": "7" })));
        assert!(perform(&link, TwitchTask::Say("zakazane".into())).unwrap_err().contains("held"));
        assert_eq!(perform(&link, TwitchTask::ClearChat), Ok(()));
        assert_eq!(last().0, "DELETE /moderation/chat?broadcaster_id=7&moderator_id=7");
        // It is on, so it goes off.
        assert_eq!(perform(&link, TwitchTask::Mode { mode: ChatMode::Followers(10), on: Switch::Toggle }), Ok(()));
        assert_eq!(last().1, json!({ "follower_mode": false }));
        until(&states, |state| state.modes.followers == Some(false));
        assert_eq!(perform(&link, TwitchTask::Mode { mode: ChatMode::Slow(30), on: Switch::On }), Ok(()));
        assert_eq!(last().1, json!({ "slow_mode": true, "slow_mode_wait_time": 30 }));
        assert_eq!(perform(&link, TwitchTask::Mode { mode: ChatMode::Shield, on: Switch::Toggle }), Ok(()));
        until(&states, |state| state.modes.shield == Some(true));
        assert!(perform(&link, TwitchTask::Advert(30)).unwrap_err().contains("ponownie"));
    }

    #[test]
    fn the_stream_gets_a_title_a_marker_and_a_clip() {
        let (fake, link, states) = start(Some("dobry"));
        assert_eq!(perform(&link, TwitchTask::Describe { title: "Nowy".into(), category: "Chess".into() }), Ok(()));
        assert_eq!(sent(&fake).1, json!({ "game_id": "743", "title": "Nowy" }));
        until(&states, |state| state.title.as_deref() == Some("Nowy"));
        assert!(perform(&link, TwitchTask::Describe { title: String::new(), category: "Brak".into() }).unwrap_err().contains("Brak"));
        assert_eq!(perform(&link, TwitchTask::Marker("Gol".into())), Ok(()));
        assert_eq!(sent(&fake).1, json!({ "description": "Gol", "user_id": "7" }));
        *fake.making.lock().unwrap() = 1;
        assert_eq!(perform(&link, TwitchTask::Clip(ClipLink::Copy)), Ok(()));
        assert_eq!(*fake.done.lock().unwrap(), ["copy https://clips.twitch.tv/Klip-1"]);
        *fake.offline.lock().unwrap() = true;
        assert_eq!(perform(&link, TwitchTask::Clip(ClipLink::Open)), Err(NOT_LIVE.into()));
        assert_eq!(perform(&link, TwitchTask::Marker(String::new())), Err(NOT_LIVE.into()));
        let (sender, names) = mpsc::channel();
        link.categories("che s".into(), move |found| { let _ = sender.send(found); });
        assert_eq!(names.recv_timeout(Duration::from_secs(5)).unwrap(), Ok(vec!["Chess".to_string(), "Cheese".to_string()]));
    }

    #[test]
    fn a_sign_in_that_ends_is_told() {
        let (_, link, states) = start(Some("stary"));
        until(&states, |state| state.phase == Phase::Refused);
        assert!(perform(&link, TwitchTask::ClearChat).unwrap_err().contains("ponownie"));
        let (fake, link, _states) = start(None);
        assert_eq!(perform(&link, TwitchTask::ClearChat), Err(SIGNED_OUT.into()));
        assert_eq!(perform(&link, TwitchTask::Panel), Ok(()));
        assert_eq!(*fake.done.lock().unwrap(), [format!("open {PANEL}")]);
        // A token that was taken back is renewed once.
        let (fake, link, _states) = start(Some("dobry"));
        assert_eq!(perform(&link, TwitchTask::ClearChat), Ok(()));
        *fake.refusals.lock().unwrap() = 1;
        assert_eq!(perform(&link, TwitchTask::ClearChat), Ok(()));
        *fake.refusals.lock().unwrap() = 2;
        assert!(perform(&link, TwitchTask::ClearChat).unwrap_err().contains("Invalid OAuth token"));
    }

    #[test]
    fn times_are_read() {
        assert_eq!([milliseconds("1970-01-01T00:00:00Z"), milliseconds("2024-02-29T12:00:00Z"), milliseconds("x")], [Some(0), Some(1_709_208_000_000), None]);
    }
}
