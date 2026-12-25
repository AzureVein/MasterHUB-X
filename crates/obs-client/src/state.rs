use action_engine::{ObsTask, Switch};
use serde::Serialize;
use serde_json::{json, Value};

/// OBS does not send the time of an output exactly on the second, so smaller differences are not a change.
const TIME_DRIFT_MS: i64 = 1000;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Phase {
    /// The user has not turned the connection on.
    #[default]
    Off,
    /// OBS is closed, or its server is turned off. The connection comes by itself later.
    Waiting,
    Connected,
    NeedsPassword,
    WrongPassword,
    /// The server speaks another version of the protocol.
    Unsupported,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Source {
    #[serde(skip)]
    id: i64,
    pub name: String,
    pub visible: bool,
}

/// A scene, or a group of sources, which OBS handles in the same way.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Scene { pub name: String, pub group: bool, pub sources: Vec<Source> }

/// A source with sound. `level` is a percent.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Input { pub name: String, pub muted: bool, pub level: u8 }

/// Recording or streaming. Times are in milliseconds, `since` from 1970 on the clock of this computer.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Output { pub active: bool, pub paused: bool, pub since: i64, pub elapsed: i64 }

/// What is known about OBS now. Everything is empty without a connection.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub phase: Phase,
    /// The active one.
    pub scene: Option<String>,
    pub scenes: Vec<Scene>,
    pub inputs: Vec<Input>,
    pub record: Option<Output>,
    pub stream: Option<Output>,
    pub virtual_camera: Option<bool>,
    /// Nothing while it is turned off in the settings of OBS.
    pub replay: Option<bool>,
}

/// A question whose answer changes the state.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Ask { Scenes, Items { scene: String, group: bool }, Inputs, Mute(String), Volume(String), Record, Stream, Camera, Replay }

impl Ask {
    pub fn request(&self) -> (&'static str, Value) {
        match self {
            Self::Scenes => ("GetSceneList", json!({})),
            Self::Items { scene, group: false } => ("GetSceneItemList", json!({ "sceneName": scene })),
            Self::Items { scene, group: true } => ("GetGroupSceneItemList", json!({ "sceneName": scene })),
            Self::Inputs => ("GetInputList", json!({})),
            Self::Mute(input) => ("GetInputMute", json!({ "inputName": input })),
            Self::Volume(input) => ("GetInputVolume", json!({ "inputName": input })),
            Self::Record => ("GetRecordStatus", json!({})),
            Self::Stream => ("GetStreamStatus", json!({})),
            Self::Camera => ("GetVirtualCamStatus", json!({})),
            Self::Replay => ("GetReplayBufferStatus", json!({})),
        }
    }
}

/// Everything that can be asked about at the start.
pub fn all() -> Vec<Ask> { vec![Ask::Scenes, Ask::Inputs, Ask::Record, Ask::Stream, Ask::Camera, Ask::Replay] }

/// What an event means for the connection.
#[derive(Debug, PartialEq, Eq)]
pub enum Effect {
    Ask(Vec<Ask>),
    /// The list of scenes, sources or inputs is different now.
    Reload,
    /// OBS is replacing the whole scene collection, so the lists are not valid.
    Clear,
}

/// The curve of the volume slider: half of the way is about -18 dB, as for the ear.
pub fn percent_of(multiplier: f64) -> u8 { (multiplier.max(0.0).cbrt() * 100.0).round().min(100.0) as u8 }
pub fn multiplier_of(percent: u8) -> f64 { (f64::from(percent.min(100)) / 100.0).powi(3) }

fn text(data: &Value, name: &str) -> Option<String> { data[name].as_str().map(String::from) }

impl Snapshot {
    pub fn input(&self, name: &str) -> Option<&Input> { self.inputs.iter().find(|input| input.name == name) }

    pub fn answer(&mut self, ask: &Ask, data: &Value, now: i64) -> Vec<Ask> {
        match ask {
            Ask::Scenes => {
                self.scene = text(data, "currentProgramSceneName");
                // OBS lists them from the bottom.
                let names: Vec<_> = data["scenes"].as_array().into_iter().flatten().rev().filter_map(|scene| text(scene, "sceneName")).collect();
                let mut old = std::mem::take(&mut self.scenes);
                self.scenes = names.iter().map(|name| match old.iter().position(|scene| !scene.group && scene.name == *name) {
                    Some(at) => old.swap_remove(at),
                    None => Scene { name: name.clone(), group: false, sources: Vec::new() },
                }).collect();
                return names.into_iter().map(|scene| Ask::Items { scene, group: false }).collect();
            }
            Ask::Items { scene, group } => {
                let mut groups = Vec::new();
                let mut sources: Vec<_> = data["sceneItems"].as_array().into_iter().flatten().filter_map(|item| {
                    let name = text(item, "sourceName")?;
                    if item["isGroup"] == true { groups.push(name.clone()); }
                    Some(Source { id: item["sceneItemId"].as_i64()?, name, visible: item["sceneItemEnabled"].as_bool()? })
                }).collect();
                sources.reverse();
                match self.scenes.iter_mut().find(|item| item.name == *scene) {
                    Some(known) => known.sources = sources,
                    None if *group => self.scenes.push(Scene { name: scene.clone(), group: true, sources }),
                    None => {}
                }
                return groups.into_iter().map(|scene| Ask::Items { scene, group: true }).collect();
            }
            Ask::Inputs => {
                let names: Vec<_> = data["inputs"].as_array().into_iter().flatten().filter_map(|input| text(input, "inputName")).collect();
                self.inputs.retain(|input| names.contains(&input.name));
                // The volume is asked about only when there is an answer to this one, because many sources have no sound.
                return names.into_iter().map(Ask::Mute).collect();
            }
            Ask::Mute(name) => {
                let muted = data["inputMuted"] == true;
                match self.inputs.iter_mut().find(|input| input.name == *name) {
                    Some(input) => input.muted = muted,
                    None => {
                        self.inputs.push(Input { name: name.clone(), muted, level: 0 });
                        self.inputs.sort_by_key(|input| input.name.to_lowercase());
                    }
                }
                return vec![Ask::Volume(name.clone())];
            }
            Ask::Volume(name) => self.set_level(name, data),
            Ask::Record => update(&mut self.record, data, now),
            Ask::Stream => update(&mut self.stream, data, now),
            Ask::Camera => self.virtual_camera = data["outputActive"].as_bool(),
            Ask::Replay => self.replay = data["outputActive"].as_bool(),
        }
        Vec::new()
    }

    fn set_level(&mut self, name: &str, data: &Value) {
        let Some(multiplier) = data["inputVolumeMul"].as_f64() else { return };
        if let Some(input) = self.inputs.iter_mut().find(|input| input.name == name) { input.level = percent_of(multiplier); }
    }

    pub fn event(&mut self, kind: &str, data: &Value) -> Effect {
        match kind {
            "CurrentProgramSceneChanged" => self.scene = text(data, "sceneName"),
            "SceneItemEnableStateChanged" => {
                let source = self.scenes.iter_mut().find(|scene| data["sceneName"] == scene.name.as_str())
                    .and_then(|scene| scene.sources.iter_mut().find(|source| data["sceneItemId"] == source.id));
                if let (Some(source), Some(visible)) = (source, data["sceneItemEnabled"].as_bool()) { source.visible = visible; }
            }
            "InputMuteStateChanged" => {
                if let Some(input) = self.inputs.iter_mut().find(|input| data["inputName"] == input.name.as_str()) { input.muted = data["inputMuted"] == true; }
            }
            "InputVolumeChanged" => if let Some(name) = data["inputName"].as_str() { self.set_level(name, data) },
            // The event has no time, and a pause is reported in the same way.
            "RecordStateChanged" => return Effect::Ask(vec![Ask::Record]),
            "StreamStateChanged" => return Effect::Ask(vec![Ask::Stream]),
            "ReplayBufferStateChanged" => return Effect::Ask(vec![Ask::Replay]),
            "VirtualcamStateChanged" => return Effect::Ask(vec![Ask::Camera]),
            "CurrentSceneCollectionChanging" => { self.scene = None; self.scenes.clear(); self.inputs.clear(); return Effect::Clear; }
            "CurrentSceneCollectionChanged" | "SceneCreated" | "SceneRemoved" | "SceneNameChanged" | "SceneListChanged" | "InputCreated" | "InputRemoved" | "InputNameChanged"
            | "SceneItemCreated" | "SceneItemRemoved" | "SceneItemListReindexed" => return Effect::Reload,
            _ => {}
        }
        Effect::Ask(Vec::new())
    }

    /// The request that performs the task, or nothing when OBS is already in the wanted state. Volumes go another way.
    pub fn command(&self, task: &ObsTask) -> Result<Option<(&'static str, Value)>, String> {
        let output = |output: Option<Output>, wanted: Switch, names: [&'static str; 3]| {
            let active = output.ok_or("OBS nie podał jeszcze swojego stanu. Spróbuj za chwilę.")?.active;
            Ok(change(active, wanted).map(|on| (names[usize::from(on)], json!({}))))
        };
        match task {
            ObsTask::Record(wanted) => output(self.record, *wanted, ["StopRecord", "StartRecord", ""]),
            ObsTask::Stream(wanted) => output(self.stream, *wanted, ["StopStream", "StartStream", ""]),
            ObsTask::Camera(wanted) => output(self.virtual_camera.map(|active| Output { active, ..Output::default() }), *wanted, ["StopVirtualCam", "StartVirtualCam", ""]),
            ObsTask::Replay(wanted) => {
                let active = self.replay.ok_or(NO_REPLAY)?;
                Ok(change(active, *wanted).map(|on| (if on { "StartReplayBuffer" } else { "StopReplayBuffer" }, json!({}))))
            }
            ObsTask::SaveReplay => match self.replay {
                None => Err(NO_REPLAY.into()),
                Some(false) => Err("Bufor powtórek w OBS nie jest uruchomiony.".into()),
                Some(true) => Ok(Some(("SaveReplayBuffer", json!({})))),
            },
            ObsTask::Pause => {
                if !self.record.is_some_and(|record| record.active) { return Err("OBS teraz nie nagrywa.".into()); }
                Ok(Some(("ToggleRecordPause", json!({}))))
            }
            ObsTask::Scene(name) => {
                if !self.scenes.iter().any(|scene| !scene.group && scene.name == *name) { return Err(format!("W OBS nie ma sceny: {name}")); }
                Ok(Some(("SetCurrentProgramScene", json!({ "sceneName": name }))))
            }
            ObsTask::Source { scene, source, shown } => {
                let found = self.scenes.iter().find(|item| item.name == *scene).and_then(|item| item.sources.iter().find(|item| item.name == *source))
                    .ok_or_else(|| format!("W OBS nie ma źródła {source} w scenie: {scene}"))?;
                Ok(change(found.visible, *shown).map(|on| ("SetSceneItemEnabled", json!({ "sceneName": scene, "sceneItemId": found.id, "sceneItemEnabled": on }))))
            }
            ObsTask::Mute { input, muted } => {
                let found = self.input(input).ok_or_else(|| no_sound(input))?;
                Ok(change(found.muted, *muted).map(|on| ("SetInputMute", json!({ "inputName": input, "inputMuted": on }))))
            }
            ObsTask::Volume { input, .. } => self.input(input).map(|_| None).ok_or_else(|| no_sound(input)),
        }
    }
}

const NO_REPLAY: &str = "Włącz bufor powtórek w ustawieniach OBS, w części Wyjście.";

pub fn no_sound(input: &str) -> String { format!("W OBS nie ma źródła dźwięku: {input}") }

fn change(now: bool, wanted: Switch) -> Option<bool> {
    let next = match wanted { Switch::Toggle => !now, Switch::On => true, Switch::Off => false };
    (next != now).then_some(next)
}

fn update(output: &mut Option<Output>, data: &Value, now: i64) {
    let active = data["outputActive"] == true;
    let elapsed = if active { data["outputDuration"].as_i64().unwrap_or(0) } else { 0 };
    let paused = active && data["outputPaused"] == true;
    let mut next = Output { active, paused, since: if active { now - elapsed } else { 0 }, elapsed: if paused { elapsed } else { 0 } };
    if let Some(old) = output {
        if old.active == active && old.paused == paused && (paused || (old.since - next.since).abs() < TIME_DRIFT_MS) { next = *old; }
    }
    *output = Some(next);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scene(name: &str, sources: &[(i64, &str, bool)]) -> Scene {
        Scene { name: name.into(), group: false, sources: sources.iter().map(|(id, name, visible)| Source { id: *id, name: (*name).into(), visible: *visible }).collect() }
    }

    fn connected() -> Snapshot {
        Snapshot {
            phase: Phase::Connected, scene: Some("Kamera".into()), scenes: vec![scene("Kamera", &[(4, "Obraz", true)]), scene("Ekran", &[])],
            inputs: vec![Input { name: "Mikrofon".into(), muted: false, level: 80 }], record: Some(Output::default()), stream: Some(Output::default()), virtual_camera: Some(false), replay: None,
        }
    }

    #[test]
    fn scenes_and_sources_are_read_from_the_top() {
        let mut state = Snapshot::default();
        let next = state.answer(&Ask::Scenes, &json!({ "currentProgramSceneName": "B", "scenes": [{ "sceneName": "A" }, { "sceneName": "B" }] }), 0);
        assert_eq!(next, ["B", "A"].map(|scene| Ask::Items { scene: scene.into(), group: false }));
        let items = json!({ "sceneItems": [{ "sceneItemId": 1, "sourceName": "Tło", "sceneItemEnabled": true, "isGroup": null }, { "sceneItemId": 2, "sourceName": "Napisy", "sceneItemEnabled": false, "isGroup": true }] });
        assert_eq!(state.answer(&next[0], &items, 0), [Ask::Items { scene: "Napisy".into(), group: true }]);
        assert_eq!(state.scenes[0], scene("B", &[(2, "Napisy", false), (1, "Tło", true)]));
        state.answer(&Ask::Items { scene: "Napisy".into(), group: true }, &json!({ "sceneItems": [] }), 0);
        assert!(state.scenes[2].group);
        // The known sources stay until the new answer comes, and a removed scene disappears.
        state.answer(&Ask::Scenes, &json!({ "currentProgramSceneName": "B", "scenes": [{ "sceneName": "B" }] }), 0);
        assert_eq!((state.scenes.len(), state.scenes[0].sources.len()), (1, 2));
    }

    #[test]
    fn only_sources_with_sound_are_kept() {
        let mut state = Snapshot::default();
        assert_eq!(state.answer(&Ask::Inputs, &json!({ "inputs": [{ "inputName": "Mikrofon" }, { "inputName": "Obraz" }] }), 0).len(), 2);
        assert_eq!(state.answer(&Ask::Mute("Mikrofon".into()), &json!({ "inputMuted": true }), 0), [Ask::Volume("Mikrofon".into())]);
        state.answer(&Ask::Volume("Mikrofon".into()), &json!({ "inputVolumeMul": 0.125 }), 0);
        assert_eq!(state.inputs, [Input { name: "Mikrofon".into(), muted: true, level: 50 }]);
    }

    #[test]
    fn every_percent_survives_the_way_to_obs_and_back() {
        for percent in 0..=100 { assert_eq!(percent_of(multiplier_of(percent)), percent); }
        assert_eq!(percent_of(8.0), 100);
    }

    #[test]
    fn events_change_only_what_they_describe() {
        let mut state = connected();
        state.event("CurrentProgramSceneChanged", &json!({ "sceneName": "Ekran" }));
        state.event("SceneItemEnableStateChanged", &json!({ "sceneName": "Kamera", "sceneItemId": 4, "sceneItemEnabled": false }));
        state.event("InputMuteStateChanged", &json!({ "inputName": "Mikrofon", "inputMuted": true }));
        state.event("InputVolumeChanged", &json!({ "inputName": "Mikrofon", "inputVolumeMul": 1.0 }));
        assert_eq!(state.scene.as_deref(), Some("Ekran"));
        assert!(!state.scenes[0].sources[0].visible);
        assert_eq!(state.inputs[0], Input { name: "Mikrofon".into(), muted: true, level: 100 });
        assert_eq!(state.event("RecordStateChanged", &json!({})), Effect::Ask(vec![Ask::Record]));
        assert_eq!(state.event("SceneNameChanged", &json!({})), Effect::Reload);
        assert_eq!(state.event("Unknown", &json!({})), Effect::Ask(vec![]));
        assert_eq!(state.event("CurrentSceneCollectionChanging", &json!({})), Effect::Clear);
        assert!(state.scenes.is_empty());
    }

    #[test]
    fn the_time_of_a_recording_does_not_jitter() {
        let mut state = Snapshot::default();
        let running = |ms: i64| json!({ "outputActive": true, "outputPaused": false, "outputDuration": ms });
        state.answer(&Ask::Record, &running(5000), 100_000);
        assert_eq!(state.record, Some(Output { active: true, paused: false, since: 95_000, elapsed: 0 }));
        state.answer(&Ask::Record, &running(10_400), 105_000);
        assert_eq!(state.record.unwrap().since, 95_000);
        state.answer(&Ask::Record, &json!({ "outputActive": true, "outputPaused": true, "outputDuration": 12_000 }), 107_000);
        assert_eq!((state.record.unwrap().paused, state.record.unwrap().elapsed), (true, 12_000));
        state.answer(&Ask::Record, &running(13_000), 130_000);
        assert_eq!(state.record.unwrap().since, 117_000);
        state.answer(&Ask::Record, &json!({ "outputActive": false }), 131_000);
        assert_eq!(state.record, Some(Output::default()));
    }

    #[test]
    fn a_replay_is_saved_only_from_a_running_buffer() {
        let mut state = connected();
        assert!(state.command(&ObsTask::SaveReplay).unwrap_err().contains("ustawieniach"));
        state.answer(&Ask::Replay, &json!({ "outputActive": false }), 0);
        assert!(state.command(&ObsTask::SaveReplay).is_err());
        assert_eq!(state.command(&ObsTask::Replay(Switch::Toggle)).unwrap().unwrap().0, "StartReplayBuffer");
        assert_eq!(state.event("ReplayBufferStateChanged", &json!({})), Effect::Ask(vec![Ask::Replay]));
        state.answer(&Ask::Replay, &json!({ "outputActive": true }), 0);
        assert_eq!(state.command(&ObsTask::SaveReplay).unwrap().unwrap().0, "SaveReplayBuffer");
    }

    #[test]
    fn a_task_becomes_one_request_or_none() {
        let state = connected();
        let name = |task: ObsTask| state.command(&task).map(|request| request.map(|(name, data)| (name, data.to_string())));
        assert_eq!(name(ObsTask::Record(Switch::Toggle)), Ok(Some(("StartRecord", "{}".into()))));
        assert_eq!(name(ObsTask::Record(Switch::Off)), Ok(None));
        assert_eq!(name(ObsTask::Mute { input: "Mikrofon".into(), muted: Switch::On }).unwrap().unwrap().0, "SetInputMute");
        let hide = name(ObsTask::Source { scene: "Kamera".into(), source: "Obraz".into(), shown: Switch::Toggle }).unwrap().unwrap();
        assert!(hide.1.contains(r#""sceneItemEnabled":false"#) && hide.1.contains(r#""sceneItemId":4"#));
        for wrong in [ObsTask::Pause, ObsTask::Scene("X".into()), ObsTask::Source { scene: "Ekran".into(), source: "Obraz".into(), shown: Switch::On }, ObsTask::Mute { input: "Obraz".into(), muted: Switch::On }] {
            assert!(name(wrong).is_err());
        }
        assert!(Snapshot::default().command(&ObsTask::Record(Switch::On)).is_err());
    }
}
