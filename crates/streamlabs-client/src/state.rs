use action_engine::{StreamlabsTask, Switch};
use serde::Serialize;
use serde_json::{json, Value};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    /// The user has not turned the connection on.
    #[default]
    Off,
    /// Streamlabs is closed, or its remote control is turned off. The connection comes by itself later.
    Waiting,
    Connected,
    NeedsToken,
    WrongToken,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Source { #[serde(skip)] item: String, #[serde(skip)] source: String, pub name: String, pub visible: bool }

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Scene { #[serde(skip)] id: String, pub name: String, pub sources: Vec<Source> }

/// A source with sound. `level` is a percent of the way of its slider.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Input { #[serde(skip)] pub(crate) id: String, pub name: String, pub muted: bool, pub level: u8 }

/// `since` is in milliseconds from 1970, or 0 when it is unknown.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Output { pub active: bool, pub since: i64 }

/// What is known about Streamlabs now. Everything is empty without a connection.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Snapshot {
    pub phase: Phase,
    /// The active one.
    pub scene: Option<String>,
    pub scenes: Vec<Scene>,
    pub inputs: Vec<Input>,
    pub record: Option<Output>,
    pub stream: Option<Output>,
    pub replay: Option<bool>,
    pub studio: Option<bool>,
}

/// A question whose answer changes the state.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ask { Streaming, Transitions, Scenes, Active, Sounds }

pub const ALL: [Ask; 5] = [Ask::Streaming, Ask::Transitions, Ask::Scenes, Ask::Active, Ask::Sounds];
/// What the program tells about by itself.
pub const EVENTS: [(&str, &str); 13] = [
    ("streamingStatusChange", STREAMING), ("recordingStatusChange", STREAMING), ("replayBufferStatusChange", STREAMING),
    ("sceneSwitched", SCENES), ("sceneAdded", SCENES), ("sceneRemoved", SCENES), ("itemAdded", SCENES), ("itemRemoved", SCENES), ("itemUpdated", SCENES),
    ("sourceAdded", SOURCES), ("sourceRemoved", SOURCES), ("sourceUpdated", SOURCES), ("studioModeChanged", TRANSITIONS),
];

const STREAMING: &str = "StreamingService";
const SCENES: &str = "ScenesService";
const SOURCES: &str = "SourcesService";
const TRANSITIONS: &str = "TransitionsService";
const AUDIO: &str = "AudioService";

/// Name of the method, what it belongs to, and its arguments.
pub type Call = (&'static str, String, Value);

impl Ask {
    pub fn call(self) -> Call {
        let (method, resource) = match self { Self::Streaming => ("getModel", STREAMING), Self::Transitions => ("getModel", TRANSITIONS), Self::Scenes => ("getScenes", SCENES), Self::Active => ("activeSceneId", SCENES), Self::Sounds => ("getSources", AUDIO) };
        (method, resource.into(), json!([]))
    }
}

/// An object with ids, for example `AudioSource["id"]`.
fn object(kind: &str, ids: &[&str]) -> String { format!("{kind}[{}]", ids.iter().map(|id| Value::from(*id).to_string()).collect::<Vec<_>>().join(",")) }

pub fn set_level(id: &str, level: u8) -> Call { ("setDeflection", object("AudioSource", &[id]), json!([f64::from(level) / 100.0])) }

fn text(value: &Value) -> Option<String> { value.as_str().map(String::from) }

fn scene(model: &Value) -> Option<Scene> {
    // Folders of sources have no source of their own.
    let sources = model["nodes"].as_array().into_iter().flatten().filter_map(|node| Some(Source { item: text(&node["sceneItemId"])?, source: text(&node["sourceId"])?, name: text(&node["name"])?, visible: node["visible"] != false })).collect();
    Some(Scene { id: text(&model["id"])?, name: text(&model["name"])?, sources })
}

fn streams(status: &str) -> bool { matches!(status, "live" | "starting" | "reconnecting") }
fn records(status: &str) -> bool { status == "recording" }
fn replays(status: &str) -> bool { matches!(status, "running" | "saving") }

/// `2021-03-10T15:04:21.000Z` in milliseconds from 1970. Another time zone is not expected, and then the time stays unknown.
fn milliseconds(text: &str) -> i64 {
    let number = |from: usize, to: usize| text.get(from..to)?.parse::<i64>().ok();
    let read = || {
        let (year, month, day) = (number(0, 4)?, number(5, 7)?, number(8, 10)?);
        // Years that begin in March have the odd day at their end.
        let (year, month) = if month > 2 { (year, month - 3) } else { (year - 1, month + 9) };
        let days = 365 * year + year / 4 - year / 100 + year / 400 + (153 * month + 2) / 5 + day - 1 - 719_468;
        Some((((days * 24 + number(11, 13)?) * 60 + number(14, 16)?) * 60 + number(17, 19)?) * 1000)
    };
    if text.ends_with('Z') { read().unwrap_or_default() } else { 0 }
}

impl Snapshot {
    pub fn input(&self, name: &str) -> Option<&Input> { self.inputs.iter().find(|input| input.name == name) }

    pub fn answer(&mut self, ask: Ask, data: &Value) {
        match ask {
            Ask::Streaming => {
                let output = |active: bool, time: &Value| Some(Output { active, since: if active { time.as_str().map_or(0, milliseconds) } else { 0 } });
                self.stream = output(streams(data["streamingStatus"].as_str().unwrap_or_default()), &data["streamingStatusTime"]);
                self.record = output(records(data["recordingStatus"].as_str().unwrap_or_default()), &data["recordingStatusTime"]);
                self.replay = Some(replays(data["replayBufferStatus"].as_str().unwrap_or_default()));
            }
            Ask::Transitions => self.studio = data["studioMode"].as_bool(),
            Ask::Scenes => {
                let active = self.active_id();
                self.scenes = data.as_array().into_iter().flatten().filter_map(scene).collect();
                if let Some(id) = active { self.activate(&id); }
            }
            Ask::Active => if let Some(id) = data.as_str() { self.activate(id); },
            Ask::Sounds => self.inputs = data.as_array().into_iter().flatten().filter_map(|source| Some(Input {
                id: text(&source["sourceId"])?, name: text(&source["name"])?, muted: source["muted"] == true,
                level: (source["fader"]["deflection"].as_f64().unwrap_or(1.0) * 100.0).round().clamp(0.0, 100.0) as u8,
            })).collect(),
        }
    }

    fn active_id(&self) -> Option<String> { let name = self.scene.as_ref()?; self.scenes.iter().find(|scene| scene.name == *name).map(|scene| scene.id.clone()) }
    fn activate(&mut self, id: &str) { self.scene = self.scenes.iter().find(|scene| scene.id == id).map(|scene| scene.name.clone()); }

    /// What has to be asked about after an event.
    pub fn event(&mut self, name: &str, data: &Value, now: i64) -> Vec<Ask> {
        let status = data.as_str().unwrap_or_default();
        let output = |old: Option<Output>, active: bool| Some(match old { Some(old) if old.active == active => old, _ => Output { active, since: if active { now } else { 0 } } });
        match name {
            "StreamingService.streamingStatusChange" => self.stream = output(self.stream, streams(status)),
            "StreamingService.recordingStatusChange" => self.record = output(self.record, records(status)),
            "StreamingService.replayBufferStatusChange" => self.replay = Some(replays(status)),
            "TransitionsService.studioModeChanged" => self.studio = data.as_bool(),
            "ScenesService.sceneSwitched" => {
                let Some(new) = scene(data) else { return vec![Ask::Active] };
                self.scene = Some(new.name.clone());
                match self.scenes.iter_mut().find(|scene| scene.id == new.id) { Some(old) => *old = new, None => self.scenes.push(new) }
            }
            "ScenesService.itemUpdated" => {
                let item = self.scenes.iter_mut().find(|scene| data["sceneId"] == scene.id.as_str()).and_then(|scene| scene.sources.iter_mut().find(|source| data["sceneItemId"] == source.item.as_str()));
                match (item, data["visible"].as_bool()) { (Some(item), Some(visible)) => item.visible = visible, _ => return vec![Ask::Scenes] }
            }
            "SourcesService.sourceUpdated" => if let Some(input) = self.inputs.iter_mut().find(|input| data["sourceId"] == input.id.as_str()) {
                if let Some(muted) = data["muted"].as_bool() { input.muted = muted; }
                if let Some(name) = text(&data["name"]) { input.name = name; }
            },
            _ if name.starts_with("ScenesService.") => return vec![Ask::Scenes, Ask::Active],
            _ if name.starts_with("SourcesService.") => return vec![Ask::Sounds],
            _ => {}
        }
        Vec::new()
    }

    /// Nothing when it is already as wanted. The volume is sent apart from these.
    pub fn command(&self, task: &StreamlabsTask) -> Result<Option<Call>, String> {
        let call = |method, resource: &str| Ok(Some((method, resource.to_string(), json!([]))));
        let changes = |wanted: Switch, now: bool| match wanted { Switch::Toggle => true, Switch::On => !now, Switch::Off => now };
        let sound = |name: &str| self.input(name).ok_or_else(|| format!("W Streamlabs nie ma źródła dźwięku: {name}"));
        let find = |name: &str| self.scenes.iter().find(|scene| scene.name == name).ok_or_else(|| format!("W Streamlabs nie ma sceny: {name}"));
        match task {
            StreamlabsTask::Record(on) => if changes(*on, self.record.is_some_and(|output| output.active)) { call("toggleRecording", STREAMING) } else { Ok(None) },
            StreamlabsTask::Stream(on) => if changes(*on, self.stream.is_some_and(|output| output.active)) { call("toggleStreaming", STREAMING) } else { Ok(None) },
            StreamlabsTask::Replay(on) => { let now = self.replay == Some(true); if changes(*on, now) { call(if now { "stopReplayBuffer" } else { "startReplayBuffer" }, STREAMING) } else { Ok(None) } }
            StreamlabsTask::SaveReplay if self.replay != Some(true) => Err("Najpierw włącz bufor powtórek w Streamlabs.".into()),
            StreamlabsTask::SaveReplay => call("saveReplay", STREAMING),
            StreamlabsTask::Studio(on) => { let now = self.studio == Some(true); if changes(*on, now) { call(if now { "disableStudioMode" } else { "enableStudioMode" }, TRANSITIONS) } else { Ok(None) } }
            StreamlabsTask::Transition if self.studio != Some(true) => Err("Najpierw włącz tryb studia w Streamlabs.".into()),
            StreamlabsTask::Transition => call("executeStudioModeTransition", TRANSITIONS),
            StreamlabsTask::Scene(name) => Ok(Some(("makeSceneActive", SCENES.into(), json!([find(name)?.id])))),
            StreamlabsTask::Source { scene, source, shown } => {
                let scene = find(scene)?;
                let item = scene.sources.iter().find(|item| item.name == *source).ok_or_else(|| format!("W tej scenie Streamlabs nie ma źródła: {source}"))?;
                Ok(changes(*shown, item.visible).then(|| ("setVisibility", object("SceneItem", &[&scene.id, &item.item, &item.source]), json!([!item.visible]))))
            }
            StreamlabsTask::Mute { source, muted } => { let input = sound(source)?; Ok(changes(*muted, input.muted).then(|| ("setMuted", object("AudioSource", &[&input.id]), json!([!input.muted])))) }
            StreamlabsTask::Volume { source, .. } => sound(source).map(|_| None),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn known() -> Snapshot {
        let mut state = Snapshot { phase: Phase::Connected, ..Snapshot::default() };
        state.answer(Ask::Streaming, &json!({ "streamingStatus": "offline", "recordingStatus": "recording", "recordingStatusTime": "2021-03-10T15:04:21.000Z", "replayBufferStatus": "running" }));
        state.answer(Ask::Transitions, &json!({ "studioMode": false }));
        state.answer(Ask::Scenes, &json!([{ "id": "s1", "name": "Gra", "nodes": [{ "sceneItemId": "i1", "sourceId": "c", "name": "Kamera", "visible": false }, { "id": "f", "name": "Folder", "sceneNodeType": "folder" }] }, { "id": "s\"2", "name": "Przerwa", "nodes": [] }]));
        state.answer(Ask::Active, &json!("s1"));
        state.answer(Ask::Sounds, &json!([{ "sourceId": "m", "name": "Mic", "muted": false, "fader": { "deflection": 0.5 } }]));
        state
    }

    #[test]
    fn the_state_is_read_and_followed() {
        let mut state = known();
        assert_eq!((state.record, state.stream, state.replay, state.scene.as_deref()), (Some(Output { active: true, since: 1_615_388_661_000 }), Some(Output::default()), Some(true), Some("Gra")));
        assert_eq!((state.scenes[0].sources.len(), state.inputs[0].level), (1, 50));
        state.event("StreamingService.streamingStatusChange", &json!("starting"), 10);
        state.event("StreamingService.streamingStatusChange", &json!("live"), 20);
        assert_eq!(state.stream, Some(Output { active: true, since: 10 }));
        state.event("StreamingService.recordingStatusChange", &json!("stopping"), 20);
        assert_eq!(state.record, Some(Output::default()));
        assert!(state.event("ScenesService.itemUpdated", &json!({ "sceneId": "s1", "sceneItemId": "i1", "visible": true }), 0).is_empty() && state.scenes[0].sources[0].visible);
        state.event("ScenesService.sceneSwitched", &json!({ "id": "s\"2", "name": "Przerwa", "nodes": [] }), 0);
        state.event("SourcesService.sourceUpdated", &json!({ "sourceId": "m", "muted": true }), 0);
        assert_eq!((state.scene.as_deref(), state.scenes.len(), state.inputs[0].muted), (Some("Przerwa"), 2, true));
        assert_eq!(state.event("ScenesService.sceneAdded", &json!({}), 0), [Ask::Scenes, Ask::Active]);
        assert_eq!(state.event("SourcesService.sourceAdded", &json!({}), 0), [Ask::Sounds]);
        // The scenes are read again and the active one stays.
        state.answer(Ask::Scenes, &json!([{ "id": "s\"2", "name": "Koniec", "nodes": [] }]));
        assert_eq!(state.scene.as_deref(), Some("Koniec"));
    }

    #[test]
    fn commands_follow_the_state() {
        let state = known();
        let call = |task| state.command(&task).map(|call| call.map(|(method, resource, arguments)| format!("{resource}.{method}{arguments}")));
        let some = |text: &str| Ok(Some(text.to_string()));
        assert_eq!(call(StreamlabsTask::Record(Switch::On)), Ok(None));
        assert_eq!(call(StreamlabsTask::Record(Switch::Off)), some("StreamingService.toggleRecording[]"));
        assert_eq!(call(StreamlabsTask::Stream(Switch::Toggle)), some("StreamingService.toggleStreaming[]"));
        assert_eq!(call(StreamlabsTask::Replay(Switch::Toggle)), some("StreamingService.stopReplayBuffer[]"));
        assert_eq!(call(StreamlabsTask::Studio(Switch::Toggle)), some("TransitionsService.enableStudioMode[]"));
        assert_eq!(call(StreamlabsTask::Scene("Przerwa".into())), some(r#"ScenesService.makeSceneActive["s\"2"]"#));
        assert_eq!(call(StreamlabsTask::Source { scene: "Gra".into(), source: "Kamera".into(), shown: Switch::Toggle }), some(r#"SceneItem["s1","i1","c"].setVisibility[true]"#));
        assert_eq!(call(StreamlabsTask::Source { scene: "Gra".into(), source: "Kamera".into(), shown: Switch::Off }), Ok(None));
        assert_eq!(call(StreamlabsTask::Mute { source: "Mic".into(), muted: Switch::Toggle }), some(r#"AudioSource["m"].setMuted[true]"#));
        assert!(call(StreamlabsTask::Transition).unwrap_err().contains("studia"));
        for task in [StreamlabsTask::Scene("x".into()), StreamlabsTask::Mute { source: "x".into(), muted: Switch::On }, StreamlabsTask::Source { scene: "Gra".into(), source: "x".into(), shown: Switch::On }] { assert!(call(task).is_err()); }
        assert_eq!(set_level("m", 30), ("setDeflection", r#"AudioSource["m"]"#.to_string(), json!([0.3])));
        assert_eq!([milliseconds("x"), milliseconds("2021-03-10T15:04:21+01:00")], [0, 0]);
    }
}
