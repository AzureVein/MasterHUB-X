use action_engine::{MediaStep, ObsTask, ObsView, Switch};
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

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Filter { pub name: String, pub on: bool }

/// A source or a scene that has filters.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Filtered { pub source: String, pub filters: Vec<Filter> }

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SpecialKind { Media, Browser, Text }

/// A source for which there are functions of its own.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Special {
    pub name: String,
    pub kind: SpecialKind,
    /// Only for media.
    pub playing: bool,
    #[serde(skip)]
    paused: bool,
}

/// How OBS is doing. Frames are lost by the graphics card, by the encoder or on the way to the server.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    /// Both in tenths.
    pub fps: u64,
    pub cpu: u64,
    /// Free space for recordings, in gigabytes.
    pub free: u64,
    pub rendering: u64,
    pub encoding: u64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Network {
    pub dropped: u64,
    /// In thousands of bits for a second.
    pub speed: u64,
    #[serde(skip)]
    bytes: u64,
    #[serde(skip)]
    at: i64,
}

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
    /// The last file with a replay. The window does not need it.
    #[serde(skip)]
    pub replay_file: Option<String>,
    pub studio: Option<bool>,
    /// The scene prepared in the studio mode.
    pub preview: Option<String>,
    pub transition: Option<String>,
    pub transitions: Vec<String>,
    pub collection: Option<String>,
    pub collections: Vec<String>,
    pub profile: Option<String>,
    pub profiles: Vec<String>,
    pub filters: Vec<Filtered>,
    pub special: Vec<Special>,
    pub hotkeys: Vec<String>,
    pub monitors: Vec<String>,
    pub stats: Option<Stats>,
    pub network: Network,
    /// Frames were lost a moment ago while something is recorded or sent.
    pub losing: bool,
    #[serde(skip)]
    /// When the last frame was lost.
    pub lost_at: i64,
}

/// A question whose answer changes the state.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Ask {
    Scenes, Items { scene: String, group: bool }, Inputs, Mute(String), Volume(String), Record, Stream, Camera, Replay,
    Studio, Transitions, Collections, Profiles, Filters(String), Media(String), Hotkeys, Monitors, Stats,
}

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
            Self::Studio => ("GetStudioModeEnabled", json!({})),
            Self::Transitions => ("GetSceneTransitionList", json!({})),
            Self::Collections => ("GetSceneCollectionList", json!({})),
            Self::Profiles => ("GetProfileList", json!({})),
            Self::Filters(source) => ("GetSourceFilterList", json!({ "sourceName": source })),
            Self::Media(input) => ("GetMediaInputStatus", json!({ "inputName": input })),
            Self::Hotkeys => ("GetHotkeyList", json!({})),
            Self::Monitors => ("GetMonitorList", json!({})),
            Self::Stats => ("GetStats", json!({})),
        }
    }
}

/// Everything that can be asked about at the start.
pub fn all() -> Vec<Ask> { vec![Ask::Scenes, Ask::Inputs, Ask::Record, Ask::Stream, Ask::Camera, Ask::Replay, Ask::Studio, Ask::Transitions, Ask::Collections, Ask::Profiles, Ask::Hotkeys, Ask::Monitors, Ask::Stats] }

fn names(list: &Value, name: &str) -> Vec<String> { list.as_array().into_iter().flatten().filter_map(|item| if name.is_empty() { item.as_str().map(String::from) } else { text(item, name) }).collect() }

/// How long lost frames stay on the screens and lights.
const LOSING_MS: i64 = 10_000;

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

    fn special(&mut self, name: &str, kind: SpecialKind) -> Option<&mut Special> { self.special.iter_mut().find(|item| item.kind == kind && item.name == name) }

    fn has_scene(&self, name: &str) -> bool { self.scenes.iter().any(|scene| !scene.group && scene.name == name) }

    /// Media whose state is worth checking, because OBS does not tell everything about it.
    pub fn media(&self) -> Vec<Ask> { self.special.iter().filter(|item| item.kind == SpecialKind::Media).map(|item| Ask::Media(item.name.clone())).collect() }

    /// Forgets a source that is gone, or whose filters are gone.
    pub fn no_filters(&mut self, source: &str) { self.filters.retain(|item| item.source != source); }

    fn lost(&mut self, before: u64, after: u64, now: i64) {
        let works = [self.record, self.stream].iter().flatten().any(|output| output.active);
        if works && after > before { self.lost_at = now; }
        self.losing = works && self.lost_at > 0 && now - self.lost_at < LOSING_MS;
    }

    pub fn answer(&mut self, ask: &Ask, data: &Value, now: i64) -> Vec<Ask> {
        match ask {
            Ask::Scenes => {
                self.scene = text(data, "currentProgramSceneName");
                self.preview = text(data, "currentPreviewSceneName");
                // OBS lists them from the bottom.
                let names: Vec<_> = data["scenes"].as_array().into_iter().flatten().rev().filter_map(|scene| text(scene, "sceneName")).collect();
                let mut old = std::mem::take(&mut self.scenes);
                self.scenes = names.iter().map(|name| match old.iter().position(|scene| !scene.group && scene.name == *name) {
                    Some(at) => old.swap_remove(at),
                    None => Scene { name: name.clone(), group: false, sources: Vec::new() },
                }).collect();
                return names.into_iter().flat_map(|scene| [Ask::Filters(scene.clone()), Ask::Items { scene, group: false }]).collect();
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
                return groups.into_iter().flat_map(|scene| [Ask::Filters(scene.clone()), Ask::Items { scene, group: true }]).collect();
            }
            Ask::Inputs => {
                let names = names(&data["inputs"], "inputName");
                let old = std::mem::take(&mut self.special);
                self.special = data["inputs"].as_array().into_iter().flatten().filter_map(|input| {
                    let name = text(input, "inputName")?;
                    let kind = match input["unversionedInputKind"].as_str()? {
                        "ffmpeg_source" | "vlc_source" => SpecialKind::Media,
                        "browser_source" => SpecialKind::Browser,
                        kind if kind.starts_with("text_") => SpecialKind::Text,
                        _ => return None,
                    };
                    Some(old.iter().find(|item| item.name == name && item.kind == kind).cloned().unwrap_or(Special { name, kind, playing: false, paused: false }))
                }).collect();
                self.inputs.retain(|input| names.contains(&input.name));
                // The volume is asked about only when there is an answer to this one, because many sources have no sound.
                let mut next = self.media();
                next.extend(names.into_iter().flat_map(|name| [Ask::Filters(name.clone()), Ask::Mute(name)]));
                return next;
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
            Ask::Stream => {
                update(&mut self.stream, data, now);
                let count = |name| data[name].as_u64().unwrap_or(0);
                let old = self.network;
                if !self.stream.is_some_and(|stream| stream.active) { self.network = Network::default(); return Vec::new(); }
                let (dropped, bytes, passed) = (count("outputSkippedFrames"), count("outputBytes"), now - old.at);
                // Two answers close to each other would give a wild number.
                let speed = if old.at > 0 && bytes >= old.bytes { if passed < 500 { return Vec::new(); } (bytes - old.bytes) * 8 / passed as u64 } else { 0 };
                self.network = Network { dropped, speed, bytes, at: now };
                self.lost(old.dropped, dropped, now);
            }
            Ask::Camera => self.virtual_camera = data["outputActive"].as_bool(),
            Ask::Replay => self.replay = data["outputActive"].as_bool(),
            Ask::Studio => {
                self.studio = data["studioModeEnabled"].as_bool();
                if self.studio != Some(true) { self.preview = None; }
            }
            Ask::Transitions => {
                self.transition = text(data, "currentSceneTransitionName");
                self.transitions = names(&data["transitions"], "transitionName");
            }
            Ask::Collections => {
                self.collection = text(data, "currentSceneCollectionName");
                self.collections = names(&data["sceneCollections"], "");
            }
            Ask::Profiles => {
                self.profile = text(data, "currentProfileName");
                self.profiles = names(&data["profiles"], "");
            }
            Ask::Filters(source) => {
                let filters: Vec<_> = data["filters"].as_array().into_iter().flatten().filter_map(|filter| Some(Filter { name: text(filter, "filterName")?, on: filter["filterEnabled"] == true })).collect();
                match self.filters.iter_mut().find(|item| item.source == *source) {
                    _ if filters.is_empty() => self.no_filters(source),
                    Some(known) => known.filters = filters,
                    None => {
                        self.filters.push(Filtered { source: source.clone(), filters });
                        self.filters.sort_by_key(|item| item.source.to_lowercase());
                    }
                }
            }
            Ask::Media(name) => if let Some(media) = self.special(name, SpecialKind::Media) {
                let state = data["mediaState"].as_str().unwrap_or_default();
                media.playing = matches!(state, "OBS_MEDIA_STATE_PLAYING" | "OBS_MEDIA_STATE_OPENING" | "OBS_MEDIA_STATE_BUFFERING");
                media.paused = state == "OBS_MEDIA_STATE_PAUSED";
            },
            Ask::Hotkeys => self.hotkeys = names(&data["hotkeys"], ""),
            Ask::Monitors => self.monitors = names(&data["monitors"], "monitorName"),
            Ask::Stats => {
                let tenths = |name| (data[name].as_f64().unwrap_or(0.0).max(0.0) * 10.0).round() as u64;
                let old = self.stats.unwrap_or_default();
                let next = Stats {
                    fps: tenths("activeFps"), cpu: tenths("cpuUsage"), free: (data["availableDiskSpace"].as_f64().unwrap_or(0.0) / 1024.0) as u64,
                    rendering: data["renderSkippedFrames"].as_u64().unwrap_or(0), encoding: data["outputSkippedFrames"].as_u64().unwrap_or(0),
                };
                // The first answer counts everything since OBS was started.
                let before = if self.stats.is_some() { old.rendering + old.encoding } else { u64::MAX };
                self.stats = Some(next);
                self.lost(before, next.rendering + next.encoding, now);
            }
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
            "ReplayBufferSaved" => self.replay_file = text(data, "savedReplayPath"),
            "ReplayBufferStateChanged" => return Effect::Ask(vec![Ask::Replay]),
            "VirtualcamStateChanged" => return Effect::Ask(vec![Ask::Camera]),
            "CurrentPreviewSceneChanged" => self.preview = text(data, "sceneName"),
            // The answer about scenes has the prepared one.
            "StudioModeStateChanged" => return Effect::Ask(vec![Ask::Studio, Ask::Scenes]),
            "CurrentSceneTransitionChanged" => return Effect::Ask(vec![Ask::Transitions]),
            "CurrentProfileChanged" | "ProfileListChanged" => return Effect::Ask(vec![Ask::Profiles]),
            "SceneCollectionListChanged" => return Effect::Ask(vec![Ask::Collections]),
            "SourceFilterEnableStateChanged" => {
                let filter = self.filters.iter_mut().find(|item| data["sourceName"] == item.source.as_str())
                    .and_then(|item| item.filters.iter_mut().find(|filter| data["filterName"] == filter.name.as_str()));
                if let Some(filter) = filter { filter.on = data["filterEnabled"] == true; }
            }
            "SourceFilterCreated" | "SourceFilterRemoved" | "SourceFilterNameChanged" | "SourceFilterListReindexed" => return Effect::Ask(text(data, "sourceName").map(Ask::Filters).into_iter().collect()),
            "MediaInputPlaybackStarted" | "MediaInputPlaybackEnded" | "MediaInputActionTriggered" => return Effect::Ask(text(data, "inputName").map(Ask::Media).into_iter().collect()),
            "CurrentSceneCollectionChanging" => { self.scene = None; self.preview = None; self.scenes.clear(); self.inputs.clear(); self.filters.clear(); self.special.clear(); return Effect::Clear; }
            "CurrentSceneCollectionChanged" | "SceneCreated" | "SceneRemoved" | "SceneNameChanged" | "SceneListChanged" | "InputCreated" | "InputRemoved" | "InputNameChanged"
            | "SceneItemCreated" | "SceneItemRemoved" | "SceneItemListReindexed" => return Effect::Reload,
            _ => {}
        }
        Effect::Ask(Vec::new())
    }

    /// The scene that is so many steps from the current one, or from `from`. After the last one comes the first.
    pub fn scene_by(&self, steps: i32, preview: bool, from: Option<&str>) -> Result<String, String> {
        if preview && self.studio != Some(true) { return Err(NO_STUDIO.into()); }
        let names: Vec<_> = self.scenes.iter().filter(|scene| !scene.group).map(|scene| scene.name.as_str()).collect();
        if names.is_empty() { return Err("OBS nie podał jeszcze swojego stanu. Spróbuj za chwilę.".into()); }
        let now = from.or(if preview { self.preview.as_deref() } else { self.scene.as_deref() });
        let at = now.and_then(|now| names.iter().position(|name| *name == now)).unwrap_or(0) as i32;
        Ok(names[(at + steps).rem_euclid(names.len() as i32) as usize].into())
    }

    /// The requests that perform the task, one after another. There are none when OBS is already in the wanted state. Volumes go another way.
    pub fn commands(&self, task: &ObsTask) -> Result<Vec<Request>, String> {
        let known = |list: &[String], name: &str, message: String| if list.iter().any(|item| item == name) { Ok(()) } else { Err(message) };
        let special = |name: &str, kind: SpecialKind| self.special.iter().find(|item| item.kind == kind && item.name == name).ok_or_else(|| format!("W OBS nie ma takiego źródła: {name}"));
        let recording = || if self.record.is_some_and(|record| record.active) { Ok(()) } else { Err("OBS teraz nie nagrywa.".to_string()) };
        Ok(match task {
            ObsTask::Studio(wanted) => {
                let active = self.studio.ok_or("OBS nie podał jeszcze swojego stanu. Spróbuj za chwilę.")?;
                change(active, *wanted).map(|on| ("SetStudioModeEnabled", json!({ "studioModeEnabled": on }))).into_iter().collect()
            }
            ObsTask::Preview(name) => {
                if self.studio != Some(true) { return Err(NO_STUDIO.into()); }
                if !self.has_scene(name) { return Err(format!("W OBS nie ma sceny: {name}")); }
                vec![("SetCurrentPreviewScene", json!({ "sceneName": name }))]
            }
            ObsTask::Transition { name, run } => {
                if *run && self.studio != Some(true) { return Err(NO_STUDIO.into()); }
                let mut requests = Vec::new();
                if let Some(name) = name {
                    known(&self.transitions, name, format!("W OBS nie ma przejścia: {name}"))?;
                    if self.transition.as_ref() != Some(name) { requests.push(("SetCurrentSceneTransition", json!({ "transitionName": name }))); }
                }
                if *run { requests.push(("TriggerStudioModeTransition", json!({}))); }
                requests
            }
            ObsTask::Scenes { steps, preview } => self.commands(&if *preview { ObsTask::Preview(self.scene_by(*steps, true, None)?) } else { ObsTask::Scene(self.scene_by(*steps, false, None)?) })?,
            ObsTask::Filter { source, filter, on } => {
                let found = self.filters.iter().find(|item| item.source == *source).and_then(|item| item.filters.iter().find(|item| item.name == *filter))
                    .ok_or_else(|| format!("W OBS nie ma filtra {filter} w źródle: {source}"))?;
                change(found.on, *on).map(|on| ("SetSourceFilterEnabled", json!({ "sourceName": source, "filterName": filter, "filterEnabled": on }))).into_iter().collect()
            }
            ObsTask::Collection(name) => {
                known(&self.collections, name, format!("W OBS nie ma kolekcji scen: {name}"))?;
                if self.collection.as_ref() == Some(name) { Vec::new() } else { vec![("SetCurrentSceneCollection", json!({ "sceneCollectionName": name }))] }
            }
            ObsTask::Profile(name) => {
                known(&self.profiles, name, format!("W OBS nie ma profilu: {name}"))?;
                if self.profile.as_ref() == Some(name) { Vec::new() } else { vec![("SetCurrentProfile", json!({ "profileName": name }))] }
            }
            ObsTask::Media { input, step } => {
                let media = special(input, SpecialKind::Media)?;
                let action = match step {
                    MediaStep::Toggle if media.playing => "PAUSE",
                    MediaStep::Toggle if media.paused => "PLAY",
                    MediaStep::Toggle | MediaStep::Restart => "RESTART",
                    MediaStep::Stop => "STOP",
                    MediaStep::Next => "NEXT",
                    MediaStep::Previous => "PREVIOUS",
                };
                vec![("TriggerMediaInputAction", json!({ "inputName": input, "mediaAction": format!("OBS_WEBSOCKET_MEDIA_INPUT_ACTION_{action}") }))]
            }
            // The folder is asked about first, and the answer completes the second request.
            ObsTask::Shot { source, name } => {
                let source = source.as_ref().or(self.scene.as_ref()).ok_or("OBS nie podał jeszcze swojego stanu. Spróbuj za chwilę.")?;
                vec![("GetRecordDirectory", json!({})), (SHOT, json!({ "sourceName": source, "imageFormat": "png", "imageFilePath": name }))]
            }
            ObsTask::Split => { recording()?; vec![(SPLIT, json!({}))] }
            ObsTask::Chapter(name) => { recording()?; vec![(CHAPTER, name.as_ref().map_or_else(|| json!({}), |name| json!({ "chapterName": name })))] }
            ObsTask::Refresh(input) => { special(input, SpecialKind::Browser)?; vec![("PressInputPropertiesButton", json!({ "inputName": input, "propertyName": "refreshnocache" }))] }
            ObsTask::Hotkey(name) => { known(&self.hotkeys, name, format!("W OBS nie ma skrótu: {name}"))?; vec![("TriggerHotkeyByName", json!({ "hotkeyName": name }))] }
            ObsTask::Text { input, text } => { special(input, SpecialKind::Text)?; vec![("SetInputSettings", json!({ "inputName": input, "inputSettings": { "text": text }, "overlay": true }))] }
            ObsTask::Projector { view, monitor } => {
                let index = match monitor {
                    None => -1,
                    Some(name) => self.monitors.iter().position(|item| item == name).ok_or_else(|| format!("OBS nie widzi monitora: {name}"))? as i32,
                };
                let mix = match view { ObsView::Program => "PROGRAM", ObsView::Preview => "PREVIEW", ObsView::All => "MULTIVIEW" };
                vec![("OpenVideoMixProjector", json!({ "videoMixType": format!("OBS_WEBSOCKET_VIDEO_MIX_TYPE_{mix}"), "monitorIndex": index }))]
            }
            _ => self.command(task)?.into_iter().collect(),
        })
    }

    fn command(&self, task: &ObsTask) -> Result<Option<Request>, String> {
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
            _ => Ok(None),
        }
    }
}

pub type Request = (&'static str, Value);
pub const SHOT: &str = "SaveSourceScreenshot";
const SPLIT: &str = "SplitRecordFile";
const CHAPTER: &str = "CreateRecordChapter";
const NO_STUDIO: &str = "To działa w trybie studia. Włącz go w OBS albo przyciskiem „Tryb studia w OBS”.";

/// Why OBS refuses, for what usually needs a setting in OBS. The comment from OBS says little about it.
pub fn refusal(request: &str) -> Option<&'static str> {
    match request {
        SPLIT => Some("OBS nie podzielił nagrania. Włącz w jego ustawieniach, w części Wyjście, automatyczny podział plików."),
        CHAPTER => Some("OBS nie dodał rozdziału. Rozdziały działają przy nagrywaniu w formacie Hybrid MP4."),
        _ => None,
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
            inputs: vec![Input { name: "Mikrofon".into(), muted: false, level: 80 }], record: Some(Output::default()), stream: Some(Output::default()), virtual_camera: Some(false), replay: None, ..Snapshot::default()
        }
    }

    #[test]
    fn scenes_and_sources_are_read_from_the_top() {
        let mut state = Snapshot::default();
        let next = state.answer(&Ask::Scenes, &json!({ "currentProgramSceneName": "B", "scenes": [{ "sceneName": "A" }, { "sceneName": "B" }] }), 0);
        assert_eq!(next, ["B", "A"].map(|scene| [Ask::Filters(scene.into()), Ask::Items { scene: scene.into(), group: false }]).concat());
        let items = json!({ "sceneItems": [{ "sceneItemId": 1, "sourceName": "Tło", "sceneItemEnabled": true, "isGroup": null }, { "sceneItemId": 2, "sourceName": "Napisy", "sceneItemEnabled": false, "isGroup": true }] });
        assert_eq!(state.answer(&next[1], &items, 0), [Ask::Filters("Napisy".into()), Ask::Items { scene: "Napisy".into(), group: true }]);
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
        assert_eq!(state.answer(&Ask::Inputs, &json!({ "inputs": [{ "inputName": "Mikrofon" }, { "inputName": "Obraz" }] }), 0).len(), 4);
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
        state.event("ReplayBufferSaved", &json!({ "savedReplayPath": "D:/Clips/Replay 1.mkv" }));
        assert_eq!(state.replay_file.as_deref(), Some("D:/Clips/Replay 1.mkv"));
    }

    fn one(state: &Snapshot, task: ObsTask) -> Result<Vec<(&'static str, String)>, String> { state.commands(&task).map(|list| list.into_iter().map(|(name, data)| (name, data.to_string())).collect()) }

    #[test]
    fn the_studio_mode_prepares_a_scene() {
        let mut state = connected();
        for task in [ObsTask::Preview("Ekran".into()), ObsTask::Transition { name: None, run: true }, ObsTask::Scenes { steps: 1, preview: true }] { assert!(one(&state, task).unwrap_err().contains("trybie studia")); }
        assert_eq!(state.event("StudioModeStateChanged", &json!({ "studioModeEnabled": true })), Effect::Ask(vec![Ask::Studio, Ask::Scenes]));
        state.answer(&Ask::Studio, &json!({ "studioModeEnabled": true }), 0);
        state.answer(&Ask::Transitions, &json!({ "currentSceneTransitionName": "Cięcie", "transitions": [{ "transitionName": "Cięcie" }, { "transitionName": "Zanikanie" }] }), 0);
        state.event("CurrentPreviewSceneChanged", &json!({ "sceneName": "Ekran" }));
        assert_eq!((state.scene.as_deref(), state.preview.as_deref()), (Some("Kamera"), Some("Ekran")));
        let names = |task| one(&state, task).unwrap().iter().map(|(name, _)| *name).collect::<Vec<_>>();
        assert_eq!(names(ObsTask::Transition { name: Some("Zanikanie".into()), run: true }), ["SetCurrentSceneTransition", "TriggerStudioModeTransition"]);
        assert_eq!(names(ObsTask::Transition { name: Some("Cięcie".into()), run: true }), ["TriggerStudioModeTransition"]);
        assert_eq!(names(ObsTask::Transition { name: Some("Zanikanie".into()), run: false }), ["SetCurrentSceneTransition"]);
        assert!(one(&state, ObsTask::Transition { name: Some("Inne".into()), run: true }).is_err());
        assert_eq!((state.scene_by(1, false, None).unwrap(), state.scene_by(1, true, None).unwrap(), state.scene_by(-1, false, Some("Kamera")).unwrap()), ("Ekran".into(), "Kamera".into(), "Ekran".into()));
        state.answer(&Ask::Studio, &json!({ "studioModeEnabled": false }), 0);
        assert_eq!(state.preview, None);
    }

    #[test]
    fn filters_and_special_sources_are_followed() {
        let mut state = connected();
        state.answer(&Ask::Filters("Obraz".into()), &json!({ "filters": [{ "filterName": "Rozmycie", "filterEnabled": true }] }), 0);
        state.event("SourceFilterEnableStateChanged", &json!({ "sourceName": "Obraz", "filterName": "Rozmycie", "filterEnabled": false }));
        assert_eq!(state.filters, [Filtered { source: "Obraz".into(), filters: vec![Filter { name: "Rozmycie".into(), on: false }] }]);
        assert!(one(&state, ObsTask::Filter { source: "Obraz".into(), filter: "Rozmycie".into(), on: Switch::Toggle }).unwrap()[0].1.contains("\"filterEnabled\":true"));
        state.answer(&Ask::Filters("Obraz".into()), &json!({ "filters": [] }), 0);
        assert!(state.filters.is_empty());

        let next = state.answer(&Ask::Inputs, &json!({ "inputs": [{ "inputName": "Film", "unversionedInputKind": "ffmpeg_source" }, { "inputName": "Czat", "unversionedInputKind": "browser_source" }, { "inputName": "Napis", "unversionedInputKind": "text_gdiplus" }, { "inputName": "Mikrofon", "unversionedInputKind": "wasapi_input_capture" }] }), 0);
        assert_eq!((state.special.len(), &next[0]), (3, &Ask::Media("Film".into())));
        let toggle = |state: &Snapshot| one(state, ObsTask::Media { input: "Film".into(), step: MediaStep::Toggle }).unwrap()[0].1.clone();
        assert!(toggle(&state).contains("RESTART"));
        state.answer(&next[0], &json!({ "mediaState": "OBS_MEDIA_STATE_PLAYING" }), 0);
        assert!(toggle(&state).contains("PAUSE"));
        state.answer(&next[0], &json!({ "mediaState": "OBS_MEDIA_STATE_PAUSED" }), 0);
        assert!(toggle(&state).contains("ACTION_PLAY"));
        assert!(one(&state, ObsTask::Text { input: "Napis".into(), text: "A\nB".into() }).unwrap()[0].1.contains(r#""text":"A\nB""#));
        assert!(one(&state, ObsTask::Refresh("Czat".into())).is_ok() && one(&state, ObsTask::Refresh("Film".into())).is_err());
        assert_eq!(one(&state, ObsTask::Shot { source: None, name: "x.png".into() }).unwrap()[1].0, SHOT);
        assert!(one(&state, ObsTask::Split).is_err() && one(&state, ObsTask::Hotkey("X".into())).is_err());
        state.answer(&Ask::Monitors, &json!({ "monitors": [{ "monitorName": "A(0)" }, { "monitorName": "B(1)" }] }), 0);
        let projector = |monitor: Option<&str>| one(&state, ObsTask::Projector { view: ObsView::All, monitor: monitor.map(String::from) }).map(|list| list[0].1.clone());
        assert!(projector(None).unwrap().contains("-1") && projector(Some("B(1)")).unwrap().contains(r#""monitorIndex":1"#) && projector(Some("C")).is_err());
    }

    #[test]
    fn lost_frames_are_noticed_only_while_something_is_recorded() {
        let mut state = connected();
        let stats = |lost: u64| json!({ "activeFps": 59.94, "cpuUsage": 3.26, "availableDiskSpace": 20480.0, "renderSkippedFrames": lost, "outputSkippedFrames": 0 });
        state.answer(&Ask::Stats, &stats(50), 1000);
        state.answer(&Ask::Stats, &stats(60), 3000);
        assert!(!state.losing);
        assert_eq!(state.stats, Some(Stats { fps: 599, cpu: 33, free: 20, rendering: 60, encoding: 0 }));
        let live = |bytes: u64, dropped: u64| json!({ "outputActive": true, "outputDuration": 0, "outputBytes": bytes, "outputSkippedFrames": dropped });
        state.answer(&Ask::Stream, &live(0, 0), 4000);
        state.answer(&Ask::Stats, &stats(60), 5000);
        assert!(!state.losing);
        state.answer(&Ask::Stream, &live(1_500_000, 4), 6000);
        assert_eq!((state.losing, state.network.dropped, state.network.speed), (true, 4, 6000));
        state.answer(&Ask::Stats, &stats(60), 17_000);
        assert!(!state.losing);
        state.answer(&Ask::Stream, &json!({ "outputActive": false }), 18_000);
        assert_eq!(state.network, Network::default());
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
