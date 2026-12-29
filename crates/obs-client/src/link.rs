use crate::state::{all, multiplier_of, no_sound, refusal, Ask, Effect, Phase, Request, Snapshot, SHOT};
use action_engine::{Adjust, ObsTask};
use base64::prelude::{Engine as _, BASE64_STANDARD};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, VecDeque};
use std::io::ErrorKind;
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender, TryRecvError};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tungstenite::{Message, WebSocket};

const PROTOCOL: i64 = 1;
/// All kinds from the general ones to media, and the one about the studio mode, as the protocol numbers them. The others are not needed.
const EVENTS: u32 = 0x1ff | 1 << 10;
/// The code with which OBS closes the connection after a wrong password.
const AUTHENTICATION_FAILED: u16 = 4009;
/// OBS answers with it while it is starting or changing the scene collection.
const NOT_READY: i64 = 207;

const RETRY: Duration = Duration::from_secs(3);
const CONNECT_LIMIT: Duration = Duration::from_millis(1500);
const ANSWER_LIMIT: Duration = Duration::from_secs(5);
/// How long a command may wait while the connection listens.
const LISTEN: Duration = Duration::from_millis(10);
/// Keeps the times right and notices a connection that is dead without being closed.
const CHECK: Duration = Duration::from_secs(5);
/// Lost frames should be seen soon.
const CHECK_STATS: Duration = Duration::from_secs(2);
/// Many changes come together, for example when a scene is copied.
const RELOAD_PAUSE: Duration = Duration::from_millis(250);

const CLOSED: &str = "OBS nie jest połączony. Uruchom OBS i sprawdź, czy serwer WebSocket jest włączony.";

#[derive(Clone, PartialEq, Eq)]
pub struct Address { pub host: String, pub port: u16, pub password: Option<String> }

type Done = Box<dyn FnOnce(Result<(), String>) + Send>;
enum Order { Connect(Option<Address>), Perform(ObsTask, Done) }

/// Works on its own thread. OBS may be closed, started later or restarted: the connection returns by itself.
pub struct ObsLink { sender: Sender<Order> }

impl ObsLink {
    /// `changed` gets the whole state after every change.
    pub fn start(changed: impl Fn(&Snapshot) + Send + 'static) -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || run(&receiver, &changed));
        Self { sender }
    }

    /// `None` turns the connection off. The same address connects again.
    pub fn connect(&self, address: Option<Address>) { self.send(Order::Connect(address)); }

    pub fn perform(&self, task: ObsTask, done: impl FnOnce(Result<(), String>) + Send + 'static) { self.send(Order::Perform(task, Box::new(done))); }

    fn send(&self, order: Order) { if self.sender.send(order).is_err() { eprintln!("[OBS-THREAD-GONE]"); } }
}

/// Why a session has ended.
enum End { Phase(Phase), Reconfigured(Option<Address>), Gone }

fn run(receiver: &Receiver<Order>, changed: &dyn Fn(&Snapshot)) {
    let mut address: Option<Address> = None;
    let mut phase = Phase::Off;
    let mut told = None;
    let mut tell = |phase| if told != Some(phase) { told = Some(phase); changed(&Snapshot { phase, ..Snapshot::default() }) };
    loop {
        if let (Some(target), Phase::Waiting) = (&address, phase) {
            match open(target) {
                Ok(socket) => {
                    let end = Session::new(socket).run(receiver, changed);
                    told_again(&mut tell, &end);
                    match end {
                        End::Phase(next) => phase = next,
                        End::Reconfigured(next) => { phase = if next.is_some() { Phase::Waiting } else { Phase::Off }; address = next; continue; }
                        End::Gone => return,
                    }
                }
                Err(next) => phase = next,
            }
        }
        tell(phase);
        let until = Instant::now() + RETRY;
        loop {
            let order = if phase == Phase::Waiting { receiver.recv_timeout(until.saturating_duration_since(Instant::now())) } else { receiver.recv().map_err(|_| RecvTimeoutError::Disconnected) };
            match order {
                Ok(Order::Connect(next)) => { phase = if next.is_some() { Phase::Waiting } else { Phase::Off }; address = next; break; }
                Ok(Order::Perform(_, done)) => done(Err(match phase {
                    Phase::Off => "Połączenie z OBS jest wyłączone. Włącz je w zakładce Integracje.",
                    Phase::NeedsPassword | Phase::WrongPassword => "OBS nie przyjął hasła. Wpisz je w zakładce Integracje.",
                    _ => CLOSED,
                }.into())),
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    }
}

/// A session tells its own states, so the phase after it is always news.
fn told_again(tell: &mut impl FnMut(Phase), end: &End) {
    tell(Phase::Connected);
    if let End::Phase(phase) = end { tell(*phase); }
}

type Socket = WebSocket<TcpStream>;

fn open(address: &Address) -> Result<Socket, Phase> {
    connect(address).map_err(|error| match error {
        Failure::Known(phase) => phase,
        Failure::Other(message) => { eprintln!("[OBS] {message}"); Phase::Waiting }
        Failure::Closed => Phase::Waiting,
    })
}

enum Failure { Known(Phase), Closed, Other(String) }
fn other(error: impl std::fmt::Display) -> Failure { Failure::Other(error.to_string()) }

fn connect(address: &Address) -> Result<Socket, Failure> {
    let targets = (address.host.as_str(), address.port).to_socket_addrs().map_err(other)?;
    // A closed OBS is the usual state and not worth a line in the log.
    let stream = targets.into_iter().find_map(|target| TcpStream::connect_timeout(&target, CONNECT_LIMIT).ok()).ok_or(Failure::Closed)?;
    stream.set_nodelay(true).map_err(other)?;
    stream.set_read_timeout(Some(ANSWER_LIMIT)).map_err(other)?;
    stream.set_write_timeout(Some(ANSWER_LIMIT)).map_err(other)?;
    let host = if address.host.contains(':') { format!("[{}]", address.host) } else { address.host.clone() };
    let (mut socket, _) = tungstenite::client(format!("ws://{host}:{}", address.port), stream).map_err(other)?;

    let hello = read(&mut socket)?;
    if hello["op"] != 0 || hello["d"]["rpcVersion"].as_i64().unwrap_or(0) < PROTOCOL { return Err(Failure::Known(Phase::Unsupported)); }
    let mut identify = json!({ "rpcVersion": PROTOCOL, "eventSubscriptions": EVENTS });
    if let (Some(challenge), Some(salt)) = (hello["d"]["authentication"]["challenge"].as_str(), hello["d"]["authentication"]["salt"].as_str()) {
        let password = address.password.as_deref().ok_or(Failure::Known(Phase::NeedsPassword))?;
        identify["authentication"] = proof(password, salt, challenge).into();
    }
    write(&mut socket, 1, identify).map_err(other)?;
    if read(&mut socket)?["op"] != 2 { return Err(Failure::Known(Phase::Unsupported)); }
    socket.get_ref().set_read_timeout(Some(LISTEN)).map_err(other)?;
    Ok(socket)
}

/// The password itself is never sent.
fn proof(password: &str, salt: &str, challenge: &str) -> String {
    let hash = |text: String| BASE64_STANDARD.encode(Sha256::digest(text.as_bytes()));
    hash(hash(format!("{password}{salt}")) + challenge)
}

fn read(socket: &mut Socket) -> Result<Value, Failure> {
    loop {
        match socket.read() {
            Ok(Message::Text(text)) => return serde_json::from_str(&text).map_err(other),
            Ok(Message::Close(Some(frame))) if u16::from(frame.code) == AUTHENTICATION_FAILED => return Err(Failure::Known(Phase::WrongPassword)),
            Ok(Message::Close(_)) => return Err(Failure::Closed),
            Ok(_) => {}
            Err(error) => return Err(other(error)),
        }
    }
}

fn write(socket: &mut Socket, operation: u8, data: Value) -> tungstenite::Result<()> {
    socket.send(Message::text(json!({ "op": operation, "d": data }).to_string()))
}

enum Pending { Ask(Ask), Command { name: &'static str, next: VecDeque<Request>, done: Done }, Volume(String) }

/// A fader moves faster than OBS answers, so only the last level waits.
struct Level { wanted: u8, sent: Option<u8> }

/// Turns that follow each other faster are one movement.
const TURNING: Duration = Duration::from_secs(1);

struct Session {
    socket: Socket,
    state: Snapshot,
    pending: HashMap<String, (Pending, Instant)>,
    levels: HashMap<String, Level>,
    /// Where quick turning is heading, on air and in the preview, and when it was last turned. OBS tells about the change at any time after its answer.
    heading: [Option<(String, Instant)>; 2],
    next_id: u64,
    reload: Option<Instant>,
}

impl Session {
    fn new(socket: Socket) -> Self {
        Self { socket, state: Snapshot { phase: Phase::Connected, ..Snapshot::default() }, pending: HashMap::new(), levels: HashMap::new(), heading: [None, None], next_id: 0, reload: None }
    }

    fn run(mut self, receiver: &Receiver<Order>, changed: &dyn Fn(&Snapshot)) -> End {
        let end = self.serve(receiver, changed);
        for (_, (pending, _)) in self.pending.drain() { if let Pending::Command { done, .. } = pending { done(Err(CLOSED.into())); } }
        let _ = self.socket.close(None);
        let _ = self.socket.flush();
        end
    }

    fn serve(&mut self, receiver: &Receiver<Order>, changed: &dyn Fn(&Snapshot)) -> End {
        let lost = |error: tungstenite::Error| { eprintln!("[OBS] {error}"); End::Phase(Phase::Waiting) };
        let mut told = None;
        let (mut next_check, mut next_stats) = (Instant::now() + CHECK, Instant::now() + CHECK_STATS);
        if let Err(error) = self.ask(all()) { return lost(error); }
        loop {
            loop {
                match receiver.try_recv() {
                    Ok(Order::Connect(address)) => return End::Reconfigured(address),
                    Ok(Order::Perform(task, done)) => if let Err(error) = self.perform(task, done) { return lost(error); },
                    Err(TryRecvError::Empty) => break,
                    Err(TryRecvError::Disconnected) => return End::Gone,
                }
            }
            match self.socket.read() {
                Ok(Message::Text(text)) => match serde_json::from_str::<Value>(&text) {
                    Ok(message) => if let Err(error) = self.handle(&message) { return lost(error); },
                    Err(error) => eprintln!("[OBS] {error}"),
                },
                Ok(Message::Close(frame)) => {
                    let refused = frame.is_some_and(|frame| u16::from(frame.code) == AUTHENTICATION_FAILED);
                    return End::Phase(if refused { Phase::WrongPassword } else { Phase::Waiting });
                }
                Ok(_) => {}
                // More may come at once, so the state is told only in a pause.
                Err(tungstenite::Error::Io(error)) if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {
                    if told.as_ref() != Some(&self.state) { changed(&self.state); told = Some(self.state.clone()); }
                }
                Err(error) => return lost(error),
            }
            let now = Instant::now();
            if self.pending.values().any(|(_, since)| now.duration_since(*since) > ANSWER_LIMIT) { eprintln!("[OBS] no answer"); return End::Phase(Phase::Waiting); }
            let mut asks = Vec::new();
            if self.reload.is_some_and(|at| now >= at) { self.reload = None; asks = all(); }
            if now >= next_check { next_check = now + CHECK; asks.extend([Ask::Record, Ask::Replay]); asks.extend(self.state.media()); }
            if now >= next_stats { next_stats = now + CHECK_STATS; asks.extend([Ask::Stream, Ask::Stats]); }
            if let Err(error) = self.ask(asks) { return lost(error); }
        }
    }

    fn request(&mut self, name: &str, data: Value, pending: Pending) -> tungstenite::Result<()> {
        self.next_id += 1;
        let id = self.next_id.to_string();
        write(&mut self.socket, 6, json!({ "requestType": name, "requestId": id, "requestData": data }))?;
        self.pending.insert(id, (pending, Instant::now()));
        Ok(())
    }

    fn ask(&mut self, asks: Vec<Ask>) -> tungstenite::Result<()> {
        asks.into_iter().try_for_each(|ask| { let (name, data) = ask.request(); self.request(name, data, Pending::Ask(ask)) })
    }

    fn perform(&mut self, task: ObsTask, done: Done) -> tungstenite::Result<()> {
        let task = match task {
            ObsTask::Scenes { steps, preview } => {
                let heading = &mut self.heading[usize::from(preview)];
                let from = heading.as_ref().filter(|(_, turned)| turned.elapsed() < TURNING).map(|(name, _)| name.as_str());
                match self.state.scene_by(steps, preview, from) {
                    Ok(name) => { *heading = Some((name.clone(), Instant::now())); if preview { ObsTask::Preview(name) } else { ObsTask::Scene(name) } }
                    Err(message) => { done(Err(message)); return Ok(()); }
                }
            }
            task => { self.heading = [None, None]; task }
        };
        match self.state.commands(&task) {
            Err(message) => done(Err(message)),
            Ok(requests) if !requests.is_empty() => return self.next(requests.into(), done),
            Ok(_) => {
                if let ObsTask::Volume { input, adjust } = task {
                    let now = self.levels.get(&input).map(|level| level.wanted).or_else(|| self.state.input(&input).map(|input| input.level)).unwrap_or(0);
                    let wanted = match adjust { Adjust::By(points) => (i32::from(now) + points).clamp(0, 100) as u8, Adjust::To(level) => level.min(100) };
                    self.levels.entry(input.clone()).or_insert(Level { wanted, sent: None }).wanted = wanted;
                    self.send_level(input)?;
                }
                done(Ok(()));
            }
        }
        Ok(())
    }

    /// OBS answers several requests at once in any order, so the next one waits for the answer.
    fn next(&mut self, mut requests: VecDeque<Request>, done: Done) -> tungstenite::Result<()> {
        match requests.pop_front() {
            Some((name, data)) => self.request(name, data, Pending::Command { name, next: requests, done }),
            None => { done(Ok(())); Ok(()) }
        }
    }

    fn send_level(&mut self, input: String) -> tungstenite::Result<()> {
        let Some(level) = self.levels.get_mut(&input).filter(|level| level.sent.is_none()) else { return Ok(()) };
        level.sent = Some(level.wanted);
        let data = json!({ "inputName": input, "inputVolumeMul": multiplier_of(level.wanted) });
        self.request("SetInputVolume", data, Pending::Volume(input))
    }

    fn handle(&mut self, message: &Value) -> tungstenite::Result<()> {
        let data = &message["d"];
        match message["op"].as_i64() {
            Some(5) => match self.state.event(data["eventType"].as_str().unwrap_or_default(), &data["eventData"]) {
                Effect::Ask(asks) => self.ask(asks),
                Effect::Reload => { self.reload = Some(Instant::now() + RELOAD_PAUSE); Ok(()) }
                Effect::Clear => { self.reload = None; self.levels.clear(); Ok(()) }
            },
            Some(7) => self.answer(data),
            _ => Ok(()),
        }
    }

    fn answer(&mut self, data: &Value) -> tungstenite::Result<()> {
        let Some((pending, _)) = data["requestId"].as_str().and_then(|id| self.pending.remove(id)) else { return Ok(()) };
        let status = &data["requestStatus"];
        let worked = status["result"] == true;
        match pending {
            Pending::Ask(ask) if worked => {
                let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_millis() as i64);
                let next = self.state.answer(&ask, &data["responseData"], now);
                return self.ask(next);
            }
            Pending::Ask(ask) => {
                if status["code"] == NOT_READY { self.reload = Some(Instant::now() + Duration::from_secs(1)); }
                // It is turned off in the settings of OBS.
                else if ask == Ask::Replay { self.state.replay = None; }
                else if let Ask::Filters(source) = &ask { self.state.no_filters(source); }
                // Most sources have no sound, and OBS answers so.
                else if !matches!(ask, Ask::Mute(_) | Ask::Volume(_) | Ask::Media(_)) { eprintln!("[OBS] {ask:?}: {status}"); }
            }
            Pending::Command { name, mut next, done } => {
                if !worked {
                    self.heading = [None, None];
                    done(Err(refusal(name).map_or_else(|| format!("OBS nie wykonał polecenia: {}", status["comment"].as_str().map_or_else(|| status["code"].to_string(), String::from)), String::from)));
                    return Ok(());
                }
                if let (Some(folder), Some((SHOT, shot))) = (data["responseData"]["recordDirectory"].as_str(), next.front_mut()) {
                    shot["imageFilePath"] = format!("{}/{}", folder.trim_end_matches(['/', '\\']), shot["imageFilePath"].as_str().unwrap_or_default()).into();
                }
                return self.next(next, done);
            }
            Pending::Volume(input) => {
                if !worked { eprintln!("[OBS] {}", no_sound(&input)); self.levels.remove(&input); return Ok(()); }
                let Some(level) = self.levels.get_mut(&input) else { return Ok(()) };
                if level.sent.take() == Some(level.wanted) { self.levels.remove(&input); } else { return self.send_level(input); }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use action_engine::Switch;
    use std::net::TcpListener;

    /// The example from the documentation of the protocol has no result, so this one was calculated separately.
    #[test]
    fn the_password_is_proved_and_not_sent() {
        let proof = proof("supersecretpassword", "lM1GncleQOaCu9lT1yeUZhFYnqhsLLP1G5lAGo3ixaI=", "+IxH4CnCiqpX1rM9scsNynZzbOe4KhDeYcTNS3PDaeY=");
        assert_eq!(proof, "1Ct943GAT+6YQUUX47Ia/ncufilbe6+oD6lY+5kaCu4=");
    }

    /// Speaks for OBS: accepts the password, answers everything and remembers the requests.
    fn server(expected: Option<&'static str>) -> (Address, Receiver<Value>, Sender<Value>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let (requests, seen) = mpsc::channel();
        let (events, to_send) = mpsc::channel::<Value>();
        thread::spawn(move || for stream in listener.incoming() {
            let mut socket = tungstenite::accept(stream.unwrap()).unwrap();
            let authentication = expected.map(|_| json!({ "challenge": "c", "salt": "s" }));
            write(&mut socket, 0, json!({ "rpcVersion": 1, "authentication": authentication })).unwrap();
            let Ok(identify) = read(&mut socket) else { continue };
            if expected.is_some_and(|password| identify["d"]["authentication"] != proof(password, "s", "c")) {
                let _ = socket.close(Some(tungstenite::protocol::CloseFrame { code: AUTHENTICATION_FAILED.into(), reason: "".into() }));
                let _ = socket.flush();
                while socket.read().is_ok() {}
                continue;
            }
            write(&mut socket, 2, json!({ "negotiatedRpcVersion": 1 })).unwrap();
            socket.get_ref().set_read_timeout(Some(Duration::from_millis(5))).unwrap();
            loop {
                for event in to_send.try_iter() { let _ = write(&mut socket, 5, event); }
                match socket.read() {
                    Ok(Message::Text(text)) => {
                        let message: Value = serde_json::from_str(&text).unwrap();
                        let name = message["d"]["requestType"].as_str().unwrap();
                        let data = match name {
                            "GetSceneList" => json!({ "currentProgramSceneName": "A", "scenes": [{ "sceneName": "A" }, { "sceneName": "B" }, { "sceneName": "C" }] }),
                            "GetRecordDirectory" => json!({ "recordDirectory": "D:/Filmy" }),
                            "GetInputList" => json!({ "inputs": [{ "inputName": "Mikrofon" }] }),
                            "GetInputMute" => json!({ "inputMuted": false }),
                            "GetInputVolume" => json!({ "inputVolumeMul": 1.0 }),
                            _ => json!({ "outputActive": false, "outputDuration": 0, "sceneItems": [] }),
                        };
                        if name.starts_with("Set") { thread::sleep(Duration::from_millis(30)); }
                        let status = if name == "StartStream" { json!({ "result": false, "code": 500, "comment": "zajęte" }) } else { json!({ "result": true, "code": 100 }) };
                        let answer = json!({ "requestType": name, "requestId": message["d"]["requestId"], "requestStatus": status, "responseData": data });
                        let _ = requests.send(message["d"].clone());
                        write(&mut socket, 7, answer).unwrap();
                    }
                    Err(tungstenite::Error::Io(error)) if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
                    Ok(Message::Close(_)) | Err(_) => break,
                    Ok(_) => {}
                }
            }
        });
        (Address { host: "127.0.0.1".into(), port, password: None }, seen, events)
    }

    fn link() -> (ObsLink, Receiver<Snapshot>) {
        let (sender, states) = mpsc::channel();
        (ObsLink::start(move |state| { let _ = sender.send(state.clone()); }), states)
    }

    fn until(states: &Receiver<Snapshot>, wanted: impl Fn(&Snapshot) -> bool) -> Snapshot {
        let end = Instant::now() + Duration::from_secs(8);
        loop {
            let state = states.recv_timeout(end.saturating_duration_since(Instant::now())).expect("the state did not come");
            if wanted(&state) { return state; }
        }
    }

    fn perform(link: &ObsLink, task: ObsTask) -> Result<(), String> {
        let (sender, result) = mpsc::channel();
        link.perform(task, move |outcome| { let _ = sender.send(outcome); });
        result.recv_timeout(Duration::from_secs(8)).unwrap()
    }

    #[test]
    fn reads_the_state_and_follows_events() {
        let (address, seen, events) = server(Some("hasło"));
        let (link, states) = link();
        assert!(perform(&link, ObsTask::Pause).unwrap_err().contains("wyłączone"));
        link.connect(Some(Address { password: Some("hasło".into()), ..address }));
        let state = until(&states, |state| state.inputs.first().is_some_and(|input| input.level == 100) && state.record.is_some());
        assert_eq!((state.phase, state.scene.as_deref()), (Phase::Connected, Some("A")));
        events.send(json!({ "eventType": "CurrentProgramSceneChanged", "eventData": { "sceneName": "B" } })).unwrap();
        until(&states, |state| state.scene.as_deref() == Some("B"));
        assert_eq!(perform(&link, ObsTask::Record(Switch::Toggle)), Ok(()));
        assert!(seen.try_iter().any(|request| request["requestType"] == "StartRecord"));
        assert!(perform(&link, ObsTask::Stream(Switch::On)).unwrap_err().contains("zajęte"));
        // The folder comes from the answer to the first request.
        assert_eq!(perform(&link, ObsTask::Shot { source: None, name: "x.png".into() }), Ok(()));
        assert!(seen.try_iter().any(|request| request["requestData"]["imageFilePath"] == "D:/Filmy/x.png" && request["requestData"]["sourceName"] == "B"));
        link.connect(None);
        until(&states, |state| state.phase == Phase::Off && state.scenes.is_empty());
    }

    #[test]
    fn turning_goes_on_before_obs_tells_about_the_change() {
        let (address, seen, _events) = server(None);
        let (link, states) = link();
        link.connect(Some(address));
        until(&states, |state| state.scenes.len() == 3 && state.scene.is_some());
        for _ in 0..3 { perform(&link, ObsTask::Scenes { steps: 1, preview: false }).unwrap(); }
        let sent: Vec<_> = seen.try_iter().filter(|request| request["requestType"] == "SetCurrentProgramScene").map(|request| request["requestData"]["sceneName"].as_str().unwrap().to_string()).collect();
        assert_eq!(sent, ["C", "B", "A"]);
    }

    #[test]
    fn a_fast_fader_sends_only_the_last_levels() {
        let (address, seen, _events) = server(None);
        let (link, states) = link();
        link.connect(Some(address));
        until(&states, |state| !state.inputs.is_empty());
        for level in (0..=90).rev() { link.perform(ObsTask::Volume { input: "Mikrofon".into(), adjust: Adjust::To(level) }, |result| assert_eq!(result, Ok(()))); }
        perform(&link, ObsTask::Volume { input: "Mikrofon".into(), adjust: Adjust::By(40) }).unwrap();
        thread::sleep(Duration::from_millis(400));
        let sent: Vec<_> = seen.try_iter().filter(|request| request["requestType"] == "SetInputVolume").map(|request| request["requestData"]["inputVolumeMul"].as_f64().unwrap()).collect();
        assert!(sent.len() < 30, "{}", sent.len());
        assert_eq!(sent.last().copied(), Some(multiplier_of(40)));
    }

    #[test]
    fn a_wrong_password_is_not_tried_again() {
        let (address, ..) = server(Some("hasło"));
        let (link, states) = link();
        link.connect(Some(address.clone()));
        until(&states, |state| state.phase == Phase::NeedsPassword);
        link.connect(Some(Address { password: Some("inne".into()), ..address.clone() }));
        until(&states, |state| state.phase == Phase::WrongPassword);
        assert!(perform(&link, ObsTask::Pause).unwrap_err().contains("hasła"));
        assert!(states.recv_timeout(RETRY + Duration::from_millis(500)).is_err());
        link.connect(Some(Address { password: Some("hasło".into()), ..address }));
        until(&states, |state| state.phase == Phase::Connected);
    }

    #[test]
    fn obs_may_be_started_later() {
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let (link, states) = link();
        link.connect(Some(Address { host: "127.0.0.1".into(), port, password: None }));
        until(&states, |state| state.phase == Phase::Waiting);
        assert!(perform(&link, ObsTask::Scene("A".into())).unwrap_err().contains("nie jest połączony"));
    }
}
