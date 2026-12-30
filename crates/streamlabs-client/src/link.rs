use crate::state::{set_level, Ask, Call, Phase, Snapshot, ALL, EVENTS};
use action_engine::{Adjust, StreamlabsTask};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::ErrorKind;
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender, TryRecvError};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tungstenite::{Message, WebSocket};

const RETRY: Duration = Duration::from_secs(3);
const CONNECT_LIMIT: Duration = Duration::from_millis(1500);
const ANSWER_LIMIT: Duration = Duration::from_secs(8);
/// How long a command may wait while the connection listens.
const LISTEN: Duration = Duration::from_millis(10);
/// The program does not tell about everything, for example about a moved volume slider. This also notices a dead connection.
const CHECK: Duration = Duration::from_secs(3);

const CLOSED: &str = "Streamlabs nie jest połączony. Uruchom Streamlabs Desktop i sprawdź, czy ma włączone zdalne sterowanie.";

#[derive(Clone, PartialEq, Eq)]
pub struct Address { pub host: String, pub port: u16, pub token: Option<String> }

type Done = Box<dyn FnOnce(Result<(), String>) + Send>;
enum Order { Connect(Option<Address>), Perform(StreamlabsTask, Done) }

/// Works on its own thread. Streamlabs may be closed, started later or restarted: the connection returns by itself.
pub struct StreamlabsLink { sender: Sender<Order> }

impl StreamlabsLink {
    /// `changed` gets the whole state after every change.
    pub fn start(changed: impl Fn(&Snapshot) + Send + 'static) -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || run(&receiver, &changed));
        Self { sender }
    }

    /// `None` turns the connection off. The same address connects again.
    pub fn connect(&self, address: Option<Address>) { self.send(Order::Connect(address)); }
    pub fn perform(&self, task: StreamlabsTask, done: impl FnOnce(Result<(), String>) + Send + 'static) { self.send(Order::Perform(task, Box::new(done))); }

    fn send(&self, order: Order) { if self.sender.send(order).is_err() { eprintln!("[STREAMLABS-THREAD-GONE]"); } }
}

/// Why a session has ended.
enum End { Phase(Phase), Reconfigured(Option<Address>), Gone }

fn run(receiver: &Receiver<Order>, changed: &dyn Fn(&Snapshot)) {
    let mut address: Option<Address> = None;
    let mut phase = Phase::Off;
    let mut told = None;
    loop {
        if let (Some(target), Phase::Waiting) = (&address, phase) {
            match open(target) {
                Ok(socket) => {
                    let end = Session::new(socket).run(receiver, changed);
                    // A session tells its own states, so the phase after it is news.
                    told = None;
                    match end {
                        End::Phase(next) => phase = next,
                        End::Reconfigured(next) => { phase = first_phase(next.as_ref()); address = next; continue; }
                        End::Gone => return,
                    }
                }
                Err(next) => phase = next,
            }
        }
        if told != Some(phase) { told = Some(phase); changed(&Snapshot { phase, ..Snapshot::default() }); }
        let until = Instant::now() + RETRY;
        loop {
            let order = if phase == Phase::Waiting { receiver.recv_timeout(until.saturating_duration_since(Instant::now())) } else { receiver.recv().map_err(|_| RecvTimeoutError::Disconnected) };
            match order {
                Ok(Order::Connect(next)) => { phase = first_phase(next.as_ref()); address = next; break; }
                Ok(Order::Perform(_, done)) => done(Err(match phase {
                    Phase::Off => "Połączenie ze Streamlabs jest wyłączone. Włącz je w zakładce Integracje.",
                    Phase::NeedsToken | Phase::WrongToken => "Streamlabs nie przyjął tokenu. Wklej go w zakładce Integracje.",
                    _ => CLOSED,
                }.into())),
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    }
}

fn first_phase(address: Option<&Address>) -> Phase { match address { None => Phase::Off, Some(Address { token: None, .. }) => Phase::NeedsToken, Some(_) => Phase::Waiting } }

type Socket = WebSocket<TcpStream>;

/// A closed program is the usual state and not worth a line in the log.
fn open(address: &Address) -> Result<Socket, Phase> {
    let targets = (address.host.as_str(), address.port).to_socket_addrs().map_err(|_| Phase::Waiting)?;
    let stream = targets.into_iter().find_map(|target| TcpStream::connect_timeout(&target, CONNECT_LIMIT).ok()).ok_or(Phase::Waiting)?;
    let ready = || { stream.set_nodelay(true)?; stream.set_read_timeout(Some(ANSWER_LIMIT))?; stream.set_write_timeout(Some(ANSWER_LIMIT)) };
    let failed = |error: String| { eprintln!("[STREAMLABS] {error}"); Phase::Waiting };
    ready().map_err(|error| failed(error.to_string()))?;
    let host = if address.host.contains(':') { format!("[{}]", address.host) } else { address.host.clone() };
    let (mut socket, _) = tungstenite::client(format!("ws://{host}:{}/api/websocket", address.port), stream).map_err(|error| failed(error.to_string()))?;
    write(&mut socket, 0, ("auth", "TcpServerService".into(), json!([address.token]))).map_err(|error| failed(error.to_string()))?;
    loop {
        match socket.read() {
            Ok(Message::Text(text)) => {
                let answer: Value = serde_json::from_str(&text).unwrap_or_default();
                if answer["id"] != 0 { continue; }
                if answer["result"] != true { return Err(Phase::WrongToken); }
                break;
            }
            Ok(Message::Close(_)) => return Err(Phase::Waiting),
            Ok(_) => {}
            Err(error) => return Err(failed(error.to_string())),
        }
    }
    socket.get_ref().set_read_timeout(Some(LISTEN)).map_err(|error| failed(error.to_string()))?;
    Ok(socket)
}

fn write(socket: &mut Socket, id: u64, (method, resource, arguments): Call) -> tungstenite::Result<()> {
    socket.send(Message::text(json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": { "resource": resource, "args": arguments } }).to_string()))
}

enum Pending { Event, Ask(Ask), Command(Done), Volume(String) }

/// A fader moves faster than the program answers, so only the last level waits.
struct Level { wanted: u8, sent: Option<u8> }

struct Session { socket: Socket, state: Snapshot, pending: HashMap<u64, (Pending, Instant)>, levels: HashMap<String, Level>, next_id: u64 }

impl Session {
    fn new(socket: Socket) -> Self { Self { socket, state: Snapshot { phase: Phase::Connected, ..Snapshot::default() }, pending: HashMap::new(), levels: HashMap::new(), next_id: 0 } }

    fn run(mut self, receiver: &Receiver<Order>, changed: &dyn Fn(&Snapshot)) -> End {
        let end = self.serve(receiver, changed);
        for (_, (pending, _)) in self.pending.drain() { if let Pending::Command(done) = pending { done(Err(CLOSED.into())); } }
        let _ = self.socket.close(None);
        let _ = self.socket.flush();
        end
    }

    fn serve(&mut self, receiver: &Receiver<Order>, changed: &dyn Fn(&Snapshot)) -> End {
        let lost = |error: tungstenite::Error| { eprintln!("[STREAMLABS] {error}"); End::Phase(Phase::Waiting) };
        let mut told = None;
        let mut next_check = Instant::now() + CHECK;
        for (event, resource) in EVENTS { if let Err(error) = self.call((event, resource.into(), json!([])), Pending::Event) { return lost(error); } }
        if let Err(error) = self.ask(&ALL) { return lost(error); }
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
                    Err(error) => eprintln!("[STREAMLABS] {error}"),
                },
                Ok(Message::Close(_)) => return End::Phase(Phase::Waiting),
                Ok(_) => {}
                // More may come at once, so the state is told only in a pause.
                Err(tungstenite::Error::Io(error)) if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {
                    if told.as_ref() != Some(&self.state) { changed(&self.state); told = Some(self.state.clone()); }
                }
                Err(error) => return lost(error),
            }
            let now = Instant::now();
            // The program may ask the user something before it goes live, so a command may wait longer than a question.
            if self.pending.values().any(|(pending, since)| matches!(pending, Pending::Ask(_)) && now.duration_since(*since) > ANSWER_LIMIT) { eprintln!("[STREAMLABS] no answer"); return End::Phase(Phase::Waiting); }
            if now >= next_check {
                next_check = now + CHECK;
                if let Err(error) = self.ask(&ALL) { return lost(error); }
            }
        }
    }

    fn call(&mut self, call: Call, pending: Pending) -> tungstenite::Result<()> {
        self.next_id += 1;
        write(&mut self.socket, self.next_id, call)?;
        self.pending.insert(self.next_id, (pending, Instant::now()));
        Ok(())
    }

    /// Skips what is already being asked about.
    fn ask(&mut self, asks: &[Ask]) -> tungstenite::Result<()> {
        for ask in asks {
            if self.pending.values().any(|(pending, _)| matches!(pending, Pending::Ask(known) if known == ask)) { continue; }
            self.call(ask.call(), Pending::Ask(*ask))?;
        }
        Ok(())
    }

    fn perform(&mut self, task: StreamlabsTask, done: Done) -> tungstenite::Result<()> {
        match self.state.command(&task) {
            Err(message) => { done(Err(message)); Ok(()) }
            Ok(Some(call)) => self.call(call, Pending::Command(done)),
            Ok(None) => {
                if let StreamlabsTask::Volume { source, adjust } = task {
                    if let Some(input) = self.state.inputs.iter_mut().find(|input| input.name == source) {
                        input.level = match adjust { Adjust::By(points) => (i32::from(input.level) + points).clamp(0, 100) as u8, Adjust::To(level) => level.min(100) };
                        let (id, wanted) = (input.id.clone(), input.level);
                        self.levels.entry(id.clone()).or_insert(Level { wanted, sent: None }).wanted = wanted;
                        self.send_level(id)?;
                    }
                }
                done(Ok(()));
                Ok(())
            }
        }
    }

    fn send_level(&mut self, id: String) -> tungstenite::Result<()> {
        let Some(level) = self.levels.get_mut(&id).filter(|level| level.sent.is_none()) else { return Ok(()) };
        level.sent = Some(level.wanted);
        let call = set_level(&id, level.wanted);
        self.call(call, Pending::Volume(id))
    }

    fn handle(&mut self, message: &Value) -> tungstenite::Result<()> {
        let result = &message["result"];
        if result["_type"] == "EVENT" {
            let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_millis() as i64);
            let asks = self.state.event(result["resourceId"].as_str().unwrap_or_default(), &result["data"], now);
            return self.ask(&asks);
        }
        let Some((pending, _)) = message["id"].as_u64().and_then(|id| self.pending.remove(&id)) else { return Ok(()) };
        let problem = message.get("error").map(|error| error["message"].as_str().unwrap_or("?").to_string());
        match (pending, problem) {
            (Pending::Ask(ask), None) => {
                self.state.answer(ask, result);
                // The answer may be older than a level that is on its way.
                if ask == Ask::Sounds { for input in &mut self.state.inputs { if let Some(level) = self.levels.get(&input.id) { input.level = level.wanted; } } }
            }
            // An older version may not have some of the events.
            (Pending::Event, Some(message)) => eprintln!("[STREAMLABS] {message}"),
            (Pending::Ask(ask), Some(message)) => eprintln!("[STREAMLABS] {ask:?}: {message}"),
            (Pending::Event, None) => {}
            (Pending::Command(done), problem) => done(problem.map_or(Ok(()), |message| Err(format!("Streamlabs nie wykonał polecenia: {message}")))),
            (Pending::Volume(id), _) => {
                let Some(level) = self.levels.get_mut(&id) else { return Ok(()) };
                if level.sent.take() == Some(level.wanted) { self.levels.remove(&id); } else { return self.send_level(id); }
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

    /// Speaks for Streamlabs: accepts the token, answers everything and remembers the calls as one text each.
    fn server() -> (Address, Receiver<String>, Sender<Value>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let (calls, seen) = mpsc::channel();
        let (events, to_send) = mpsc::channel::<Value>();
        thread::spawn(move || for stream in listener.incoming() {
            let Ok(mut socket) = tungstenite::accept(stream.unwrap()) else { continue };
            socket.get_ref().set_read_timeout(Some(Duration::from_millis(5))).unwrap();
            loop {
                for event in to_send.try_iter() { let _ = socket.send(Message::text(json!({ "jsonrpc": "2.0", "id": null, "result": event }).to_string())); }
                match socket.read() {
                    Ok(Message::Text(text)) => {
                        let message: Value = serde_json::from_str(&text).unwrap();
                        let (resource, method, arguments) = (message["params"]["resource"].as_str().unwrap(), message["method"].as_str().unwrap(), &message["params"]["args"]);
                        let _ = calls.send(format!("{resource}.{method}{arguments}"));
                        if method == "setDeflection" { thread::sleep(Duration::from_millis(30)); }
                        let result = match (resource, method) {
                            ("TcpServerService", "auth") if arguments[0] == "dobry" => json!(true),
                            ("StreamingService", "getModel") => json!({ "streamingStatus": "offline", "recordingStatus": "offline", "replayBufferStatus": "offline" }),
                            ("TransitionsService", "getModel") => json!({ "studioMode": true }),
                            ("ScenesService", "getScenes") => json!([{ "id": "s1", "name": "Gra", "nodes": [] }, { "id": "s2", "name": "Przerwa", "nodes": [] }]),
                            ("ScenesService", "activeSceneId") => json!("s1"),
                            ("AudioService", "getSources") => json!([{ "sourceId": "m", "name": "Mic", "muted": false, "fader": { "deflection": 0.5 } }]),
                            _ => json!({ "_type": "SUBSCRIPTION" }),
                        };
                        let refused = method == "auth" && result != true || method == "toggleRecording";
                        let answer = if refused { json!({ "jsonrpc": "2.0", "id": message["id"], "error": { "code": -32603, "message": "nie" } }) } else { json!({ "jsonrpc": "2.0", "id": message["id"], "result": result }) };
                        socket.send(Message::text(answer.to_string())).unwrap();
                    }
                    Err(tungstenite::Error::Io(error)) if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
                    Ok(Message::Close(_)) | Err(_) => break,
                    Ok(_) => {}
                }
            }
        });
        (Address { host: "127.0.0.1".into(), port, token: Some("dobry".into()) }, seen, events)
    }

    fn link() -> (StreamlabsLink, Receiver<Snapshot>) {
        let (sender, states) = mpsc::channel();
        (StreamlabsLink::start(move |state| { let _ = sender.send(state.clone()); }), states)
    }

    fn until(states: &Receiver<Snapshot>, wanted: impl Fn(&Snapshot) -> bool) {
        let end = Instant::now() + Duration::from_secs(8);
        while !wanted(&states.recv_timeout(end.saturating_duration_since(Instant::now())).expect("the state did not come")) {}
    }

    fn perform(link: &StreamlabsLink, task: StreamlabsTask) -> Result<(), String> {
        let (sender, result) = mpsc::channel();
        link.perform(task, move |outcome| { let _ = sender.send(outcome); });
        result.recv_timeout(Duration::from_secs(8)).unwrap()
    }

    #[test]
    fn reads_the_state_follows_events_and_sends_commands() {
        let (address, seen, events) = server();
        let (link, states) = link();
        assert!(perform(&link, StreamlabsTask::SaveReplay).unwrap_err().contains("wyłączone"));
        link.connect(Some(address));
        until(&states, |state| state.phase == Phase::Connected && state.scene.as_deref() == Some("Gra") && state.studio == Some(true) && state.inputs.len() == 1);
        events.send(json!({ "_type": "EVENT", "resourceId": "ScenesService.sceneSwitched", "data": { "id": "s2", "name": "Przerwa", "nodes": [] } })).unwrap();
        until(&states, |state| state.scene.as_deref() == Some("Przerwa"));
        assert_eq!(perform(&link, StreamlabsTask::Scene("Gra".into())), Ok(()));
        assert_eq!(perform(&link, StreamlabsTask::Transition), Ok(()));
        assert!(perform(&link, StreamlabsTask::Record(Switch::Toggle)).unwrap_err().contains("nie wykonał"));
        let calls: Vec<_> = seen.try_iter().collect();
        for wanted in [r#"ScenesService.makeSceneActive["s1"]"#, "TransitionsService.executeStudioModeTransition[]", "StreamingService.streamingStatusChange[]"] { assert!(calls.iter().any(|call| call == wanted), "{wanted}"); }
        link.connect(None);
        until(&states, |state| state.phase == Phase::Off && state.scenes.is_empty());
    }

    #[test]
    fn a_fast_fader_sends_only_the_last_levels() {
        let (address, seen, _events) = server();
        let (link, states) = link();
        link.connect(Some(address));
        until(&states, |state| !state.inputs.is_empty());
        for level in (0..=90).rev() { link.perform(StreamlabsTask::Volume { source: "Mic".into(), adjust: Adjust::To(level) }, |result| assert_eq!(result, Ok(()))); }
        perform(&link, StreamlabsTask::Volume { source: "Mic".into(), adjust: Adjust::By(40) }).unwrap();
        thread::sleep(Duration::from_millis(400));
        let sent: Vec<_> = seen.try_iter().filter(|call| call.contains("setDeflection")).collect();
        assert!(sent.len() < 30, "{}", sent.len());
        assert_eq!(sent.last().map(String::as_str), Some(r#"AudioSource["m"].setDeflection[0.4]"#));
    }

    #[test]
    fn the_token_is_needed() {
        let (address, ..) = server();
        let (link, states) = link();
        link.connect(Some(Address { token: None, ..address.clone() }));
        until(&states, |state| state.phase == Phase::NeedsToken);
        link.connect(Some(Address { token: Some("inny".into()), ..address.clone() }));
        until(&states, |state| state.phase == Phase::WrongToken);
        assert!(perform(&link, StreamlabsTask::SaveReplay).unwrap_err().contains("tokenu"));
        link.connect(Some(address));
        until(&states, |state| state.phase == Phase::Connected);
        let free = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        link.connect(Some(Address { host: "127.0.0.1".into(), port: free, token: Some("dobry".into()) }));
        until(&states, |state| state.phase == Phase::Waiting);
        assert!(perform(&link, StreamlabsTask::SaveReplay).unwrap_err().contains("nie jest połączony"));
    }
}
