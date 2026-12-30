//! What a stream needs besides OBS: the camera, Twitch and Streamlabs Desktop.

use crate::plan::{switch, Task};
use crate::{Action, ActionType, Adjust, Switch};

/// What can be changed in a camera. The order is the one in which a kept setting has its lines.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum CameraPart { Zoom, Brightness, Focus, Warmth }

impl CameraPart {
    pub const ALL: [Self; 4] = [Self::Zoom, Self::Brightness, Self::Focus, Self::Warmth];
    /// For the window.
    pub fn id(self) -> &'static str { match self { Self::Zoom => "zoom", Self::Brightness => "brightness", Self::Focus => "focus", Self::Warmth => "warmth" } }
}

/// For a camera known by its name. An empty name is the first one.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CameraTask {
    /// `picture` shows on the dial what the camera sees while it is being set.
    Turn { camera: String, part: CameraPart, adjust: Adjust, picture: bool },
    /// Values as the camera counts them. `None` leaves the part to the camera.
    Set { camera: String, values: Vec<(CameraPart, Option<i32>)> },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum ChatMode { /** With the least time of following, in minutes. */ Followers(u32), Subscribers, Emotes, /** Seconds between two messages of one person. */ Slow(u32), Shield }

/// What happens with a clip once Twitch has made it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ClipLink { Copy, Open, Say, Nothing }

/// For the channel of the user on Twitch.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TwitchTask {
    /// Opens the panel of the stream in the browser.
    Panel,
    Say(String),
    ClearChat,
    Mode { mode: ChatMode, on: Switch },
    /// Seconds.
    Advert(u16),
    Marker(String),
    Clip(ClipLink),
    /// What is empty stays as it is.
    Describe { title: String, category: String },
}

/// For Streamlabs Desktop. Scenes and sources are known by their names.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum StreamlabsTask {
    Record(Switch), Stream(Switch), Replay(Switch), SaveReplay, Studio(Switch), Transition, Scene(String),
    Source { scene: String, source: String, shown: Switch },
    Mute { source: String, muted: Switch },
    Volume { source: String, adjust: Adjust },
}

const SHOWN: &str = "Podgląd na Dialu";
/// The longest message of a chat.
const MESSAGE: usize = 500;
const MARKER: usize = 140;
const TITLE: usize = 140;
const ADVERTS: [u16; 6] = [30, 60, 90, 120, 150, 180];

fn one_line(text: &str) -> String { text.split_whitespace().collect::<Vec<_>>().join(" ") }

/// The texts are the same in `src/camera.ts`, `src/twitch.ts` and `src/streamlabs.ts`. `adjust` is empty for a press.
pub fn plan(action: &Action, adjust: Option<Adjust>) -> Result<Option<Task>, String> {
    let param = action.param.as_deref().unwrap_or_default();
    let lines: Vec<&str> = param.split('\n').collect();
    let line = |index: usize| lines.get(index).copied().unwrap_or_default();
    let needed = |index: usize, message: &str| if line(index).trim().is_empty() { Err(message.to_string()) } else { Ok(line(index).to_string()) };
    let short = |text: String, most: usize, message: &str| if text.chars().count() > most { Err(message.replace("{0}", &most.to_string())) } else { Ok(text) };
    let twitch = |task| Ok(Some(Task::Twitch(task)));
    let streamlabs = |task| Ok(Some(Task::Streamlabs(task)));
    match action.kind {
        ActionType::Camera => {
            let part = match line(0) { "Jasność" => CameraPart::Brightness, "Ostrość" => CameraPart::Focus, "Ciepło" => CameraPart::Warmth, _ => CameraPart::Zoom };
            Ok(adjust.map(|adjust| Task::Camera(CameraTask::Turn { camera: line(1).into(), part, adjust, picture: line(2) == SHOWN })))
        }
        ActionType::CameraSet => {
            let mut values = Vec::new();
            for (index, part) in CameraPart::ALL.into_iter().enumerate() {
                match line(index + 1).trim() {
                    "" => {}
                    "auto" => values.push((part, None)),
                    number => values.push((part, Some(number.parse().map_err(|_| "Ustawienia kamery są uszkodzone. Zapamiętaj je jeszcze raz.")?))),
                }
            }
            if values.is_empty() { return Err("Zapamiętaj najpierw ustawienia kamery.".into()); }
            Ok(Some(Task::Camera(CameraTask::Set { camera: line(0).into(), values })))
        }
        ActionType::TwitchViewers => twitch(TwitchTask::Panel),
        ActionType::TwitchChat => {
            let text = one_line(param);
            if text.is_empty() { return Err("Wpisz wiadomość na czat.".into()); }
            twitch(TwitchTask::Say(short(text, MESSAGE, "Najdłuższa wiadomość na czacie ma znaków: {0}.")?))
        }
        ActionType::TwitchClear => twitch(TwitchTask::ClearChat),
        ActionType::TwitchMode => {
            let time = |usual: u32, least: u32, most: u32| line(2).trim().parse().unwrap_or(usual).clamp(least, most);
            let mode = match line(0) {
                "Tylko subskrybenci" => ChatMode::Subscribers,
                "Tylko emotki" => ChatMode::Emotes,
                "Powolny czat" => ChatMode::Slow(time(30, 3, 120)),
                "Tarcza" => ChatMode::Shield,
                _ => ChatMode::Followers(time(0, 0, 129_600)),
            };
            twitch(TwitchTask::Mode { mode, on: switch(line(1)) })
        }
        ActionType::TwitchAd => {
            let length = line(0).split_whitespace().next().and_then(|text| text.parse().ok()).unwrap_or(ADVERTS[0]);
            if !ADVERTS.contains(&length) { return Err("Wybierz długość reklamy z listy.".into()); }
            twitch(TwitchTask::Advert(length))
        }
        ActionType::TwitchMarker => twitch(TwitchTask::Marker(short(one_line(param), MARKER, "Najdłuższy opis znacznika ma znaków: {0}.")?)),
        ActionType::TwitchClip => twitch(TwitchTask::Clip(match line(0) { "Otwórz w przeglądarce" => ClipLink::Open, "Wyślij link na czat" => ClipLink::Say, "Tylko zrób klip" => ClipLink::Nothing, _ => ClipLink::Copy })),
        ActionType::TwitchTitle => {
            let (title, category) = (one_line(line(0)), one_line(line(1)));
            if title.is_empty() && category.is_empty() { return Err("Wpisz tytuł albo kategorię transmisji.".into()); }
            twitch(TwitchTask::Describe { title: short(title, TITLE, "Najdłuższy tytuł transmisji ma znaków: {0}.")?, category })
        }
        ActionType::StreamlabsRecord => streamlabs(StreamlabsTask::Record(switch(line(0)))),
        ActionType::StreamlabsStream => streamlabs(StreamlabsTask::Stream(switch(line(0)))),
        ActionType::StreamlabsReplay => streamlabs(StreamlabsTask::Replay(switch(line(0)))),
        ActionType::StreamlabsReplaySave => streamlabs(StreamlabsTask::SaveReplay),
        ActionType::StreamlabsStudio => streamlabs(StreamlabsTask::Studio(switch(line(0)))),
        ActionType::StreamlabsTransition => streamlabs(StreamlabsTask::Transition),
        ActionType::StreamlabsScene => streamlabs(StreamlabsTask::Scene(needed(0, "Wybierz scenę.")?)),
        ActionType::StreamlabsSource => streamlabs(StreamlabsTask::Source { scene: needed(0, "Wybierz scenę.")?, source: needed(1, "Wybierz źródło.")?, shown: switch(line(2)) }),
        ActionType::StreamlabsMute => streamlabs(StreamlabsTask::Mute { source: needed(0, "Wybierz źródło dźwięku.")?, muted: switch(line(1)) }),
        ActionType::StreamlabsVolume => {
            let source = needed(0, "Wybierz źródło dźwięku.")?;
            Ok(adjust.map(|adjust| Task::Streamlabs(StreamlabsTask::Volume { source, adjust })))
        }
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{plan, plan_step, Motion};

    fn once(kind: ActionType, param: &str) -> Result<Option<Task>, String> { plan(&Action::new(kind, param), Motion::Once) }

    #[test]
    fn a_camera_is_turned_and_set() {
        let turn = |param: &str, motion| plan(&Action::new(ActionType::Camera, param), motion);
        let wanted = |part, adjust, picture| Ok(Some(Task::Camera(CameraTask::Turn { camera: "Cam".into(), part, adjust, picture })));
        assert_eq!(turn("Zoom\nCam\nPodgląd na Dialu", Motion::Steps(2)), wanted(CameraPart::Zoom, Adjust::By(10), true));
        assert_eq!(turn("Ciepło\nCam", Motion::Level { value: 40, change: 1 }), wanted(CameraPart::Warmth, Adjust::To(40), false));
        assert_eq!(plan(&Action { step: Some(1), ..Action::new(ActionType::Camera, "Ostrość\nCam") }, Motion::Steps(-3)), wanted(CameraPart::Focus, Adjust::By(-3), false));
        assert_eq!(once(ActionType::CameraSet, "Cam\n150\n\nauto\n-4"), Ok(Some(Task::Camera(CameraTask::Set { camera: "Cam".into(), values: vec![(CameraPart::Zoom, Some(150)), (CameraPart::Focus, None), (CameraPart::Warmth, Some(-4))] }))));
        for param in ["", "Cam", "Cam\nx"] { assert!(once(ActionType::CameraSet, param).is_err(), "{param}"); }
        assert_eq!(plan_step(&Action::new(ActionType::Camera, "Zoom"), Some(30)), Ok(Some(Task::Camera(CameraTask::Turn { camera: String::new(), part: CameraPart::Zoom, adjust: Adjust::To(30), picture: false }))));
    }

    #[test]
    fn twitch_gets_only_what_it_accepts() {
        let twitch = |kind, param: &str| once(kind, param).map(|task| match task { Some(Task::Twitch(task)) => task, other => panic!("{other:?}") });
        assert_eq!(twitch(ActionType::TwitchChat, " Hi\n all "), Ok(TwitchTask::Say("Hi all".into())));
        assert_eq!(twitch(ActionType::TwitchMode, "Powolny czat\nWłącz\n1"), Ok(TwitchTask::Mode { mode: ChatMode::Slow(3), on: Switch::On }));
        assert_eq!(twitch(ActionType::TwitchMode, ""), Ok(TwitchTask::Mode { mode: ChatMode::Followers(0), on: Switch::Toggle }));
        assert_eq!(twitch(ActionType::TwitchAd, "90 s"), Ok(TwitchTask::Advert(90)));
        assert_eq!(twitch(ActionType::TwitchClip, ""), Ok(TwitchTask::Clip(ClipLink::Copy)));
        assert_eq!(twitch(ActionType::TwitchMarker, ""), Ok(TwitchTask::Marker(String::new())));
        assert_eq!(twitch(ActionType::TwitchTitle, "\nChess"), Ok(TwitchTask::Describe { title: String::new(), category: "Chess".into() }));
        for (kind, param) in [(ActionType::TwitchChat, " \n".to_string()), (ActionType::TwitchChat, "x".repeat(501)), (ActionType::TwitchAd, "45 s".into()), (ActionType::TwitchTitle, "\n".into()), (ActionType::TwitchMarker, "x".repeat(141))] { assert!(once(kind, &param).is_err()); }
    }

    #[test]
    fn streamlabs_gets_names_and_switches() {
        let streamlabs = |kind, param: &str| once(kind, param).map(|task| match task { Some(Task::Streamlabs(task)) => task, other => panic!("{other:?}") });
        assert_eq!(streamlabs(ActionType::StreamlabsRecord, "Rozpocznij"), Ok(StreamlabsTask::Record(Switch::On)));
        // Names may have spaces at the ends.
        assert_eq!(streamlabs(ActionType::StreamlabsSource, "Gra \nKamera\nUkryj"), Ok(StreamlabsTask::Source { scene: "Gra ".into(), source: "Kamera".into(), shown: Switch::Off }));
        assert_eq!(plan(&Action::new(ActionType::StreamlabsVolume, "Mic"), Motion::Steps(-1)), Ok(Some(Task::Streamlabs(StreamlabsTask::Volume { source: "Mic".into(), adjust: Adjust::By(-2) }))));
        for (kind, param) in [(ActionType::StreamlabsScene, ""), (ActionType::StreamlabsSource, "Gra"), (ActionType::StreamlabsMute, ""), (ActionType::StreamlabsVolume, "")] { assert!(once(kind, param).is_err()); }
    }
}
