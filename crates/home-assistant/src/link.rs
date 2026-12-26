use crate::state::{call, entities, level_call, Call, Entity, Followed, Phase, Snapshot};
use action_engine::{Adjust, HomeTask};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::ErrorKind;
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender, TryRecvError};
use std::thread;
use std::time::{Duration, Instant};
use tungstenite::http::Uri;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{HandshakeError, Message, WebSocket};

const RETRY: Duration = Duration::from_secs(5);
const CONNECT_LIMIT: Duration = Duration::from_secs(3);
/// A slow device may keep Home Assistant busy for a while.
const ANSWER_LIMIT: Duration = Duration::from_secs(15);
/// How long a command may wait while the connection listens.
const LISTEN: Duration = Duration::from_millis(20);
/// Notices a connection that is dead without being closed.
const PING: Duration = Duration::from_secs(20);
/// A device needs a moment to report its new level, and until then a turned knob counts from the wanted one.
const LEVEL_MEMORY: Duration = Duration::from_secs(3);

const CLOSED: &str = "Home Assistant nie jest połączony. Sprawdź, czy działa i czy adres jest poprawny.";

#[derive(Clone, PartialEq, Eq)]
pub struct Address { /** As the user has typed it. */ pub url: String, pub token: Option<String> }

type Done = Box<dyn FnOnce(Result<(), String>) + Send>;
enum Order {
    Connect(Option<Address>),
    /// Entities to follow.
    Follow(Vec<String>),
    /// Reads the list of all entities again.
    List,
    Perform(HomeTask, Done),
}

/// What the connection tells.
pub enum News<'a> { State(&'a Snapshot), Entities(&'a [Entity]) }

/// Works on its own thread. Home Assistant may be restarted or out of reach: the connection returns by itself.
pub struct HomeLink { sender: Sender<Order> }

impl HomeLink {
    pub fn start(changed: impl Fn(&Snapshot) + Send + 'static, listed: impl Fn(&[Entity]) + Send + 'static) -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || run(&receiver, &|news| match news { News::State(state) => changed(state), News::Entities(all) => listed(all) }));
        Self { sender }
    }

    /// `None` turns the connection off. The same address connects again.
    pub fn connect(&self, address: Option<Address>) { self.send(Order::Connect(address)); }
    pub fn follow(&self, entities: Vec<String>) { self.send(Order::Follow(entities)); }
    pub fn list(&self) { self.send(Order::List); }
    pub fn perform(&self, task: HomeTask, done: impl FnOnce(Result<(), String>) + Send + 'static) { self.send(Order::Perform(task, Box::new(done))); }

    fn send(&self, order: Order) { if self.sender.send(order).is_err() { eprintln!("[HOME-THREAD-GONE]"); } }
}

type Tell<'a> = &'a dyn Fn(News);

/// Why a session has ended.
enum End { Phase(Phase), Reconfigured(Option<Address>), Gone }

const fn phase_of(address: Option<&Address>) -> Phase { if address.is_some() { Phase::Waiting } else { Phase::Off } }

fn run(receiver: &Receiver<Order>, news: Tell) {
    let mut address: Option<Address> = None;
    let mut followed = Vec::new();
    let mut phase = Phase::Off;
    let mut told = None;
    loop {
        if let (Some(target), Phase::Waiting) = (&address, phase) {
            match open(target) {
                Ok(socket) => {
                    told = None;
                    match Session::new(socket).run(receiver, &mut followed, news) {
                        End::Phase(next) => phase = next,
                        End::Reconfigured(next) => { phase = phase_of(next.as_ref()); address = next; continue; }
                        End::Gone => return,
                    }
                }
                Err(next) => phase = next,
            }
        }
        if told != Some(phase) { told = Some(phase); news(News::State(&Snapshot { phase, ..Snapshot::default() })); }
        let until = Instant::now() + RETRY;
        loop {
            let order = if phase == Phase::Waiting { receiver.recv_timeout(until.saturating_duration_since(Instant::now())) } else { receiver.recv().map_err(|_| RecvTimeoutError::Disconnected) };
            match order {
                Ok(Order::Connect(next)) => { phase = phase_of(next.as_ref()); address = next; break; }
                Ok(Order::Follow(entities)) => followed = entities,
                Ok(Order::List) => {}
                Ok(Order::Perform(_, done)) => done(Err(match phase {
                    Phase::Off => "Połączenie z Home Assistant jest wyłączone. Włącz je w zakładce Integracje.",
                    Phase::NeedsToken | Phase::WrongToken => "Home Assistant nie przyjął tokenu. Wklej go w zakładce Integracje.",
                    Phase::Certificate => "Certyfikat Home Assistant nie jest zaufany. Sprawdź adres w zakładce Integracje.",
                    _ => CLOSED,
                }.into())),
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    }
}

type Socket = WebSocket<MaybeTlsStream<TcpStream>>;

/// `http://homeassistant.local:8123/` becomes `ws://homeassistant.local:8123/api/websocket`.
fn socket_address(text: &str) -> Option<Uri> {
    let text = text.trim();
    let (scheme, rest) = match text.split_once("://") {
        Some(("https" | "wss", rest)) => ("wss", rest),
        Some(("http" | "ws", rest)) => ("ws", rest),
        Some(_) => return None,
        None => ("ws", text),
    };
    format!("{scheme}://{}/api/websocket", rest.trim_end_matches('/')).parse::<Uri>().ok().filter(|uri| uri.host().is_some_and(|host| !host.is_empty()))
}

fn open(address: &Address) -> Result<Socket, Phase> {
    let token = address.token.as_deref().ok_or(Phase::NeedsToken)?;
    let uri = socket_address(&address.url).ok_or(Phase::Unsupported)?;
    let secure = uri.scheme_str() == Some("wss");
    // Brackets of an IPv6 address belong only to a URL.
    let host = uri.host().unwrap_or_default().trim_matches(['[', ']']);
    let targets = (host, uri.port_u16().unwrap_or(if secure { 443 } else { 80 })).to_socket_addrs().map_err(|_| Phase::Waiting)?;
    let stream = targets.into_iter().find_map(|target| TcpStream::connect_timeout(&target, CONNECT_LIMIT).ok()).ok_or(Phase::Waiting)?;
    let ready = stream.set_nodelay(true).and_then(|()| stream.set_read_timeout(Some(CONNECT_LIMIT))).and_then(|()| stream.set_write_timeout(Some(CONNECT_LIMIT)));
    ready.map_err(|_| Phase::Waiting)?;
    let (mut socket, _) = tungstenite::client_tls(uri, stream).map_err(|error| match error {
        HandshakeError::Failure(tungstenite::Error::Tls(error)) => { eprintln!("[HOME] {error}"); Phase::Certificate }
        // Home Assistant answers so while it starts, and other servers when they do not know the path.
        HandshakeError::Failure(tungstenite::Error::Http(answer)) if answer.status().is_server_error() => Phase::Waiting,
        HandshakeError::Failure(tungstenite::Error::Io(_)) | HandshakeError::Interrupted(_) => Phase::Waiting,
        HandshakeError::Failure(error) => { eprintln!("[HOME] {error}"); Phase::Unsupported }
    })?;

    if read(&mut socket)?["type"] != "auth_required" { return Err(Phase::Unsupported); }
    write(&mut socket, &json!({ "type": "auth", "access_token": token })).map_err(|_| Phase::Waiting)?;
    match read(&mut socket)?["type"].as_str() {
        Some("auth_ok") => {}
        Some("auth_invalid") => return Err(Phase::WrongToken),
        _ => return Err(Phase::Unsupported),
    }
    let raw = match socket.get_ref() { MaybeTlsStream::Plain(stream) => Some(stream), MaybeTlsStream::NativeTls(stream) => Some(stream.get_ref()), _ => None };
    raw.and_then(|stream| stream.set_read_timeout(Some(LISTEN)).ok()).ok_or(Phase::Waiting)?;
    Ok(socket)
}

/// Only for signing in, where every message is an answer.
fn read(socket: &mut Socket) -> Result<Value, Phase> {
    loop {
        match socket.read() {
            Ok(Message::Text(text)) => return serde_json::from_str(&text).map_err(|_| Phase::Unsupported),
            Ok(Message::Close(_)) | Err(_) => return Err(Phase::Waiting),
            Ok(_) => {}
        }
    }
}

fn write(socket: &mut Socket, message: &Value) -> tungstenite::Result<()> { socket.send(Message::text(message.to_string())) }

enum Pending { List, Follow, Ping, Command(Done), Level(String) }

/// A fader moves faster than Home Assistant answers, so only the last level waits.
struct Level { wanted: u8, sent: Option<u8>, moved: Instant, done: Option<Done> }

struct Session {
    socket: Socket,
    followed: Followed,
    /// Id of the subscription whose events count. Late ones from the previous list do not.
    subscription: Option<u64>,
    pending: HashMap<u64, (Pending, Instant)>,
    levels: HashMap<String, Level>,
    next_id: u64,
    dirty: bool,
    unsupported: bool,
}

impl Session {
    fn new(socket: Socket) -> Self {
        Self { socket, followed: Followed::default(), subscription: None, pending: HashMap::new(), levels: HashMap::new(), next_id: 0, dirty: true, unsupported: false }
    }

    fn run(mut self, receiver: &Receiver<Order>, followed: &mut Vec<String>, news: Tell) -> End {
        let end = self.serve(receiver, followed, news).unwrap_or_else(|error| { eprintln!("[HOME] {error}"); End::Phase(Phase::Waiting) });
        let waiting = self.pending.drain().filter_map(|(_, (pending, _))| if let Pending::Command(done) = pending { Some(done) } else { None });
        for done in waiting.chain(self.levels.drain().filter_map(|(_, level)| level.done)) { done(Err(CLOSED.into())); }
        let _ = self.socket.close(None);
        let _ = self.socket.flush();
        end
    }

    fn serve(&mut self, receiver: &Receiver<Order>, followed: &mut Vec<String>, news: Tell) -> tungstenite::Result<End> {
        self.request(json!({ "type": "get_states" }), Pending::List)?;
        self.follow(followed)?;
        let mut next_ping = Instant::now() + PING;
        loop {
            loop {
                match receiver.try_recv() {
                    Ok(Order::Connect(address)) => return Ok(End::Reconfigured(address)),
                    Ok(Order::Follow(entities)) => if entities != *followed { *followed = entities; self.follow(followed)?; },
                    Ok(Order::List) => self.request(json!({ "type": "get_states" }), Pending::List)?,
                    Ok(Order::Perform(task, done)) => self.perform(task, done)?,
                    Err(TryRecvError::Empty) => break,
                    Err(TryRecvError::Disconnected) => return Ok(End::Gone),
                }
            }
            match self.socket.read() {
                Ok(Message::Text(text)) => match serde_json::from_str::<Value>(&text) {
                    // Several messages may come in one list.
                    Ok(Value::Array(all)) => for message in &all { self.handle(message, news)?; },
                    Ok(message) => self.handle(&message, news)?,
                    Err(error) => eprintln!("[HOME] {error}"),
                },
                Ok(Message::Close(_)) => return Ok(End::Phase(Phase::Waiting)),
                Ok(_) => {}
                // More may come at once, so the state is told only in a pause.
                Err(tungstenite::Error::Io(error)) if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => if self.dirty {
                    self.dirty = false;
                    news(News::State(&Snapshot { phase: Phase::Connected, devices: self.followed.devices() }));
                },
                Err(error) => return Err(error),
            }
            if self.unsupported { return Ok(End::Phase(Phase::Unsupported)); }
            let now = Instant::now();
            if self.pending.values().any(|(pending, since)| matches!(pending, Pending::Ping) && now.duration_since(*since) > ANSWER_LIMIT) { eprintln!("[HOME] no answer"); return Ok(End::Phase(Phase::Waiting)); }
            self.give_up(now);
            self.levels.retain(|_, level| level.sent.is_some() || now.duration_since(level.moved) < LEVEL_MEMORY);
            if now >= next_ping { next_ping = now + PING; self.request(json!({ "type": "ping" }), Pending::Ping)?; }
        }
    }

    /// Some scripts answer only at their end, so a command that takes long has not failed.
    fn give_up(&mut self, now: Instant) {
        let late: Vec<u64> = self.pending.iter().filter(|(_, (pending, since))| matches!(pending, Pending::Command(_) | Pending::Level(_)) && now.duration_since(*since) > ANSWER_LIMIT).map(|(id, _)| *id).collect();
        for id in late {
            match self.pending.remove(&id) {
                Some((Pending::Command(done), _)) => done(Ok(())),
                Some((Pending::Level(entity), _)) => { self.levels.remove(&entity); }
                _ => {}
            }
        }
    }

    fn request(&mut self, mut message: Value, pending: Pending) -> tungstenite::Result<()> {
        self.next_id += 1;
        message["id"] = self.next_id.into();
        write(&mut self.socket, &message)?;
        self.pending.insert(self.next_id, (pending, Instant::now()));
        Ok(())
    }

    fn follow(&mut self, entities: &[String]) -> tungstenite::Result<()> {
        if let Some(old) = self.subscription.take() {
            self.next_id += 1;
            write(&mut self.socket, &json!({ "id": self.next_id, "type": "unsubscribe_events", "subscription": old }))?;
        }
        self.followed.clear();
        self.dirty = true;
        // An empty list would mean every entity.
        if entities.is_empty() { return Ok(()); }
        self.request(json!({ "type": "subscribe_entities", "entity_ids": entities }), Pending::Follow)?;
        self.subscription = Some(self.next_id);
        Ok(())
    }

    fn call(&mut self, (domain, service, data): Call, pending: Pending) -> tungstenite::Result<()> {
        self.request(json!({ "type": "call_service", "domain": domain, "service": service, "service_data": data }), pending)
    }

    fn perform(&mut self, task: HomeTask, done: Done) -> tungstenite::Result<()> {
        let HomeTask::Level { entity, adjust } = task else {
            return match call(&task) {
                Ok(Some(call)) => self.call(call, Pending::Command(done)),
                Ok(None) => Ok(()),
                Err(message) => { done(Err(message)); Ok(()) }
            };
        };
        let now = self.levels.get(&entity).map(|level| level.wanted).or_else(|| self.followed.devices().get(&entity).and_then(|device| device.level));
        let wanted = match (adjust, now) {
            (Adjust::To(level), _) => level.min(100),
            (Adjust::By(points), Some(now)) => (i32::from(now) + points).clamp(0, 100) as u8,
            (Adjust::By(_), None) => { done(Err(format!("Home Assistant nie podaje teraz poziomu tego urządzenia: {entity}"))); return Ok(()); }
        };
        if let Err(message) = level_call(&entity, wanted) { done(Err(message)); return Ok(()); }
        let level = self.levels.entry(entity.clone()).or_insert(Level { wanted, sent: None, moved: Instant::now(), done: None });
        (level.wanted, level.moved) = (wanted, Instant::now());
        if let Some(older) = level.done.replace(done) { older(Ok(())); }
        self.send_level(entity)
    }

    fn send_level(&mut self, entity: String) -> tungstenite::Result<()> {
        let Some(level) = self.levels.get_mut(&entity).filter(|level| level.sent.is_none()) else { return Ok(()) };
        level.sent = Some(level.wanted);
        match level_call(&entity, level.wanted) { Ok(call) => self.call(call, Pending::Level(entity)), Err(_) => Ok(()) }
    }

    fn handle(&mut self, message: &Value, news: Tell) -> tungstenite::Result<()> {
        let Some(id) = message["id"].as_u64() else { return Ok(()) };
        match message["type"].as_str() {
            Some("event") if self.subscription == Some(id) => { self.followed.event(&message["event"]); self.dirty = true; }
            Some("result") => return self.answer(id, message, news),
            Some("pong") => { self.pending.remove(&id); }
            _ => {}
        }
        Ok(())
    }

    fn answer(&mut self, id: u64, message: &Value, news: Tell) -> tungstenite::Result<()> {
        let Some((pending, _)) = self.pending.remove(&id) else { return Ok(()) };
        let refusal = (message["success"] != true).then(|| format!("Home Assistant odrzucił polecenie: {}", message["error"]["message"].as_str().unwrap_or("?")));
        match (pending, refusal) {
            (Pending::List, None) => news(News::Entities(&entities(&message["result"]))),
            // Versions before 2022.4 do not know the command.
            (Pending::Follow, Some(_)) if message["error"]["code"] == "unknown_command" => self.unsupported = true,
            (Pending::Command(done), refusal) => done(refusal.map_or(Ok(()), Err)),
            (Pending::Level(entity), refusal) => {
                let Some(level) = self.levels.get_mut(&entity) else { return Ok(()) };
                if let Some(message) = refusal { if let Some(done) = level.done.take() { done(Err(message)); } self.levels.remove(&entity); return Ok(()); }
                if level.sent.take() != Some(level.wanted) { return self.send_level(entity); }
                if let Some(done) = level.done.take() { done(Ok(())); }
            }
            (_, Some(message)) => eprintln!("[HOME] {message}"),
            _ => {}
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use action_engine::Switch;
    use std::net::TcpListener;

    #[test]
    fn addresses_may_be_typed_in_many_ways() {
        let of = |text: &str| socket_address(text).map(|uri| uri.to_string());
        assert_eq!(of("http://homeassistant.local:8123/").as_deref(), Some("ws://homeassistant.local:8123/api/websocket"));
        assert_eq!(of(" 192.168.1.5:8123 ").as_deref(), Some("ws://192.168.1.5:8123/api/websocket"));
        assert_eq!(of("https://dom.example.com/ha").as_deref(), Some("wss://dom.example.com/ha/api/websocket"));
        assert!(of("ftp://a").is_none() && of("").is_none() && of("http://").is_none());
    }

    /// Speaks for Home Assistant: checks the token, keeps one light and remembers the messages.
    fn server() -> (String, Receiver<Value>, Sender<Value>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let (messages, seen) = mpsc::channel();
        let (events, to_send) = mpsc::channel::<Value>();
        thread::spawn(move || for stream in listener.incoming() {
            let mut socket = tungstenite::accept(stream.unwrap()).unwrap();
            let write = |socket: &mut WebSocket<TcpStream>, value: Value| { let _ = socket.send(Message::text(value.to_string())); };
            write(&mut socket, json!({ "type": "auth_required", "ha_version": "2026.12.0" }));
            let Ok(Message::Text(text)) = socket.read() else { continue };
            let sign: Value = serde_json::from_str(&text).unwrap();
            if sign["access_token"] != "dobry" { write(&mut socket, json!({ "type": "auth_invalid", "message": "Invalid" })); while socket.read().is_ok() {} continue; }
            write(&mut socket, json!({ "type": "auth_ok" }));
            socket.get_ref().set_read_timeout(Some(Duration::from_millis(5))).unwrap();
            let mut subscription = Value::Null;
            loop {
                for event in to_send.try_iter() { write(&mut socket, json!({ "id": subscription, "type": "event", "event": event })); }
                match socket.read() {
                    Ok(Message::Text(text)) => {
                        let message: Value = serde_json::from_str(&text).unwrap();
                        let _ = messages.send(message.clone());
                        let id = &message["id"];
                        match message["type"].as_str().unwrap() {
                            "get_states" => write(&mut socket, json!({ "id": id, "type": "result", "success": true, "result": [{ "entity_id": "light.desk", "state": "on", "attributes": { "friendly_name": "Biurko" } }] })),
                            "subscribe_entities" => {
                                subscription = id.clone();
                                write(&mut socket, json!({ "id": id, "type": "result", "success": true, "result": null }));
                                write(&mut socket, json!({ "id": id, "type": "event", "event": { "a": { "light.desk": { "s": "on", "a": { "friendly_name": "Biurko", "brightness": 255 } } } } }));
                            }
                            "call_service" => {
                                thread::sleep(Duration::from_millis(30));
                                write(&mut socket, if message["service"] == "missing" { json!({ "id": id, "type": "result", "success": false, "error": { "code": "not_found", "message": "Service not found." } }) }
                                    else { json!({ "id": id, "type": "result", "success": true, "result": { "context": {} } }) });
                            }
                            _ => write(&mut socket, json!({ "id": id, "type": "pong" })),
                        }
                    }
                    Err(tungstenite::Error::Io(error)) if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
                    Ok(Message::Close(_)) | Err(_) => break,
                    Ok(_) => {}
                }
            }
        });
        (format!("http://127.0.0.1:{port}"), seen, events)
    }

    fn link() -> (HomeLink, Receiver<Snapshot>, Receiver<Vec<Entity>>) {
        let ((sender, states), (names, lists)) = (mpsc::channel(), mpsc::channel());
        (HomeLink::start(move |state| { let _ = sender.send(state.clone()); }, move |all| { let _ = names.send(all.to_vec()); }), states, lists)
    }

    fn until(states: &Receiver<Snapshot>, wanted: impl Fn(&Snapshot) -> bool) -> Snapshot {
        let end = Instant::now() + Duration::from_secs(8);
        loop {
            let state = states.recv_timeout(end.saturating_duration_since(Instant::now())).expect("the state did not come");
            if wanted(&state) { return state; }
        }
    }

    fn perform(link: &HomeLink, task: HomeTask) -> Result<(), String> {
        let (sender, result) = mpsc::channel();
        link.perform(task, move |outcome| { let _ = sender.send(outcome); });
        result.recv_timeout(Duration::from_secs(8)).unwrap()
    }
    fn address(url: &str, token: Option<&str>) -> Option<Address> { Some(Address { url: url.into(), token: token.map(String::from) }) }

    #[test]
    fn follows_the_chosen_entities_and_sends_commands() {
        let (url, seen, events) = server();
        let (link, states, lists) = link();
        assert!(perform(&link, HomeTask::Run("scene.a".into())).unwrap_err().contains("wyłączone"));
        link.follow(vec!["light.desk".into()]);
        link.connect(address(&url, Some("dobry")));
        assert_eq!(until(&states, |state| !state.devices.is_empty()).devices["light.desk"].level, Some(100));
        assert_eq!(lists.recv_timeout(Duration::from_secs(2)).unwrap(), [Entity { id: "light.desk".into(), name: "Biurko".into() }]);
        events.send(json!({ "c": { "light.desk": { "+": { "s": "off" } } } })).unwrap();
        until(&states, |state| state.devices.get("light.desk").is_some_and(|device| device.state == "off"));
        assert_eq!(perform(&link, HomeTask::Switch { entity: "light.desk".into(), on: Switch::Toggle }), Ok(()));
        let sent = seen.try_iter().find(|message| message["type"] == "call_service").unwrap();
        assert_eq!((&sent["domain"], &sent["service"], &sent["service_data"]["entity_id"]), (&json!("light"), &json!("toggle"), &json!("light.desk")));
        assert!(perform(&link, HomeTask::Service { domain: "light".into(), service: "missing".into(), data: String::new() }).unwrap_err().contains("Service not found."));
        // Nothing chosen must not mean everything.
        link.follow(Vec::new());
        until(&states, |state| state.phase == Phase::Connected && state.devices.is_empty());
        assert_eq!(perform(&link, HomeTask::Run("scene.a".into())), Ok(()));
        assert!(seen.try_iter().all(|message| message["type"] != "subscribe_entities"));
        link.connect(None);
        until(&states, |state| state.phase == Phase::Off);
    }

    #[test]
    fn a_fast_fader_sends_only_the_last_levels() {
        let (url, seen, _events) = server();
        let (link, states, _lists) = link();
        link.follow(vec!["light.desk".into()]);
        link.connect(address(&url, Some("dobry")));
        until(&states, |state| !state.devices.is_empty());
        for level in (10..=90).rev() { link.perform(HomeTask::Level { entity: "light.desk".into(), adjust: Adjust::To(level) }, |result| assert_eq!(result, Ok(()))); }
        assert_eq!(perform(&link, HomeTask::Level { entity: "light.desk".into(), adjust: Adjust::By(30) }), Ok(()));
        let sent: Vec<_> = seen.try_iter().filter(|message| message["type"] == "call_service").map(|message| message["service_data"]["brightness_pct"].as_u64().unwrap()).collect();
        assert!(sent.len() < 30, "{}", sent.len());
        assert_eq!(sent.last().copied(), Some(40));
        assert!(perform(&link, HomeTask::Level { entity: "fan.other".into(), adjust: Adjust::By(5) }).is_err());
    }

    #[test]
    fn a_wrong_token_is_not_tried_again() {
        let (url, ..) = server();
        let (link, states, _lists) = link();
        link.connect(address(&url, None));
        until(&states, |state| state.phase == Phase::NeedsToken);
        link.connect(address(&url, Some("zły")));
        until(&states, |state| state.phase == Phase::WrongToken);
        assert!(perform(&link, HomeTask::Run("scene.a".into())).unwrap_err().contains("tokenu"));
        // Home Assistant may block an address after too many of them.
        assert!(states.recv_timeout(RETRY + Duration::from_millis(500)).is_err());
        link.connect(address(&url, Some("dobry")));
        until(&states, |state| state.phase == Phase::Connected);
    }

    #[test]
    fn something_else_at_the_address_is_told() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        thread::spawn(move || for stream in listener.incoming() {
            use std::io::{Read, Write};
            let mut stream = stream.unwrap();
            let _ = stream.read(&mut [0; 2048]);
            let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
        });
        let (link, states, _lists) = link();
        link.connect(address(&format!("http://127.0.0.1:{port}"), Some("dobry")));
        until(&states, |state| state.phase == Phase::Unsupported);
    }
}
