use crate::studio::{self, CameraTask, StreamlabsTask, TwitchTask};
use crate::windows::{self, KeptWindow, Place, Shape, WindowRef};
use crate::{parse_shortcut, Action, ActionType, Motion, MUTE_WHILE_HELD, TALK_WHILE_HELD};

/// Volume change for one step of a dial or a knob, in percent.
const VOLUME_STEP: i32 = 2;
/// Small changes of the brightness are hard to see, and a monitor needs a moment for each of them.
const BRIGHTNESS_STEP: i32 = 5;
const SIDEWAYS: &str = "W poziomie";
/// A fader sends up to 100 steps for a full slide, so its relative actions are slowed down.
const FADER_UNITS_PER_STEP: i32 = 4;
const ONLY_HELD: &str = "Ta akcja działa tylko wtedy, gdy trzymasz przycisk.";
/// One notch of the wheel is too little for a press.
const SCROLL_PRESS: i32 = 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VolumeTarget { System, ActiveProgram, Microphone }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Screens { All, Main, Pointer }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Adjust {
    /// Percent points.
    By(i32),
    /// Percent, 0 to 100.
    To(u8),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Switch { Toggle, On, Off }

/// Ways to end the work with the computer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Leave { TurnOff, Restart, SignOut }

/// What takes all keys for a while.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Sheet { Windows, Clips, Games, Tabs }

/// Records games all the time and saves the last moments when it is asked to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Recorder { Nvidia, Medal, GameBar, Other }

/// Their names on the list, with the shortcuts that they have at first.
/// The last line of a clip action that only opens the folder.
const OPEN_CLIPS: &str = "folder";
const RECORDERS: [(&str, Recorder, &str); 4] = [("NVIDIA", Recorder::Nvidia, "Alt + F10"), ("Medal", Recorder::Medal, "F8"), ("Game Bar", Recorder::GameBar, "Win + Alt + G"), ("Inny program", Recorder::Other, "")];

/// For OBS Studio. Scenes and sources are known by their names.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ObsTask {
    Record(Switch),
    /// Pauses the recording or resumes it.
    Pause,
    Stream(Switch),
    Camera(Switch),
    /// Keeps the last moments in memory.
    Replay(Switch),
    /// Writes these moments to a file.
    SaveReplay,
    Scene(String),
    /// The scene may also be a group.
    Source { scene: String, source: String, shown: Switch },
    Mute { input: String, muted: Switch },
    Volume { input: String, adjust: Adjust },
    /// The mode in which a scene is prepared before it is shown.
    Studio(Switch),
    /// Prepares a scene in the studio mode.
    Preview(String),
    /// `None` is the transition that is chosen in OBS. With `run` the prepared scene is shown at once.
    Transition { name: Option<String>, run: bool },
    /// Goes through the scenes, on air or in the preview.
    Scenes { steps: i32, preview: bool },
    /// The source may also be a scene.
    Filter { source: String, filter: String, on: Switch },
    Collection(String),
    Profile(String),
    Media { input: String, step: MediaStep },
    /// A picture of a source, or of the scene on air. The program gives it a name for its file.
    Shot { source: Option<String>, name: String },
    Split,
    Chapter(Option<String>),
    Refresh(String),
    Hotkey(String),
    Text { input: String, text: String },
    /// `None` opens it in a window.
    Projector { view: ObsView, monitor: Option<String> },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MediaStep { Toggle, Restart, Stop, Next, Previous }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ObsView { Program, Preview, All }

/// For Home Assistant. Entities are known by ids such as `light.desk`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HomeTask {
    Switch { entity: String, on: Switch },
    /// A scene, a script, an automation or a button.
    Run(String),
    /// Any action, with its data as JSON.
    Service { domain: String, service: String, data: String },
    Level { entity: String, adjust: Adjust },
}

/// For the track that Spotify is playing. Playlists are known by their ids.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SpotifyTask {
    Like, Add(String), Remove, Play(String),
    /// Plays on another device, or on the next one of the list. The id may change, so the name is known as well.
    Device(Option<(String, String)>),
    /// Of the device that plays.
    Volume(Adjust),
}

/// For the sessions of Claude Code.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ClaudeTask {
    /// Shows the window of a session, by its place on the list or of the one that needs the user the most.
    Show(Option<usize>),
    /// Chooses an answer by its place, or leaves the question to the window of Claude.
    Answer(Option<usize>),
    /// Another session on the screens that show the most urgent one.
    Browse(Adjust),
    /// Writes a prompt to a session that waits for the user. The place is as in `Show`.
    Prompt { place: Option<usize>, text: String },
    /// Interrupts a session in a terminal. Without a place it is the one that has started working last.
    Stop(Option<usize>),
    /// Opens a new session in a folder, in the application of Claude or in a terminal.
    New { folder: String, terminal: bool, text: String },
}

/// For the WhatsApp application.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum WhatsAppTask {
    Show,
    /// Opens the chat with a number that has only digits, and writes the text there without sending it.
    Chat { number: String, text: String },
    /// Presses a shortcut in its window.
    Keys(Vec<u16>),
}

/// Shortcuts of WhatsApp for Windows, from its help pages: https://faq.whatsapp.com/6204576529560565. The same names are in `src/whatsapp.ts`.
/// Blocking a person is left out, because one wrong press would be hard to notice.
const WHATSAPP_KEYS: [(&str, &str); 16] = [
    ("Nowy czat", "Ctrl + Alt + N"), ("Szukaj", "Ctrl + Alt + /"), ("Szukaj w czacie", "Ctrl + Shift + F"), ("Następny czat", "Ctrl + ]"), ("Poprzedni czat", "Ctrl + ["),
    ("Zamknij czat", "Esc"), ("Oznacz jako nieprzeczytany", "Ctrl + Shift + U"), ("Wycisz czat", "Ctrl + Shift + M"), ("Archiwizuj czat", "Ctrl + Shift + A"), ("Przypnij czat", "Ctrl + Alt + Shift + P"),
    ("Informacje o czacie", "Alt + I"), ("Odpowiedz", "Alt + R"), ("Nagraj wiadomość głosową", "Ctrl + Alt + Shift + R"), ("Nowa grupa", "Ctrl + Shift + N"), ("Ustawienia WhatsApp", "Alt + S"), ("Zablokuj aplikację", "Alt + L"),
];

/// Places of sessions and of answers. The same texts are in `src/claude.ts`.
const SESSIONS: [&str; 6] = ["Najpilniejsza", "Pierwsza", "Druga", "Trzecia", "Czwarta", "Piąta"];
/// In the place of `Najpilniejsza` for interrupting, because the most urgent session does not work.
const WORKING: &str = "Pracująca";
/// Where a new session opens. Without a choice it is the application.
const TERMINAL: &str = "Terminal";
/// The page of the user's account that shows the limits.
const USAGE_PAGE: &str = "https://claude.ai/settings/usage";
const CODEX_USAGE_PAGE: &str = "https://chatgpt.com/codex/settings/usage";
/// The same texts are in src/assistants.ts.
const ASSISTANTS: [(&str, Option<&str>); 4] = [("Wybrany asystent", None), ("Claude", Some("claude")), ("ChatGPT", Some("codex")), ("Gemini", Some("gemini"))];
const ANSWERS: [&str; 5] = ["Pierwsza", "Druga", "Trzecia", "Czwarta", "W oknie Claude"];

/// What the executor has to do. Everything the user typed is already checked here.
/// What another press does while the sound still plays.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Again { Stop, Restart, Together }

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Task {
    Open { target: String, arguments: String },
    /// Shows the window of the program, or starts it when it has none. With `again`, a program that is already in front shows its next window or puts its only one away.
    Show { target: String, arguments: String, again: bool },
    OpenFolder(String),
    PowerShell(String),
    /// Headers as `Name: value`.
    Http { method: String, headers: Vec<String>, address: String, body: String },
    Shortcut(Vec<u16>),
    /// The same, as a physical keyboard does it.
    GameShortcut(Vec<u16>),
    /// Only presses the keys, or only releases them.
    HoldKeys { keys: Vec<u16>, down: bool, game: bool },
    WhatsApp(WhatsAppTask),
    Text(String),
    /// Puts the text on the clipboard.
    CopyText(String),
    PlayPause,
    StopMedia,
    PreviousTrack,
    NextTrack,
    /// Turns it on or off.
    Shuffle,
    /// The whole list, one track, or nothing, by turns.
    Repeat,
    /// By seconds, or to a percent of the song.
    Seek(Adjust),
    /// Plays a file, or stops it when it is still playing.
    Sound { path: String, /** Percent. */ volume: u8, again: Again, /** Empty means the one that Windows uses. */ device: String },
    StopSounds,
    /// On means that nobody can hear the user.
    MuteMicrophone(Switch),
    /// Makes a device the default one: the first, or the second while the first is in use. Without names it is the next one on the list.
    SoundDevice { input: bool, first: String, second: String },
    Volume(VolumeTarget, Adjust),
    /// File name of the program, for example `Spotify.exe`.
    ProgramVolume(String, Adjust),
    /// Every program with sound but these, in lower case. The plan does not know them, so the caller fills them in.
    OtherPrograms { except: Vec<String>, adjust: Adjust },
    /// File name of the program.
    MuteProgram(String, Switch),
    Brightness(Screens, Adjust),
    /// Speakers built into the monitors.
    MonitorVolume(Screens, Adjust),
    /// The next thing that turning the knob does. The window knows the list.
    NextTurn,
    /// Input of an external monitor, counted from 1. With two inputs they take turns.
    /// Another input of the same monitor, once the turning stops.
    TurnInput { monitor: usize, inputs: Vec<u8>, steps: i32 },
    /// Whether programs choose the profile.
    AutoProfiles(Switch),
    /// Darker screens and lights, and the theme for the night.
    NightMode(Switch),
    MonitorInput { monitor: usize, first: u8, second: Option<u8> },
    /// Screens and lights of the modules. The window knows how they are set.
    ModuleBrightness { screens: bool, lights: bool, adjust: Adjust },
    /// Turns the lights on or off, or changes their effect or color.
    ModuleLight(String),
    /// Mutes the computer and hides the windows, or brings them back.
    Away,
    Obs(ObsTask),
    Home(HomeTask),
    Spotify(SpotifyTask),
    Claude(ClaudeTask),
    Camera(CameraTask),
    Twitch(TwitchTask),
    Streamlabs(StreamlabsTask),
    /// The dial shows the playlists. Without a movement it opens them, or plays the one that it shows.
    Playlists(Option<Adjust>),
    Lock,
    Suspend { hibernate: bool },
    /// After a countdown. The next one stops it.
    Leave(Leave),
    /// Moves the window in front.
    PlaceWindow(Place),
    /// Puts the windows where they were. The others stay or go to the taskbar.
    WindowSet { others_away: bool, windows: Vec<KeptWindow> },
    ShowWindow(WindowRef),
    /// A large picture of a window for as long as the control is held. Without a window it goes away.
    PeekWindow(Option<WindowRef>),
    OpenSheet(Sheet),
    /// Opens the assistant in the window, of one provider or of the chosen one. With a movement it only chooses.
    Assistant { provider: Option<&'static str>, adjust: Option<Adjust> },
    /// Goes to a game that runs, or starts it: a link of its store, a file or an entry of the Start menu.
    Game(String),
    /// Puts a copied thing back and pastes it. The newest one is the first.
    PasteClip(usize),
    /// Keeps a copied thing on the list, or lets it go again.
    PinClip(usize),
    /// A key shows its other side, or the usual one again.
    OtherSide,
    /// An empty key gets the page, the folder or the program in front.
    KeepPlace,
    /// Goes to a tab that has the page, or opens it.
    ShowPage { address: String, title: String },
    /// Ready only when the file is there.
    SaveClip { recorder: Recorder, keys: Vec<u16>, folder: Option<String> },
    /// The folder where the clips are.
    OpenClips { recorder: Recorder, folder: Option<String> },
    /// Empties the clipboard and the list. Pinned things stay.
    ClearClips,
    /// Known by the text that the list of tabs has given.
    ShowTab(String),
    CloseTab(String),
    /// Another tab on the dial.
    BrowseTabs(Adjust),
    /// Another view of the weather, the meeting of the calendar, or a fresh value. The window does it, because it knows what is shown.
    Feed,
    /// Records the keyboard, then each step of the dial repeats it.
    Crank,
    /// Up is positive.
    Scroll(i32),
    /// To the right when positive.
    ScrollSideways(i32),
    /// Closer is positive.
    Zoom(i32),
    /// Right arrow is positive.
    Arrow(i32),
    SwitchProfile(String),
    /// Page id, or `root`, `next`, `previous`, `parent`.
    /// `start` is the task that starts a program.
    OpenPage { page: String, start: Option<Box<Task>> },
    /// The dial shows the prompts. The window reads them, as they are in the action.
    Prompts(String),
    /// Id of the macro.
    RunMacro(String),
    /// Starts or pauses the timer or the stopwatch of the control, or starts it over.
    Timer { reset: bool },
}

/// Minutes of work, of a break and of the long break, and how many times the work comes before it. Empty means the usual ones. The same is in `src/widgets.ts`.
fn is_pomodoro(param: &str) -> bool {
    let numbers: Vec<Option<u32>> = param.split_whitespace().map(|number| number.parse().ok()).collect();
    numbers.is_empty() || (numbers.len() == 4 && numbers.iter().zip([180, 60, 120, 12]).all(|(number, most)| number.is_some_and(|number| (1..=most).contains(&number))))
}

/// A calendar may have several, one in a line.
fn is_address(text: &str) -> bool {
    let mut lines = text.lines().map(str::trim).filter(|line| !line.is_empty()).peekable();
    lines.peek().is_some() && lines.all(|line| ["https://", "http://", "webcal://"].iter().any(|start| line.to_lowercase().strip_prefix(start).is_some_and(|rest| !rest.is_empty())))
}

/// Longer times do not fit on a key.
const TIMER_SECONDS: std::ops::RangeInclusive<u32> = 1..=599 * 60 + 59;

/// Minutes, or minutes and seconds as `1:30`. The same is in `src/widgets.ts`.
fn timer_seconds(param: &str) -> Option<u32> {
    let (minutes, seconds) = param.split_once(':').unwrap_or((param, "0"));
    let (minutes, seconds) = (minutes.trim().parse::<u32>().ok()?, seconds.trim().parse::<u32>().ok().filter(|seconds| *seconds < 60)?);
    minutes.checked_mul(60)?.checked_add(seconds).filter(|all| TIMER_SECONDS.contains(all))
}

/// `Ok(None)` means that this movement has no effect yet.
pub fn plan(action: &Action, motion: Motion) -> Result<Option<Task>, String> {
    if let (ActionType::Keys, Motion::Held(down)) = (action.kind, motion) {
        return Ok(Some(Task::HoldKeys { keys: parse_shortcut(action.param.as_deref().unwrap_or_default())?, down, game: action.game }));
    }
    let task = usual(action, motion)?;
    Ok(match task { Some(Task::Shortcut(keys)) if action.game => Some(Task::GameShortcut(keys)), task => task })
}

fn usual(action: &Action, motion: Motion) -> Result<Option<Task>, String> {
    let param = action.param.as_deref().unwrap_or_default().trim();
    // Names from OBS may have spaces at the ends. Several settings are kept in lines.
    let line = |index| action.param.as_deref().unwrap_or_default().split('\n').nth(index).filter(|text| !text.is_empty()).map(String::from);
    let required = |message: &str| if param.is_empty() { Err(message.to_string()) } else { Ok(param.to_string()) };
    // Zero would turn the knob off, and much more than this cannot be controlled.
    let step = |usual: i32| action.step.map_or(usual, |step| i32::from(step.clamp(1, 25)));
    let adjust = match motion {
        Motion::Steps(steps) => Some(Adjust::By(steps * step(VOLUME_STEP))),
        Motion::Level { value, .. } => Some(Adjust::To(value.min(100))),
        Motion::Once | Motion::Reset | Motion::Held(_) => None,
    };
    let volume = |target| adjust.map(|adjust| Task::Volume(target, adjust));
    let moved = match motion {
        Motion::Steps(steps) => steps,
        Motion::Level { value, change } => crossed_steps(value, change),
        Motion::Once | Motion::Reset | Motion::Held(_) => 0,
    };
    let steps = |task: fn(i32) -> Task| (moved != 0).then(|| task(moved));
    // Once for a movement, also a fast one, because these are easy to overdo.
    let either = |back: &str, forward: &str| match moved.signum() {
        -1 => either_shortcut(back),
        1 => either_shortcut(forward),
        _ => Ok(None),
    };

    let shortcut = |keys: &str| parse_shortcut(keys).map(|keys| Some(Task::Shortcut(keys)));

    Ok(match action.kind {
        ActionType::App => Some(program(&required("Wybierz program.")?, action.running, true)?),
        ActionType::Game => Some(if param.is_empty() { Task::OpenSheet(Sheet::Games) } else { Task::Game(game_start(param)?) }),
        ActionType::Folder => Some(Task::OpenFolder(unquote(&required("Wybierz folder.")?))),
        ActionType::Web if action.running => Some(Task::ShowPage { address: web_address(&required("Wpisz adres strony.")?)?, title: action.name.clone().unwrap_or_default() }),
        ActionType::Web => Some(Task::Open { target: web_address(&required("Wpisz adres strony.")?)?, arguments: String::new() }),
        ActionType::Http => Some(http_request(action.param.as_deref().unwrap_or_default())?),
        ActionType::Script => {
            let file = unquote(&required("Wybierz plik skryptu.")?);
            Some(if file.to_lowercase().ends_with(".ps1") { Task::PowerShell(file) } else { Task::Open { target: file, arguments: String::new() } })
        }
        ActionType::Text => { required("Wpisz tekst.")?; action.param.clone().map(Task::Text) }
        ActionType::CopyText => { required("Wpisz tekst.")?; action.param.clone().map(Task::CopyText) }
        ActionType::Keys => Some(Task::Shortcut(parse_shortcut(param)?)),
        ActionType::Play | ActionType::Song => Some(Task::PlayPause),
        ActionType::Stop => Some(Task::StopMedia),
        ActionType::Previous => Some(Task::PreviousTrack),
        ActionType::Next | ActionType::SpotifyQueue => Some(Task::NextTrack),
        ActionType::Shuffle => Some(Task::Shuffle),
        ActionType::Repeat => Some(Task::Repeat),
        ActionType::Seek => {
            let step = match param { "10 s" => 10, "30 s" => 30, _ => 5 };
            let adjust = if let Motion::Steps(steps) = motion { Some(Adjust::By(steps * step)) } else { adjust };
            adjust.map(Task::Seek)
        }
        ActionType::Sound => Some(Task::Sound {
            path: unquote(line(0).as_deref().map(str::trim).filter(|path| !path.is_empty()).ok_or("Wybierz plik dźwięku.")?),
            volume: line(1).and_then(|text| text.trim().parse().ok()).filter(|volume| *volume <= 100).unwrap_or(100),
            again: match line(2).as_deref() { Some("Gra od początku") => Again::Restart, Some("Gra razem z poprzednim") => Again::Together, _ => Again::Stop },
            device: line(3).unwrap_or_default(),
        }),
        ActionType::StopSounds => Some(Task::StopSounds),
        ActionType::AutoProfiles => Some(Task::AutoProfiles(switch(param))),
        ActionType::NightMode => Some(Task::NightMode(switch(param))),
        ActionType::Undo => shortcut("Ctrl + Z")?,
        // Graphics programs use the other one.
        ActionType::Redo => shortcut(if param == "Ctrl + Shift + Z" { param } else { "Ctrl + Y" })?,
        ActionType::Copy => shortcut("Ctrl + C")?,
        ActionType::Cut => shortcut("Ctrl + X")?,
        ActionType::Paste => shortcut("Ctrl + V")?,
        ActionType::Desktop => shortcut(match param { "Poprzedni" => "Ctrl + Win + Left", "Pokaż pulpit" => "Win + D", _ => "Ctrl + Win + Right" })?,
        ActionType::Screenshot => shortcut(match param { "Cały ekran do pliku" => "Win + PrintScreen", "Aktywne okno do schowka" => "Alt + PrintScreen", _ => "Win + Shift + S" })?,
        ActionType::ZoomIn => Some(Task::Zoom(1)),
        ActionType::ZoomOut => Some(Task::Zoom(-1)),
        ActionType::ScrollUp => Some(Task::Scroll(SCROLL_PRESS)),
        ActionType::ScrollDown => Some(Task::Scroll(-SCROLL_PRESS)),
        ActionType::Mute => Some(Task::MuteMicrophone(match (param, motion) {
            (TALK_WHILE_HELD, Motion::Held(down)) => if down { Switch::Off } else { Switch::On },
            (MUTE_WHILE_HELD, Motion::Held(down)) => if down { Switch::On } else { Switch::Off },
            (TALK_WHILE_HELD | MUTE_WHILE_HELD, _) => return Err(ONLY_HELD.into()),
            _ => switch(param),
        })),
        ActionType::SoundDevice => Some(Task::SoundDevice { input: line(0).as_deref() == Some("Mikrofon"), first: line(1).unwrap_or_default(), second: line(2).unwrap_or_default() }),
        ActionType::Profile => Some(Task::SwitchProfile(required("Wybierz profil.")?)),
        ActionType::Page | ActionType::KeyFolder => {
            let start = action.start.as_deref().map(str::trim).filter(|start| !start.is_empty()).map(|start| program(start, action.running, false).map(Box::new)).transpose()?;
            Some(Task::OpenPage { page: required("Wybierz stronę.")?, start })
        }
        ActionType::PageTurn => match motion {
            // A fader has a place for every page.
            Motion::Level { value, .. } => Some(Task::OpenPage { page: format!("at-{value}"), start: None }),
            _ => match moved.signum() { -1 => Some(Task::OpenPage { page: "previous".into(), start: None }), 1 => Some(Task::OpenPage { page: "next".into(), start: None }), _ => None },
        },
        ActionType::OtherSide => Some(Task::OtherSide),
        ActionType::KeepPlace => Some(Task::KeepPlace),
        ActionType::ClipSave => {
            let wanted = line(0).unwrap_or_else(|| RECORDERS[0].0.into());
            let (_, recorder, usual) = RECORDERS.into_iter().find(|(name, ..)| *name == wanted).ok_or("Wybierz program nagrywający z listy.")?;
            let folder = line(2).map(|folder| unquote(&folder));
            if line(3).is_some_and(|what| what == OPEN_CLIPS) { return Ok(Some(Task::OpenClips { recorder, folder })); }
            let keys = line(1).unwrap_or_else(|| usual.into());
            if keys.is_empty() { return Err("Wpisz skrót, którym ten program zapisuje klip.".into()); }
            Some(Task::SaveClip { recorder, keys: parse_shortcut(&keys)?, folder })
        }
        ActionType::Screen | ActionType::HaShow | ActionType::ObsStats => None,
        ActionType::Timer if timer_seconds(param).is_none() => return Err("Ustaw czas od 1 sekundy do 599 minut.".into()),
        ActionType::Pomodoro if !is_pomodoro(param) => return Err("Ustaw czasy pracy i przerw.".into()),
        ActionType::Weather if line(2).is_none() => return Err("Wyszukaj i wybierz miejscowość.".into()),
        ActionType::Calendar if !is_address(param) => return Err("Wklej adres kalendarza w formacie iCal.".into()),
        ActionType::WebValue if !is_address(&line(0).unwrap_or_default()) => return Err("Wpisz adres, który zaczyna się od https:// lub http://.".into()),
        ActionType::ScriptValue if line(0).is_none_or(|command| command.trim().is_empty()) => return Err("Wpisz polecenie.".into()),
        ActionType::Weather | ActionType::Calendar | ActionType::WebValue | ActionType::ScriptValue => Some(Task::Feed),
        // The window knows which gauge this key shows, as with timers.
        ActionType::Gauges | ActionType::Timer | ActionType::Stopwatch | ActionType::Pomodoro => Some(Task::Timer { reset: motion == Motion::Reset }),
        ActionType::AppVolume => {
            let name = program_file(&required("Wybierz program.")?)?;
            adjust.map(|adjust| Task::ProgramVolume(name, adjust))
        }
        ActionType::MuteProgram => Some(Task::MuteProgram(program_file(&required("Wybierz program.")?)?, Switch::Toggle)),
        ActionType::Away => Some(Task::Away),
        ActionType::OtherVolume => adjust.map(|adjust| Task::OtherPrograms { except: Vec::new(), adjust }),
        ActionType::Volume => volume(if param == "Aktywny program" { VolumeTarget::ActiveProgram } else { VolumeTarget::System }),
        ActionType::Microphone => volume(VolumeTarget::Microphone),
        ActionType::Brightness => {
            let screens = match param { "Główny ekran" => Screens::Main, "Ekran z kursorem" => Screens::Pointer, _ => Screens::All };
            let adjust = if let Motion::Steps(steps) = motion { Some(Adjust::By(steps * step(BRIGHTNESS_STEP))) } else { adjust };
            adjust.map(|adjust| Task::Brightness(screens, adjust))
        }
        ActionType::MonitorVolume => {
            let screens = match param { "Główny ekran" => Screens::Main, "Ekran z kursorem" => Screens::Pointer, _ => Screens::All };
            adjust.map(|adjust| Task::MonitorVolume(screens, adjust))
        }
        ActionType::NextTurn => Some(Task::NextTurn),
        ActionType::ModuleBrightness => {
            let adjust = if let Motion::Steps(steps) = motion { Some(Adjust::By(steps * step(BRIGHTNESS_STEP))) } else { adjust };
            adjust.map(|adjust| Task::ModuleBrightness { screens: param != "Podświetlenie", lights: param != "Ekrany", adjust })
        }
        ActionType::ModuleLight => Some(Task::ModuleLight(param.into())),
        ActionType::MonitorInput => {
            let number = |index| line(index).and_then(|text| text.trim().parse::<u8>().ok()).filter(|number| *number > 0);
            let second = match line(2) { None => None, Some(_) => Some(number(2).ok_or("Wybierz wejście monitora.")?) };
            Some(Task::MonitorInput { monitor: number(0).unwrap_or(1).into(), first: number(1).ok_or("Wybierz wejście monitora.")?, second })
        }
        ActionType::TurnInput => {
            let inputs: Vec<u8> = param.lines().skip(1).filter_map(|text| text.trim().parse().ok()).filter(|number| *number > 0).collect();
            if inputs.len() < 2 { return Err("Wybierz przynajmniej dwa wejścia monitora.".into()); }
            let monitor = line(0).and_then(|text| text.trim().parse::<usize>().ok()).filter(|number| *number > 0).unwrap_or(1);
            (moved != 0).then_some(Task::TurnInput { monitor, inputs, steps: moved.signum() })
        }
        ActionType::Lock => Some(Task::Lock),
        ActionType::Sleep => Some(Task::Suspend { hibernate: param == "Hibernuj" }),
        ActionType::Shutdown => Some(Task::Leave(match param { "Uruchom ponownie" => Leave::Restart, "Wyloguj" => Leave::SignOut, _ => Leave::TurnOff })),
        ActionType::PlaceWindow => Some(Task::PlaceWindow(Place::read(param)?)),
        ActionType::WindowSet => { let (others_away, windows) = windows::read_set(param)?; Some(Task::WindowSet { others_away, windows }) }
        ActionType::Windows => Some(Task::OpenSheet(Sheet::Windows)),
        ActionType::WindowView => Some(Task::ShowWindow(WindowRef::read(param)?)),
        ActionType::PeekWindow => {
            let window = WindowRef::read(param)?;
            match motion {
                Motion::Held(down) => Some(Task::PeekWindow(down.then_some(window))),
                _ => return Err(ONLY_HELD.into()),
            }
        }
        ActionType::ScreenPart => { let (shape, _) = windows::read_part(param)?; if let Shape::Window(window) = shape { Some(Task::ShowWindow(window)) } else { None } }
        ActionType::Clips => match param { "" => Some(Task::OpenSheet(Sheet::Clips)),
            "clear" => Some(Task::ClearClips),
            _ => {
                let place = line(0).unwrap_or_default().parse().map_err(|_| "Nie ma już tej skopiowanej rzeczy.")?;
                Some(if line(1).as_deref() == Some("pin") { Task::PinClip(place) } else { Task::PasteClip(place) })
            }
        },
        ActionType::Crank => Some(Task::Crank),
        ActionType::Tabs => match line(0) {
            None => Some(Task::OpenSheet(Sheet::Tabs)),
            Some(tab) => Some(if line(1).as_deref() == Some("close") { Task::CloseTab(tab) } else { Task::ShowTab(tab) }),
        },
        ActionType::TabTurn => match motion {
            Motion::Steps(steps) => Some(Task::BrowseTabs(Adjust::By(steps))),
            Motion::Level { value, .. } => Some(Task::BrowseTabs(Adjust::To(value))),
            _ => None,
        },
        ActionType::Scroll if param == SIDEWAYS => steps(Task::ScrollSideways),
        ActionType::Scroll => steps(|steps| Task::Scroll(-steps)),
        ActionType::Zoom => steps(Task::Zoom),
        ActionType::Timeline => steps(Task::Arrow),
        ActionType::TurnTrack => match moved.signum() { -1 => Some(Task::PreviousTrack), 1 => Some(Task::NextTrack), _ => None },
        ActionType::TurnUndo => either("Ctrl + Z", "Ctrl + Y")?,
        ActionType::TurnDesktop => either("Ctrl + Win + Left", "Ctrl + Win + Right")?,
        ActionType::TurnKeys => {
            let (back, forward) = param.split_once('|').unwrap_or((param, ""));
            if back.trim().is_empty() && forward.trim().is_empty() { return Err("Ustaw skrót klawiszowy.".into()); }
            // Both are checked, so that a mistake shows before anything is turned.
            either_shortcut(back)?;
            either_shortcut(forward)?;
            either(back, forward)?
        }
        ActionType::Macro => Some(Task::RunMacro(required("Wybierz makro.")?)),
        ActionType::Record => Some(Task::Obs(ObsTask::Record(switch(param)))),
        ActionType::RecordPause => Some(Task::Obs(ObsTask::Pause)),
        ActionType::Stream => Some(Task::Obs(ObsTask::Stream(switch(param)))),
        ActionType::VirtualCamera => Some(Task::Obs(ObsTask::Camera(switch(param)))),
        ActionType::ReplayBuffer => Some(Task::Obs(ObsTask::Replay(switch(param)))),
        ActionType::ReplaySave => Some(Task::Obs(ObsTask::SaveReplay)),
        ActionType::Scene => Some(Task::Obs(ObsTask::Scene(line(0).ok_or("Wybierz scenę.")?))),
        ActionType::SourceVisibility => Some(Task::Obs(ObsTask::Source { scene: line(0).ok_or("Wybierz scenę.")?, source: line(1).ok_or("Wybierz źródło.")?, shown: switch(&line(2).unwrap_or_default()) })),
        ActionType::ObsMute => Some(Task::Obs(ObsTask::Mute { input: line(0).ok_or("Wybierz źródło dźwięku.")?, muted: switch(&line(1).unwrap_or_default()) })),
        ActionType::ObsVolume => {
            let input = line(0).ok_or("Wybierz źródło dźwięku.")?;
            adjust.map(|adjust| Task::Obs(ObsTask::Volume { input, adjust }))
        }
        ActionType::ObsStudio => Some(Task::Obs(ObsTask::Studio(switch(param)))),
        ActionType::ObsPreview => Some(Task::Obs(ObsTask::Preview(line(0).ok_or("Wybierz scenę.")?))),
        ActionType::ObsTransition => {
            let (name, run) = (line(0), line(1).as_deref() != Some("Tylko wybierz"));
            if name.is_none() && !run { return Err("Wybierz przejście.".into()); }
            Some(Task::Obs(ObsTask::Transition { name, run }))
        }
        ActionType::ObsScenes => (moved != 0).then_some(Task::Obs(ObsTask::Scenes { steps: moved.signum(), preview: param == "W podglądzie" })),
        ActionType::ObsFilter => Some(Task::Obs(ObsTask::Filter { source: line(0).ok_or("Wybierz źródło.")?, filter: line(1).ok_or("Wybierz filtr.")?, on: switch(&line(2).unwrap_or_default()) })),
        ActionType::ObsCollection => Some(Task::Obs(ObsTask::Collection(line(0).ok_or("Wybierz kolekcję scen.")?))),
        ActionType::ObsProfile => Some(Task::Obs(ObsTask::Profile(line(0).ok_or("Wybierz profil OBS.")?))),
        ActionType::ObsMedia => Some(Task::Obs(ObsTask::Media { input: line(0).ok_or("Wybierz źródło.")?, step: match line(1).as_deref() {
            Some("Od początku") => MediaStep::Restart,
            Some("Zatrzymaj") => MediaStep::Stop,
            Some("Następny") => MediaStep::Next,
            Some("Poprzedni") => MediaStep::Previous,
            _ => MediaStep::Toggle,
        } })),
        ActionType::ObsScreenshot => Some(Task::Obs(ObsTask::Shot { source: line(0), name: String::new() })),
        ActionType::ObsSplit => Some(Task::Obs(ObsTask::Split)),
        ActionType::ObsChapter => Some(Task::Obs(ObsTask::Chapter(line(0)))),
        ActionType::ObsRefresh => Some(Task::Obs(ObsTask::Refresh(line(0).ok_or("Wybierz źródło.")?))),
        ActionType::ObsHotkey => Some(Task::Obs(ObsTask::Hotkey(line(0).ok_or("Wybierz skrót z OBS.")?))),
        // The text may be empty, which clears the source, and it may have more lines.
        ActionType::ObsText => Some(Task::Obs(ObsTask::Text { input: line(0).ok_or("Wybierz źródło.")?, text: action.param.as_deref().unwrap_or_default().split_once('\n').map(|(_, text)| text.into()).unwrap_or_default() })),
        ActionType::ObsProjector => Some(Task::Obs(ObsTask::Projector { view: match line(0).as_deref() { Some("Podgląd") => ObsView::Preview, Some("Wszystkie sceny") => ObsView::All, _ => ObsView::Program }, monitor: line(1) })),
        ActionType::HaSwitch => Some(Task::Home(HomeTask::Switch { entity: entity(line(0))?, on: switch(&line(1).unwrap_or_default()) })),
        ActionType::HaRun => Some(Task::Home(HomeTask::Run(entity(line(0))?))),
        ActionType::HaLevel => {
            let entity = entity(line(0))?;
            let adjust = if let Motion::Steps(steps) = motion { Some(Adjust::By(steps * step(BRIGHTNESS_STEP))) } else { adjust };
            adjust.map(|adjust| Task::Home(HomeTask::Level { entity, adjust }))
        }
        ActionType::HaService => {
            let (name, data) = param.split_once('\n').unwrap_or((param, ""));
            if name.trim().is_empty() { return Err("Wpisz nazwę akcji Home Assistant.".into()); }
            let (domain, service) = home_name(name.trim()).ok_or("Wpisz nazwę akcji z kropką, na przykład light.turn_on.")?;
            Some(Task::Home(HomeTask::Service { domain, service, data: data.trim().into() }))
        }
        // The camera has steps like the brightness of a screen.
        ActionType::Camera => return studio::plan(action, if let Motion::Steps(steps) = motion { Some(Adjust::By(steps * step(BRIGHTNESS_STEP))) } else { adjust }),
        ActionType::CameraSet | ActionType::TwitchViewers | ActionType::TwitchChat | ActionType::TwitchClear | ActionType::TwitchMode | ActionType::TwitchAd | ActionType::TwitchMarker | ActionType::TwitchClip | ActionType::TwitchTitle | ActionType::StreamlabsRecord | ActionType::StreamlabsStream | ActionType::StreamlabsReplay | ActionType::StreamlabsReplaySave | ActionType::StreamlabsStudio | ActionType::StreamlabsTransition | ActionType::StreamlabsScene | ActionType::StreamlabsSource | ActionType::StreamlabsMute | ActionType::StreamlabsVolume => return studio::plan(action, adjust),
        ActionType::SpotifyLike => Some(Task::Spotify(SpotifyTask::Like)),
        ActionType::SpotifyRemove => Some(Task::Spotify(SpotifyTask::Remove)),
        ActionType::SpotifyAdd => Some(Task::Spotify(SpotifyTask::Add(playlist(param)?))),
        ActionType::SpotifyPlay => Some(Task::Spotify(SpotifyTask::Play(playlist(param)?))),
        ActionType::SpotifyDevice => Some(Task::Spotify(SpotifyTask::Device(line(0).map(|id| (id, line(1).unwrap_or_default()))))),
        ActionType::SpotifyVolume => adjust.map(|adjust| Task::Spotify(SpotifyTask::Volume(adjust))),
        ActionType::ClaudeSession => Some(Task::Claude(ClaudeTask::Show(session_place(param)?))),
        ActionType::ClaudePrompt => {
            // Not trimmed: an empty first line is the most urgent session.
            let param = action.param.as_deref().unwrap_or_default();
            let (place, text) = param.split_once('\n').unwrap_or((param, ""));
            Some(Task::Claude(ClaudeTask::Prompt { place: session_place(place.trim())?, text: one_line(text).ok_or("Wpisz polecenie dla Claude.")? }))
        }
        ActionType::ClaudePick => {
            let param = action.param.as_deref().unwrap_or_default();
            let (place, texts) = param.split_once('\n').unwrap_or((param, ""));
            session_place(place.trim())?;
            if one_line(texts).is_none() { return Err("Wpisz przynajmniej jedno polecenie.".into()); }
            Some(Task::Prompts(param.into()))
        }
        ActionType::ClaudeStop => Some(Task::Claude(ClaudeTask::Stop(if param == WORKING { None } else { session_place(param)? }))),
        ActionType::ClaudeNew => {
            let mut parts = param.splitn(3, '\n');
            let folder = unquote(parts.next().unwrap_or_default().trim());
            if !is_local_folder(&folder) { return Err("Wybierz folder projektu na tym komputerze.".into()); }
            let terminal = parts.next().is_some_and(|place| place.trim() == TERMINAL);
            Some(Task::Claude(ClaudeTask::New { folder, terminal, text: one_line(parts.next().unwrap_or_default()).unwrap_or_default() }))
        }
        ActionType::WhatsappUnread => Some(Task::WhatsApp(WhatsAppTask::Show)),
        ActionType::WhatsappKeys => {
            let keys = if param.is_empty() { WHATSAPP_KEYS[0].1 } else { WHATSAPP_KEYS.iter().find(|(name, _)| *name == param).ok_or("Wybierz skrót z listy.")?.1 };
            Some(Task::WhatsApp(WhatsAppTask::Keys(parse_shortcut(keys)?)))
        }
        ActionType::WhatsappChat => {
            let (number, text) = param.split_once('\n').unwrap_or((param, ""));
            Some(Task::WhatsApp(WhatsAppTask::Chat { number: phone_number(number)?, text: text.trim().into() }))
        }
        ActionType::ClaudeLimit => Some(Task::Open { target: if param.starts_with("ChatGPT") { CODEX_USAGE_PAGE } else { USAGE_PAGE }.into(), arguments: String::new() }),
        ActionType::Assistant => {
            let provider = if param.is_empty() { None } else { ASSISTANTS.iter().find(|(name, _)| *name == param).ok_or("Wybierz asystenta z listy.")?.1 };
            Some(Task::Assistant { provider, adjust: None })
        }
        ActionType::AssistantPick => match motion {
            Motion::Steps(steps) => Some(Task::Assistant { provider: None, adjust: Some(Adjust::By(steps)) }),
            Motion::Level { value, .. } => Some(Task::Assistant { provider: None, adjust: Some(Adjust::To(value)) }),
            _ => None,
        },
        ActionType::ClaudeAnswer => {
            let place = if param.is_empty() { 0 } else { ANSWERS.iter().position(|name| *name == param).ok_or("Wybierz odpowiedź z listy.")? };
            Some(Task::Claude(ClaudeTask::Answer((place + 1 < ANSWERS.len()).then_some(place))))
        }
        ActionType::ClaudeBrowse => match motion {
            Motion::Steps(steps) => Some(Task::Claude(ClaudeTask::Browse(Adjust::By(steps)))),
            Motion::Level { value, .. } => Some(Task::Claude(ClaudeTask::Browse(Adjust::To(value)))),
            _ => None,
        },
        ActionType::SpotifyPick => Some(Task::Playlists(None)),
        ActionType::SpotifyBrowse => match motion {
            Motion::Steps(steps) => Some(Task::Playlists(Some(Adjust::By(steps)))),
            Motion::Level { value, .. } => Some(Task::Playlists(Some(Adjust::To(value)))),
            _ => None,
        },
    })
}

/// `light.desk` as `light` and `desk`. Nothing else may get into a command.
fn home_name(text: &str) -> Option<(String, String)> {
    let fits = |part: &str| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_');
    text.split_once('.').filter(|(domain, name)| fits(domain) && fits(name)).map(|(domain, name)| (domain.into(), name.into()))
}

fn entity(text: Option<String>) -> Result<String, String> {
    let text = text.ok_or("Wybierz urządzenie z Home Assistant.")?.trim().to_string();
    if home_name(&text).is_none() { return Err("Wpisz identyfikator z Home Assistant, na przykład light.biurko.".into()); }
    Ok(text)
}

/// The id of a playlist from the id itself, from `spotify:playlist:…` or from a link to it. The same is in `src/spotify.ts`.
fn playlist(text: &str) -> Result<String, String> {
    if text.is_empty() { return Err("Wybierz playlistę.".into()); }
    let id = text.strip_prefix("spotify:playlist:").or_else(|| text.split_once("/playlist/").map(|(_, rest)| rest)).unwrap_or(text);
    let id = id.split(['?', '/', '#']).next().unwrap_or_default();
    if id.is_empty() || !id.bytes().all(|byte| byte.is_ascii_alphanumeric()) { return Err("To nie jest link do playlisty Spotify.".into()); }
    Ok(id.into())
}

/// The same texts are in `src/obs.ts`, `src/model.ts` and `src/home.ts`.
pub(crate) fn switch(param: &str) -> Switch {
    match param {
        "Rozpocznij" | "Pokaż" | "Wycisz" | "Włącz" => Switch::On,
        "Zatrzymaj" | "Ukryj" | "Wyłącz wyciszenie" | "Wyłącz" => Switch::Off,
        _ => Switch::Toggle,
    }
}

/// One direction may have no shortcut.
fn either_shortcut(keys: &str) -> Result<Option<Task>, String> {
    if keys.trim().is_empty() { return Ok(None); }
    parse_shortcut(keys).map(|keys| Some(Task::Shortcut(keys)))
}

/// Counts whole steps crossed by a fader, so slow and fast slides give the same total.
fn crossed_steps(value: u8, change: i32) -> i32 {
    let value = i32::from(value);
    value / FADER_UNITS_PER_STEP - (value - change) / FADER_UNITS_PER_STEP
}

fn unquote(text: &str) -> String {
    text.trim_matches('"').trim().to_string()
}

fn program(command: &str, running: bool, again: bool) -> Result<Task, String> {
    let (target, arguments) = split_command(command)?;
    Ok(if running { Task::Show { target, arguments, again } } else { Task::Open { target, arguments } })
}

/// `"C:\a b\x.exe" --flag` has arguments; without quotes the whole text is the program.
fn split_command(text: &str) -> Result<(String, String), String> {
    let Some(rest) = text.strip_prefix('"') else { return Ok((text.to_string(), String::new())); };
    let (target, arguments) = rest.split_once('"').ok_or("Brakuje drugiego cudzysłowu w ścieżce programu.")?;
    if target.trim().is_empty() { return Err("Wybierz program.".into()); }
    Ok((target.trim().to_string(), arguments.trim().to_string()))
}

/// File name of the program, which is how Windows knows it in the volume mixer.
fn program_file(path: &str) -> Result<String, String> {
    let path = unquote(path);
    let name = path.rsplit(['\\', '/']).next().unwrap_or_default();
    if name.to_lowercase().ends_with(".exe") { Ok(name.to_string()) } else { Err("Wybierz plik programu z końcówką .exe.".into()) }
}

/// Only links that the stores make for their games, files of programs and entries of the Start menu.
fn game_start(text: &str) -> Result<String, String> {
    let lower = text.to_lowercase();
    let known = match lower.split_once("://") {
        Some(("steam", rest)) => rest.strip_prefix("rungameid/").is_some_and(|id| !id.is_empty() && id.chars().all(|digit| digit.is_ascii_digit())),
        Some(("com.epicgames.launcher", rest)) => rest.starts_with("apps/") && rest.chars().all(|letter| letter.is_ascii_alphanumeric() || "/%?=&_.-".contains(letter)),
        Some(_) => false,
        None => lower.starts_with(r"shell:appsfolder\") || (lower.as_bytes().get(1) == Some(&b':') && lower.ends_with(".exe")),
    };
    if known { Ok(text.to_string()) } else { Err("Wybierz grę z listy.".into()) }
}

/// Only web pages: other schemes could start programs.
fn web_address(text: &str) -> Result<String, String> {
    let wrong = || format!("To nie jest adres strony: „{text}”.");
    let address = if text.contains("://") { text.to_string() } else { format!("https://{text}") };
    let (scheme, rest) = address.split_once("://").ok_or_else(wrong)?;
    let known = scheme.eq_ignore_ascii_case("https") || scheme.eq_ignore_ascii_case("http");
    if !known || rest.is_empty() || rest.starts_with('/') || address.chars().any(|c| c.is_whitespace() || c.is_control() || c == '"') { return Err(wrong()); }
    Ok(address)
}

/// A line of a header is written into the request as it is, so it must not hold anything else.
fn http_header(text: &str) -> Result<String, String> {
    let wrong = || format!("Nagłówek musi mieć postać „Nazwa: wartość”: {}", text.split(':').next().unwrap_or_default());
    let (name, value) = text.split_once(':').ok_or_else(wrong)?;
    let (name, value) = (name.trim(), value.trim());
    if name.is_empty() || value.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || "!#$%&'*+-.^_`|~".contains(c)) || value.chars().any(char::is_control) { return Err(wrong()); }
    // These follow from the address and the content.
    if ["host", "content-length", "transfer-encoding"].contains(&name.to_ascii_lowercase().as_str()) { return Err(format!("Tego nagłówka nie można ustawić: {name}")); }
    Ok(format!("{name}: {value}"))
}

/// The method, the address and the content, one after another in lines. Headers follow the method, each after a tab. The same order is in `src/http.ts`.
fn http_request(param: &str) -> Result<Task, String> {
    let mut parts = param.splitn(3, '\n');
    let (first, address, body) = (parts.next().unwrap_or_default(), parts.next().unwrap_or_default().trim(), parts.next().unwrap_or_default());
    let mut words = first.split('\t');
    let method = words.next().unwrap_or_default();
    if address.is_empty() { return Err("Wpisz adres żądania.".into()); }
    if !["GET", "POST", "PUT", "PATCH", "DELETE"].contains(&method) { return Err("Wybierz metodę żądania.".into()); }
    let address = web_address(address)?;
    // A name and a password in the address would be shown and exported with the profile.
    let server = address.split_once("://").map_or("", |(_, rest)| rest.split(['/', '?', '#']).next().unwrap_or_default());
    if server.contains('@') { return Err("Adres nie może zawierać nazwy użytkownika ani hasła.".into()); }
    let headers = words.filter(|text| !text.trim().is_empty()).map(http_header).collect::<Result<_, _>>()?;
    Ok(Task::Http { method: method.into(), headers, address, body: if method == "GET" { String::new() } else { body.into() } })
}

/// The first one on the list is the most urgent one, which has no number.
fn session_place(name: &str) -> Result<Option<usize>, String> {
    let place = if name.is_empty() { 0 } else { SESSIONS.iter().position(|known| *known == name).ok_or("Wybierz sesję z listy.")? };
    Ok(place.checked_sub(1))
}

/// `+48 600 000 000` -> `48600000000`. Without the number of the country the chat of another person could open.
fn phone_number(text: &str) -> Result<String, String> {
    let bare: String = text.chars().filter(|letter| !letter.is_whitespace() && !matches!(letter, '-' | '(' | ')' | '.' | '\u{2010}'..='\u{2015}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}')).collect();
    if bare.is_empty() { return Err("Wpisz numer telefonu.".into()); }
    let digits = bare.strip_prefix('+').or_else(|| bare.strip_prefix("00")).ok_or("Wpisz numer z kierunkowym kraju, na przykład +48 600 000 000.")?;
    if !(8..=15).contains(&digits.len()) || digits.starts_with('0') || !digits.bytes().all(|digit| digit.is_ascii_digit()) { return Err("Numer telefonu jest niepoprawny. Wpisz go z kierunkowym kraju, na przykład +48 600 000 000.".into()); }
    Ok(digits.into())
}

/// A new line would send the prompt before its end.
fn one_line(text: &str) -> Option<String> { Some(text.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|text| !text.is_empty()) }

/// `C:\work`, and not a place in the network.
fn is_local_folder(path: &str) -> bool { matches!(path.as_bytes(), [drive, b':', b'\\' | b'/', ..] if drive.is_ascii_alphabetic()) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_held_shortcut_presses_and_releases_apart() {
        let action = Action { held: true, ..Action::new(ActionType::Keys, "Shift") };
        assert!(action.is_held() && !Action::new(ActionType::Keys, "Shift").is_held());
        assert_eq!([true, false].map(|down| plan(&action, Motion::Held(down))), [true, false].map(|down| Ok(Some(Task::HoldKeys { keys: vec![0x10], down, game: false }))));
        // A macro and a rule have nothing to hold it with.
        assert_eq!(plan(&action, Motion::Once), Ok(Some(Task::Shortcut(vec![0x10]))));
        assert!(plan(&Action { held: true, ..Action::new(ActionType::Keys, "") }, Motion::Held(true)).is_err());
    }

    fn task(kind: ActionType, param: &str, motion: Motion) -> Result<Option<Task>, String> {
        plan(&Action::new(kind, param), motion)
    }
    fn open(target: &str, arguments: &str) -> Result<Option<Task>, String> {
        Ok(Some(Task::Open { target: target.into(), arguments: arguments.into() }))
    }

    #[test]
    fn whatsapp_opens_chats_and_gets_shortcuts() {
        let whatsapp = |kind, param| task(kind, param, Motion::Once).map(|task| match task { Some(Task::WhatsApp(task)) => task, other => panic!("{other:?}") });
        for number in ["+48 600 000 000", "0048600000000", "+48 (600) 000-000", "\u{202a}+48 600 000 000\u{202c}"] { assert_eq!(whatsapp(ActionType::WhatsappChat, number), Ok(WhatsAppTask::Chat { number: "48600000000".into(), text: String::new() }), "{number}"); }
        assert_eq!(whatsapp(ActionType::WhatsappChat, "+48600000000\nHi\nthere "), Ok(WhatsAppTask::Chat { number: "48600000000".into(), text: "Hi\nthere".into() }));
        for number in ["", "600 000 000", "+48 600", "+0486000000", "+48 600 000 00x", "+48600000000&text=x", "+4860000000000000"] { assert!(whatsapp(ActionType::WhatsappChat, number).is_err(), "{number}"); }
        assert_eq!(whatsapp(ActionType::WhatsappUnread, ""), Ok(WhatsAppTask::Show));
        for (name, _) in WHATSAPP_KEYS { assert!(whatsapp(ActionType::WhatsappKeys, name).is_ok(), "{name}"); }
        assert_eq!(whatsapp(ActionType::WhatsappKeys, "Następny czat"), Ok(WhatsAppTask::Keys(vec![0x11, 0xDD])));
        assert!(whatsapp(ActionType::WhatsappKeys, "x").is_err());
    }

    #[test]
    fn programs_may_have_arguments_in_the_quoted_form() {
        assert_eq!(task(ActionType::App, r"C:\Program Files\OBS\obs64.exe", Motion::Once), open(r"C:\Program Files\OBS\obs64.exe", ""));
        assert_eq!(task(ActionType::App, r#""C:\a b\x.exe" --start "y z""#, Motion::Once), open(r"C:\a b\x.exe", r#"--start "y z""#));
        assert!(task(ActionType::App, r#""C:\a b"#, Motion::Once).is_err());
        assert_eq!(task(ActionType::App, "  ", Motion::Once), Err("Wybierz program.".into()));
    }

    #[test]
    fn only_web_addresses_are_opened() {
        assert_eq!(task(ActionType::Web, "youtube.com/feed", Motion::Once), open("https://youtube.com/feed", ""));
        assert_eq!(task(ActionType::Web, "http://localhost:8080", Motion::Once), open("http://localhost:8080", ""));
        for wrong in ["file:///C:/Windows/notepad.exe", "ms-settings://x", "https://", "a b.pl", ""] {
            assert!(task(ActionType::Web, wrong, Motion::Once).is_err(), "{wrong}");
        }
    }

    #[test]
    fn a_request_has_a_method_an_address_and_a_content() {
        let http = |method: &str, address: &str, body: &str| Ok(Some(Task::Http { method: method.into(), headers: Vec::new(), address: address.into(), body: body.into() }));
        assert_eq!(task(ActionType::Http, "POST\nhttp://192.168.1.5:8123/api/webhook/x\n{\n \"a\": 1\n}", Motion::Once), http("POST", "http://192.168.1.5:8123/api/webhook/x", "{\n \"a\": 1\n}"));
        assert_eq!(task(ActionType::Http, "GET\n example.com/@a \nleft over", Motion::Once), http("GET", "https://example.com/@a", ""));
        for wrong in ["", "POST", "POST\n", "https://example.com", "CONNECT\nexample.com", "POST\nfile:///C:/x", "POST\nhttps://me:secret@example.com/x"] {
            assert!(task(ActionType::Http, wrong, Motion::Once).is_err(), "{wrong}");
        }
    }

    #[test]
    fn headers_are_checked_before_they_are_sent() {
        let Ok(Some(Task::Http { method, headers, body, .. })) = task(ActionType::Http, "PUT\tAuthorization:  Bearer a:b \t\tX-Id: 5\nexample.com\n{}", Motion::Once) else { panic!() };
        assert_eq!((method.as_str(), headers, body.as_str()), ("PUT", vec!["Authorization: Bearer a:b".to_string(), "X-Id: 5".into()], "{}"));
        for wrong in ["no colon", "A b: c", "A:", "Host: x", "A: b\rC: d"] {
            assert!(task(ActionType::Http, &format!("GET\t{wrong}\nexample.com"), Motion::Once).is_err(), "{wrong}");
        }
    }

    #[test]
    fn a_monitor_and_the_modules() {
        assert_eq!(task(ActionType::MonitorInput, "2\n17\n18", Motion::Once), Ok(Some(Task::MonitorInput { monitor: 2, first: 17, second: Some(18) })));
        assert_eq!(task(ActionType::MonitorInput, "1\n15\n", Motion::Once), Ok(Some(Task::MonitorInput { monitor: 1, first: 15, second: None })));
        for wrong in ["", "1\n0", "1\n300", "1\n17\nx"] { assert!(task(ActionType::MonitorInput, wrong, Motion::Once).is_err(), "{wrong}"); }
        assert_eq!(task(ActionType::ModuleBrightness, "Ekrany", Motion::Steps(-2)), Ok(Some(Task::ModuleBrightness { screens: true, lights: false, adjust: Adjust::By(-10) })));
        assert_eq!(task(ActionType::ModuleBrightness, "", Motion::Level { value: 30, change: 1 }), Ok(Some(Task::ModuleBrightness { screens: true, lights: true, adjust: Adjust::To(30) })));
    }

    #[test]
    fn a_timer_may_have_seconds() {
        assert_eq!(["5", "0:01", "1:30", "599:59"].map(timer_seconds), [Some(300), Some(1), Some(90), Some(35_999)]);
        for wrong in ["", "0", "0:00", "1:60", "600", "x", "1:", "-1"] { assert_eq!(timer_seconds(wrong), None, "{wrong}"); }
    }

    #[test]
    fn scripts_choose_the_right_program() {
        assert_eq!(task(ActionType::Script, r"C:\a.PS1", Motion::Once), Ok(Some(Task::PowerShell(r"C:\a.PS1".into()))));
        assert_eq!(task(ActionType::Script, r"C:\a.bat", Motion::Once), open(r"C:\a.bat", ""));
    }

    #[test]
    fn volume_follows_steps_and_fader_position() {
        assert_eq!(task(ActionType::Volume, "Cały system", Motion::Steps(-3)), Ok(Some(Task::Volume(VolumeTarget::System, Adjust::By(-6)))));
        assert_eq!(task(ActionType::Volume, "Aktywny program", Motion::Level { value: 40, change: 1 }), Ok(Some(Task::Volume(VolumeTarget::ActiveProgram, Adjust::To(40)))));
        assert_eq!(task(ActionType::Microphone, "", Motion::Level { value: 0, change: -1 }), Ok(Some(Task::Volume(VolumeTarget::Microphone, Adjust::To(0)))));
    }

    #[test]
    fn claude_gets_prompts_and_new_sessions() {
        let claude = |kind, param| task(kind, param, Motion::Once).map(|task| match task { Some(Task::Claude(task)) => task, other => panic!("{other:?}") });
        assert_eq!(claude(ActionType::ClaudePrompt, "\nrun\n  the tests "), Ok(ClaudeTask::Prompt { place: None, text: "run the tests".into() }));
        assert_eq!(claude(ActionType::ClaudePrompt, "Druga\n/compact"), Ok(ClaudeTask::Prompt { place: Some(1), text: "/compact".into() }));
        assert!(claude(ActionType::ClaudePrompt, "Druga\n ").is_err() && claude(ActionType::ClaudePrompt, "x\ny").is_err());
        assert_eq!(["", "Pracująca", "Trzecia"].map(|place| claude(ActionType::ClaudeStop, place)), [None, None, Some(2)].map(|place| Ok(ClaudeTask::Stop(place))));
        assert_eq!(task(ActionType::ClaudePick, "\nrun the tests\ncommit", Motion::Once), Ok(Some(Task::Prompts("\nrun the tests\ncommit".into()))));
        assert!(task(ActionType::ClaudePick, "Druga\n \n", Motion::Once).is_err() && task(ActionType::ClaudePick, "x\ny", Motion::Once).is_err());
        assert_eq!(claude(ActionType::ClaudeNew, "\"C:\\work\\shop\""), Ok(ClaudeTask::New { folder: r"C:\work\shop".into(), terminal: false, text: String::new() }));
        assert_eq!(claude(ActionType::ClaudeNew, "C:/work\nTerminal\nfix\nit"), Ok(ClaudeTask::New { folder: "C:/work".into(), terminal: true, text: "fix it".into() }));
        for folder in ["", "work", r"\\server\work", r"C:work"] { assert!(claude(ActionType::ClaudeNew, folder).is_err(), "{folder}"); }
        assert_eq!(task(ActionType::ClaudeLimit, "ChatGPT: tydzień", Motion::Once), Ok(Some(Task::Open { target: CODEX_USAGE_PAGE.into(), arguments: String::new() })));
        assert_eq!(task(ActionType::ClaudeLimit, "", Motion::Once), Ok(Some(Task::Open { target: USAGE_PAGE.into(), arguments: String::new() })));
    }

    #[test]
    fn claude_is_controlled_by_places() {
        let claude = |kind, param, motion| task(kind, param, motion).map(|task| match task { Some(Task::Claude(task)) => task, other => panic!("{other:?}") });
        assert_eq!(["", "Najpilniejsza", "Pierwsza", "Piąta"].map(|name| claude(ActionType::ClaudeSession, name, Motion::Once)), [None, None, Some(0), Some(4)].map(|place| Ok(ClaudeTask::Show(place))));
        assert_eq!(["", "Druga", "W oknie Claude"].map(|name| claude(ActionType::ClaudeAnswer, name, Motion::Once)), [Some(0), Some(1), None].map(|place| Ok(ClaudeTask::Answer(place))));
        assert!(claude(ActionType::ClaudeAnswer, "Szósta", Motion::Once).is_err() && claude(ActionType::ClaudeSession, "x", Motion::Once).is_err());
        let assistant = |kind, param, motion| task(kind, param, motion).map(Option::unwrap);
        assert_eq!(["", "Wybrany asystent", "ChatGPT"].map(|param| assistant(ActionType::Assistant, param, Motion::Once)), [None, None, Some("codex")].map(|provider| Ok(Task::Assistant { provider, adjust: None })));
        assert!(task(ActionType::Assistant, "X", Motion::Once).is_err());
        assert_eq!(assistant(ActionType::AssistantPick, "", Motion::Steps(1)), Ok(Task::Assistant { provider: None, adjust: Some(Adjust::By(1)) }));
        assert_eq!(claude(ActionType::ClaudeBrowse, "", Motion::Steps(-1)), Ok(ClaudeTask::Browse(Adjust::By(-1))));
    }

    #[test]
    fn program_volume_keeps_its_program() {
        let expected = Ok(Some(Task::ProgramVolume("Spotify.exe".into(), Adjust::To(30))));
        for param in ["Spotify.exe", r"C:\Users\a b\Spotify.exe", r#""C:\x\Spotify.exe""#] {
            assert_eq!(task(ActionType::AppVolume, param, Motion::Level { value: 30, change: 1 }), expected);
        }
        assert_eq!(task(ActionType::AppVolume, "", Motion::Steps(1)), Err("Wybierz program.".into()));
        assert!(task(ActionType::AppVolume, r"C:\x\Spotify.lnk", Motion::Steps(1)).is_err());
        assert_eq!(task(ActionType::MuteProgram, r"C:\x\Spotify.exe", Motion::Once), Ok(Some(Task::MuteProgram("Spotify.exe".into(), Switch::Toggle))));
        assert!(task(ActionType::MuteProgram, "", Motion::Once).is_err());
        assert_eq!(task(ActionType::Page, "next", Motion::Once), Ok(Some(Task::OpenPage { page: "next".into(), start: None })));
        assert_eq!(task(ActionType::KeyFolder, "page-1", Motion::Once), Ok(Some(Task::OpenPage { page: "page-1".into(), start: None })));
        let turned = [Motion::Steps(3), Motion::Steps(-1), Motion::Level { value: 40, change: 2 }].map(|motion| task(ActionType::PageTurn, "", motion).unwrap());
        assert_eq!(turned, ["next", "previous", "at-40"].map(|page| Some(Task::OpenPage { page: page.into(), start: None })));
        let with_program = Action { start: Some("\"C:\\Program Files\\Music\\music.exe\" --now".into()), ..Action::new(ActionType::KeyFolder, "page-1") };
        assert_eq!(plan(&with_program, Motion::Once), Ok(Some(Task::OpenPage { page: "page-1".into(), start: Some(Box::new(Task::Open { target: r"C:\Program Files\Music\music.exe".into(), arguments: "--now".into() })) })));
        let shown = Action { running: true, ..Action::new(ActionType::App, "music.exe") };
        assert_eq!(plan(&shown, Motion::Once), Ok(Some(Task::Show { target: "music.exe".into(), arguments: String::new(), again: true })));
        // The keys of a program must not hide it, and a macro goes on in its window.
        assert_eq!(crate::macros::plan_step(&shown, None), Ok(Some(Task::Show { target: "music.exe".into(), arguments: String::new(), again: false })));
        let page = Action { running: true, start: Some("music.exe".into()), ..Action::new(ActionType::Page, "page-1") };
        assert_eq!(plan(&page, Motion::Once), Ok(Some(Task::OpenPage { page: "page-1".into(), start: Some(Box::new(Task::Show { target: "music.exe".into(), arguments: String::new(), again: false })) })));
    }

    #[test]
    fn slow_and_fast_slides_scroll_the_same_distance() {
        let slow: i32 = (1..=100u8).map(|value| crossed_steps(value, 1)).sum();
        assert_eq!(slow, 25);
        assert_eq!(crossed_steps(100, 100), 25);
        assert_eq!(crossed_steps(0, -100), -25);
        assert_eq!(task(ActionType::Zoom, "", Motion::Level { value: 2, change: 1 }), Ok(None));
        assert_eq!(task(ActionType::Scroll, "", Motion::Steps(1)), Ok(Some(Task::Scroll(-1))));
    }

    #[test]
    fn a_timer_needs_a_whole_number_of_minutes() {
        assert_eq!(task(ActionType::Timer, "25", Motion::Once), Ok(Some(Task::Timer { reset: false })));
        for right in ["", "25 5 15 4", "1 1 1 1"] { assert_eq!(task(ActionType::Pomodoro, right, Motion::Once), Ok(Some(Task::Timer { reset: false })), "{right}"); }
        for wrong in ["25", "0 5 15 4", "25 5 15 13", "a b c d"] { assert!(task(ActionType::Pomodoro, wrong, Motion::Once).is_err(), "{wrong}"); }
        for (kind, right) in [(ActionType::Weather, "Gdynia\n54.52\n18.53"), (ActionType::Calendar, "https://a.example/x.ics\nwebcal://b.example/y"), (ActionType::WebValue, "http://192.168.1.10/state\ntemp")] { assert_eq!(task(kind, right, Motion::Once), Ok(Some(Task::Feed))); }
        for (kind, wrong) in [(ActionType::Weather, "Gdynia"), (ActionType::Calendar, ""), (ActionType::Calendar, "https://a.example/x\nftp://b"), (ActionType::WebValue, "file:///c"), (ActionType::WebValue, "https://")] { assert!(task(kind, wrong, Motion::Once).is_err(), "{wrong}"); }
        assert_eq!(task(ActionType::Stopwatch, "", Motion::Reset), Ok(Some(Task::Timer { reset: true })));
        for wrong in ["", "0", "600", "1.5", "-3", "x"] { assert!(task(ActionType::Timer, wrong, Motion::Once).is_err(), "{wrong}"); }
        assert_eq!(task(ActionType::Screen, "", Motion::Once), Ok(None));
    }

    #[test]
    fn ready_shortcuts_press_their_keys() {
        let keys = |kind, param| match task(kind, param, Motion::Once) { Ok(Some(Task::Shortcut(keys))) => keys, other => panic!("{other:?}") };
        assert_eq!(keys(ActionType::Undo, ""), [0x11, 0x5A]);
        assert_eq!((keys(ActionType::Redo, ""), keys(ActionType::Redo, "Ctrl + Shift + Z")), (vec![0x11, 0x59], vec![0x11, 0x10, 0x5A]));
        assert_eq!([ActionType::Copy, ActionType::Cut, ActionType::Paste].map(|kind| keys(kind, "")[1]), [0x43, 0x58, 0x56]);
        assert_eq!(["Następny", "Poprzedni", "Pokaż pulpit"].map(|param| keys(ActionType::Desktop, param)), [vec![0x11, 0x5B, 0x27], vec![0x11, 0x5B, 0x25], vec![0x5B, 0x44]]);
        assert_eq!(["Wybrany fragment", "Cały ekran do pliku", "Aktywne okno do schowka"].map(|param| keys(ActionType::Screenshot, param)), [vec![0x5B, 0x10, 0x53], vec![0x5B, 0x2C], vec![0x12, 0x2C]]);
    }

    #[test]
    fn a_turn_chooses_between_two_actions() {
        let keys = |keys: &[u16]| Ok(Some(Task::Shortcut(keys.to_vec())));
        assert_eq!([-3, 2].map(|steps| task(ActionType::TurnTrack, "", Motion::Steps(steps))), [Ok(Some(Task::PreviousTrack)), Ok(Some(Task::NextTrack))]);
        assert_eq!([-1, 1].map(|steps| task(ActionType::TurnUndo, "", Motion::Steps(steps))), [keys(&[0x11, 0x5A]), keys(&[0x11, 0x59])]);
        assert_eq!([-1, 1].map(|steps| task(ActionType::TurnDesktop, "", Motion::Steps(steps))), [keys(&[0x11, 0x5B, 0x25]), keys(&[0x11, 0x5B, 0x27])]);
        assert_eq!([-1, 1].map(|steps| task(ActionType::TurnKeys, "[ | Shift + ]", Motion::Steps(steps))), [keys(&[0xDB]), keys(&[0x10, 0xDD])]);
        assert_eq!([-1, 1].map(|steps| task(ActionType::TurnKeys, " | F5", Motion::Steps(steps))), [Ok(None), keys(&[0x74])]);
        for wrong in ["", " | ", "A | Qq"] { assert!(task(ActionType::TurnKeys, wrong, Motion::Steps(-1)).is_err(), "{wrong}"); }
        assert_eq!(task(ActionType::TurnTrack, "", Motion::Level { value: 2, change: 1 }), Ok(None));
    }

    #[test]
    fn a_press_scrolls_zooms_and_plays() {
        for (kind, expected) in [(ActionType::ScrollUp, Task::Scroll(3)), (ActionType::ScrollDown, Task::Scroll(-3)), (ActionType::ZoomIn, Task::Zoom(1)), (ActionType::ZoomOut, Task::Zoom(-1)),
            (ActionType::Stop, Task::StopMedia), (ActionType::Previous, Task::PreviousTrack)] {
            assert_eq!(task(kind, "", Motion::Once), Ok(Some(expected)));
        }
        assert_eq!(task(ActionType::Sound, r#""C:\a b\x.mp3""#, Motion::Once), Ok(Some(Task::Sound { path: r"C:\a b\x.mp3".into(), volume: 100, again: Again::Stop, device: String::new() })));
        assert_eq!(task(ActionType::Sound, "C:\\x.mp3\n40\nGra razem z poprzednim\nSłuchawki\tid", Motion::Once), Ok(Some(Task::Sound { path: r"C:\x.mp3".into(), volume: 40, again: Again::Together, device: "Słuchawki\tid".into() })));
        assert_eq!(task(ActionType::Sound, "", Motion::Once), Err("Wybierz plik dźwięku.".into()));
    }

    #[test]
    fn brightness_and_power_follow_their_setting() {
        assert_eq!(task(ActionType::Brightness, "Wszystkie ekrany", Motion::Steps(-2)), Ok(Some(Task::Brightness(Screens::All, Adjust::By(-10)))));
        assert_eq!(task(ActionType::MonitorVolume, "Główny ekran", Motion::Steps(3)), Ok(Some(Task::MonitorVolume(Screens::Main, Adjust::By(6)))));
        assert_eq!(task(ActionType::MonitorVolume, "", Motion::Level { value: 40, change: 1 }), Ok(Some(Task::MonitorVolume(Screens::All, Adjust::To(40)))));
        assert_eq!(task(ActionType::NextTurn, "", Motion::Once), Ok(Some(Task::NextTurn)));
        assert_eq!(task(ActionType::Brightness, "Ekran z kursorem", Motion::Level { value: 40, change: 1 }), Ok(Some(Task::Brightness(Screens::Pointer, Adjust::To(40)))));
        assert_eq!(task(ActionType::Lock, "", Motion::Once), Ok(Some(Task::Lock)));
        assert_eq!(["Uśpij", "Hibernuj"].map(|param| task(ActionType::Sleep, param, Motion::Once)), [false, true].map(|hibernate| Ok(Some(Task::Suspend { hibernate }))));
    }

    #[test]
    fn leaving_and_windows_follow_their_setting() {
        assert_eq!(["Wyłącz", "Uruchom ponownie", "Wyloguj"].map(|param| task(ActionType::Shutdown, param, Motion::Once)), [Leave::TurnOff, Leave::Restart, Leave::SignOut].map(|way| Ok(Some(Task::Leave(way)))));
        assert_eq!(task(ActionType::WindowView, "obs64.exe", Motion::Once), Ok(Some(Task::ShowWindow(WindowRef::Program("obs64.exe".into())))));
        assert_eq!(task(ActionType::WindowView, "#77\nobs64.exe", Motion::Once), Ok(Some(Task::ShowWindow(WindowRef::Id(77)))));
        assert_eq!([true, false].map(|down| task(ActionType::PeekWindow, "#77", Motion::Held(down))), [Some(WindowRef::Id(77)), None].map(|window| Ok(Some(Task::PeekWindow(window)))));
        assert!(task(ActionType::PeekWindow, "#77", Motion::Once).is_err() && task(ActionType::PeekWindow, "", Motion::Held(true)).is_err());
        assert!(Action::new(ActionType::PeekWindow, "a.exe").is_held());
        assert_eq!(task(ActionType::Game, "", Motion::Once), Ok(Some(Task::OpenSheet(Sheet::Games))));
        for start in ["steam://rungameid/42", "com.epicgames.launcher://apps/n%3Ai%3Aabc?action=launch&silent=true", r"shell:AppsFolder\Maker.Farm_1!Game", r"D:\Gry\Farm.exe"] {
            assert_eq!(task(ActionType::Game, start, Motion::Once), Ok(Some(Task::Game(start.into()))));
        }
        for wrong in ["steam://uninstall/42", "steam://rungameid/42/x", "https://example.com", "file:///c:/x.exe", "cmd /c x", r"\\server\x.exe"] { assert!(task(ActionType::Game, wrong, Motion::Once).is_err(), "{wrong}"); }
        assert_eq!(["", "3"].map(|param| task(ActionType::Clips, param, Motion::Once)), [Ok(Some(Task::OpenSheet(Sheet::Clips))), Ok(Some(Task::PasteClip(3)))]);
        assert_eq!(task(ActionType::ScreenPart, "2\n0 0 5000 5000", Motion::Once), Ok(None));
        assert_eq!(task(ActionType::ScreenPart, "obs64.exe\n0 0 5000 5000", Motion::Once), Ok(Some(Task::ShowWindow(WindowRef::Program("obs64.exe".into())))));
        assert!(task(ActionType::ScreenPart, "", Motion::Once).is_err());
        assert_eq!(task(ActionType::Clips, "3\npin", Motion::Once), Ok(Some(Task::PinClip(3))));
        assert_eq!(task(ActionType::Clips, "clear", Motion::Once), Ok(Some(Task::ClearClips)));
        assert_eq!(["", "#5:1.2\nmsedge.exe", "#5:1.2\nclose"].map(|param| task(ActionType::Tabs, param, Motion::Once)), [Task::OpenSheet(Sheet::Tabs), Task::ShowTab("#5:1.2".into()), Task::CloseTab("#5:1.2".into())].map(|task| Ok(Some(task))));
        assert_eq!(task(ActionType::TabTurn, "", Motion::Steps(-1)), Ok(Some(Task::BrowseTabs(Adjust::By(-1)))));
        for kind in [ActionType::Tabs, ActionType::TabTurn, ActionType::Windows, ActionType::Clips, ActionType::Crank, ActionType::PeekWindow] { assert!(crate::macros::plan_step(&Action::new(kind, "#1"), None).is_err()); }
    }

    #[test]
    fn the_microphone_follows_the_held_key() {
        let mute = |param, motion| task(ActionType::Mute, param, motion);
        assert_eq!(mute("", Motion::Once), Ok(Some(Task::MuteMicrophone(Switch::Toggle))));
        assert_eq!(mute("Wycisz", Motion::Once), Ok(Some(Task::MuteMicrophone(Switch::On))));
        assert_eq!([true, false].map(|down| mute(TALK_WHILE_HELD, Motion::Held(down))), [Switch::Off, Switch::On].map(|muted| Ok(Some(Task::MuteMicrophone(muted)))));
        assert_eq!([true, false].map(|down| mute(MUTE_WHILE_HELD, Motion::Held(down))), [Switch::On, Switch::Off].map(|muted| Ok(Some(Task::MuteMicrophone(muted)))));
        assert!(mute(TALK_WHILE_HELD, Motion::Once).is_err());
    }

    #[test]
    fn a_sound_device_may_take_turns_with_another() {
        let device = |input, first: &str, second: &str| Ok(Some(Task::SoundDevice { input, first: first.into(), second: second.into() }));
        assert_eq!(task(ActionType::SoundDevice, "", Motion::Once), device(false, "", ""));
        assert_eq!(task(ActionType::SoundDevice, "Głośniki\nSłuchawki (USB)\nGłośniki (Realtek)", Motion::Once), device(false, "Słuchawki (USB)", "Głośniki (Realtek)"));
        assert_eq!(task(ActionType::SoundDevice, "Mikrofon\nMikrofon (USB)", Motion::Once), device(true, "Mikrofon (USB)", ""));
    }

    #[test]
    fn home_assistant_actions_check_what_was_typed() {
        let home = |kind, param: &str, motion| match task(kind, param, motion) { Ok(Some(Task::Home(task))) => Ok(task), Err(message) => Err(message), other => panic!("{other:?}") };
        assert_eq!(home(ActionType::HaSwitch, "light.desk", Motion::Once), Ok(HomeTask::Switch { entity: "light.desk".into(), on: Switch::Toggle }));
        assert_eq!(home(ActionType::HaSwitch, "cover.a_1\nWyłącz", Motion::Once), Ok(HomeTask::Switch { entity: "cover.a_1".into(), on: Switch::Off }));
        assert_eq!(home(ActionType::HaRun, "scene.film", Motion::Once), Ok(HomeTask::Run("scene.film".into())));
        assert_eq!(home(ActionType::HaLevel, "light.desk", Motion::Steps(-2)), Ok(HomeTask::Level { entity: "light.desk".into(), adjust: Adjust::By(-10) }));
        assert_eq!(home(ActionType::HaLevel, "light.desk", Motion::Level { value: 40, change: 1 }), Ok(HomeTask::Level { entity: "light.desk".into(), adjust: Adjust::To(40) }));
        assert_eq!(home(ActionType::HaService, "climate.set_temperature\n{\n\"temperature\": 21}", Motion::Once),
            Ok(HomeTask::Service { domain: "climate".into(), service: "set_temperature".into(), data: "{\n\"temperature\": 21}".into() }));
        assert_eq!(task(ActionType::HaShow, "sensor.a", Motion::Once), Ok(None));
        for (kind, param) in [(ActionType::HaSwitch, ""), (ActionType::HaSwitch, "Lampa"), (ActionType::HaRun, "scene."), (ActionType::HaLevel, "light.A b"), (ActionType::HaService, "turn_on")] { assert!(task(kind, param, Motion::Once).is_err(), "{param}"); }
    }

    #[test]
    fn playlists_may_be_given_as_links() {
        for text in ["37i9dQZF1DXcBWIGoYBM5M", "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M", "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc"] {
            assert_eq!(task(ActionType::SpotifyPlay, text, Motion::Once), Ok(Some(Task::Spotify(SpotifyTask::Play("37i9dQZF1DXcBWIGoYBM5M".into())))));
        }
        assert!(task(ActionType::SpotifyAdd, "", Motion::Once).is_err() && task(ActionType::SpotifyAdd, "https://open.spotify.com/track/1", Motion::Once).is_err());
        assert_eq!(task(ActionType::SpotifyLike, "", Motion::Once), Ok(Some(Task::Spotify(SpotifyTask::Like))));
    }

    #[test]
    fn the_player_and_its_device_are_controlled() {
        assert_eq!([("", 2), ("30 s", -1)].map(|(step, turns)| task(ActionType::Seek, step, Motion::Steps(turns))), [Ok(Some(Task::Seek(Adjust::By(10)))), Ok(Some(Task::Seek(Adjust::By(-30))))]);
        assert_eq!(task(ActionType::Seek, "", Motion::Level { value: 40, change: 1 }), Ok(Some(Task::Seek(Adjust::To(40)))));
        assert_eq!([ActionType::Shuffle, ActionType::Repeat, ActionType::SpotifyQueue].map(|kind| task(kind, "", Motion::Once)), [Ok(Some(Task::Shuffle)), Ok(Some(Task::Repeat)), Ok(Some(Task::NextTrack))]);
        let spotify = |kind, param, motion| task(kind, param, motion).map(|task| match task { Some(Task::Spotify(task)) => task, other => panic!("{other:?}") });
        assert_eq!(spotify(ActionType::SpotifyDevice, "a1\nSalon", Motion::Once), Ok(SpotifyTask::Device(Some(("a1".into(), "Salon".into())))));
        assert_eq!(spotify(ActionType::SpotifyDevice, "", Motion::Once), Ok(SpotifyTask::Device(None)));
        // One step is one playlist, and a fader goes through all of them.
        assert_eq!([Motion::Steps(-2), Motion::Level { value: 40, change: 1 }].map(|motion| task(ActionType::SpotifyBrowse, "", motion)), [Adjust::By(-2), Adjust::To(40)].map(|adjust| Ok(Some(Task::Playlists(Some(adjust))))));
        assert_eq!(task(ActionType::SpotifyPick, "", Motion::Once), Ok(Some(Task::Playlists(None))));
        assert_eq!(spotify(ActionType::SpotifyVolume, "", Motion::Steps(3)), Ok(SpotifyTask::Volume(Adjust::By(6))));
        assert_eq!(spotify(ActionType::SpotifyVolume, "", Motion::Level { value: 30, change: 2 }), Ok(SpotifyTask::Volume(Adjust::To(30))));
    }

    #[test]
    fn obs_actions_name_their_target() {
        let obs = |kind, param, motion| task(kind, param, motion).map(|task| match task { Some(Task::Obs(task)) => task, other => panic!("{other:?}") });
        assert_eq!(obs(ActionType::Record, "", Motion::Once), Ok(ObsTask::Record(Switch::Toggle)));
        assert_eq!(obs(ActionType::Stream, "Zatrzymaj", Motion::Once), Ok(ObsTask::Stream(Switch::Off)));
        assert_eq!(obs(ActionType::Scene, "Kamera ", Motion::Once), Ok(ObsTask::Scene("Kamera ".into())));
        assert_eq!(obs(ActionType::SourceVisibility, "Kamera\nObraz\nUkryj", Motion::Once), Ok(ObsTask::Source { scene: "Kamera".into(), source: "Obraz".into(), shown: Switch::Off }));
        assert_eq!(obs(ActionType::ObsMute, "Mikrofon\nWycisz", Motion::Once), Ok(ObsTask::Mute { input: "Mikrofon".into(), muted: Switch::On }));
        assert_eq!(obs(ActionType::ObsVolume, "Mikrofon", Motion::Level { value: 30, change: 1 }), Ok(ObsTask::Volume { input: "Mikrofon".into(), adjust: Adjust::To(30) }));
        for (kind, param) in [(ActionType::Scene, ""), (ActionType::SourceVisibility, "Kamera"), (ActionType::ObsMute, "\nWycisz"), (ActionType::ObsVolume, "")] { assert!(task(kind, param, Motion::Once).is_err()); }
    }

    #[test]
    fn a_knob_has_its_own_step_and_direction() {
        let with = |kind, param: &str, step, motion| plan(&Action { step, ..Action::new(kind, param) }, motion);
        assert_eq!(with(ActionType::Volume, "", Some(1), Motion::Steps(-3)), Ok(Some(Task::Volume(VolumeTarget::System, Adjust::By(-3)))));
        assert_eq!(with(ActionType::Brightness, "", Some(10), Motion::Steps(2)), Ok(Some(Task::Brightness(Screens::All, Adjust::By(20)))));
        assert_eq!(with(ActionType::Volume, "", Some(0), Motion::Steps(1)), Ok(Some(Task::Volume(VolumeTarget::System, Adjust::By(1)))));
        assert_eq!(with(ActionType::Volume, "", Some(9), Motion::Level { value: 40, change: 1 }), Ok(Some(Task::Volume(VolumeTarget::System, Adjust::To(40)))));
        assert_eq!(with(ActionType::Scroll, "W poziomie", None, Motion::Steps(2)), Ok(Some(Task::ScrollSideways(2))));
        assert_eq!(with(ActionType::TurnInput, "2\n17\n15", None, Motion::Steps(-4)), Ok(Some(Task::TurnInput { monitor: 2, inputs: vec![17, 15], steps: -1 })));
        assert!(with(ActionType::TurnInput, "2\n17", None, Motion::Steps(1)).is_err());
        assert_eq!(with(ActionType::ScriptValue, "Get-Date\n\n5", None, Motion::Once), Ok(Some(Task::Feed)));
        assert!(with(ActionType::ScriptValue, "\n\n5", None, Motion::Once).is_err());
    }

    #[test]
    fn a_clip_needs_a_recorder_and_its_shortcut() {
        let of = |param: &str| task(ActionType::ClipSave, param, Motion::Once);
        assert_eq!(of(""), Ok(Some(Task::SaveClip { recorder: Recorder::Nvidia, keys: parse_shortcut("Alt + F10").unwrap(), folder: None })));
        assert_eq!(of("Medal\nCtrl + F9\n\"D:\\Klipy\""), Ok(Some(Task::SaveClip { recorder: Recorder::Medal, keys: parse_shortcut("Ctrl + F9").unwrap(), folder: Some(r"D:\Klipy".into()) })));
        assert_eq!(of("Medal\n\nD:\\Klipy"), Ok(Some(Task::SaveClip { recorder: Recorder::Medal, keys: parse_shortcut("F8").unwrap(), folder: Some(r"D:\Klipy".into()) })));
        assert_eq!(of("Medal\n\n\nfolder"), Ok(Some(Task::OpenClips { recorder: Recorder::Medal, folder: None })));
        assert!(of("Inny program\n\nD:\\Klipy").is_err() && of("Ktoś").is_err());
    }

    #[test]
    fn a_kept_page_goes_back_to_its_tab() {
        let page = Action { running: true, name: Some("Mapa".into()), ..Action::new(ActionType::Web, "https://example.com/a") };
        assert!(page.name.is_some());
        assert!(matches!(plan(&page, Motion::Once), Ok(Some(Task::ShowPage { title, .. })) if title == "Mapa"));
    }
}
