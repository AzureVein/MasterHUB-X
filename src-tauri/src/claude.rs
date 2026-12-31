//! Connects Claude with the actions and the window: sessions of Claude Code, questions answered on the modules, the tools with
//! which Claude builds profiles, and the assistant. Everything is off until the user turns it on.

use action_engine::{Adjust, ClaudeTask};
use action_executor_windows as executor;
use claude_link::{hooks, mcp, others, talk, Limits, Provider, Question, QuestionKind, Report, Running, Session, Sessions, State as SessionState, ANSWER_ARG, EVENT_ARG, MCP_ARG, STATUS_ARG, STOP_ARG, TYPE_ARG};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use std::{fs, thread};
use tauri::{AppHandle, Emitter, Manager, State};

/// A closed terminal does not say anything, and neither does a session that waits, so they are checked this often.
const CHECK: Duration = Duration::from_secs(5);
/// The first look comes soon after the start.
const FIRST_CHECK: Duration = Duration::from_millis(500);
/// A file about a session is much smaller.
const SESSION_FILE: u64 = 64 * 1024;
/// How often a waiting question looks whether Claude still waits for it.
const LOOK: Duration = Duration::from_millis(200);
/// What the user did just after a question came was still meant for something else.
const MEANT_BEFORE: u64 = 600;
/// The window has this long for a tool.
const CALL_TIME: Duration = Duration::from_secs(30);
/// A session chosen by turning stays on the screens this long.
const CHOSEN_TIME: u64 = 10_000;
/// The other providers are asked about their limits this often while a screen shows them.
const LIMITS_CHECK: Duration = Duration::from_secs(300);
/// It has this long for the answer.
const SERVER_TIME: Duration = Duration::from_secs(20);
/// A server ends by itself when its input is closed.
const SERVER_END: Duration = Duration::from_secs(5);
const NO_WINDOW: u32 = 0x0800_0000;
const NEW_CONSOLE: u32 = 0x0000_0010;
const ADDRESS_NAME: &str = "claude.exe";

#[derive(Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum Request {
    Report { report: Report },
    Ask { report: Report, questions: Vec<hooks::Asked> },
    /// `key` belongs to the assistant of the window.
    Call { tool: String, arguments: Value, key: Option<String> },
    Status { limits: Limits },
}

/// What the window and the screens show.
#[derive(Clone, Debug, Default, Serialize)]
pub struct Snapshot {
    sessions: Vec<Session>,
    /// Id of the session that the user looks at: chosen by turning, or the most urgent one.
    front: Option<String>,
    question: Option<Question>,
    limits: Limits,
    /// Of the subscription of ChatGPT, as Codex tells them.
    codex: Limits,
    /// When each program has last told something, since this one started.
    heard: HashMap<Provider, u64>,
}

/// The conversation of the assistant and its process. A message is a line for a process that keeps running.
#[derive(Default)]
struct Talk { provider: Provider, session: Option<String>, child: Option<Child>, input: Option<ChildStdin>, busy: bool, /** Tells the lines of an older process from those of this one. */ run: u64, key: String }

/// Limits of another provider. Its program tells them only when it is asked.
#[derive(Default)]
struct Subscription {
    limits: Limits,
    /// A screen shows them, so they are asked for.
    wanted: bool,
    /// They have been asked for since then.
    asked: bool,
}

#[derive(Default)]
struct Inner {
    /// Claude Code tells about its sessions, because the user has turned it on.
    on: bool,
    sessions: Sessions,
    questions: Vec<(Question, mpsc::Sender<Option<usize>>)>,
    calls: HashMap<u64, mpsc::Sender<Result<String, String>>>,
    next: u64,
    chosen: Option<(String, u64)>,
    /// There are modules on which a question can be answered.
    ready: bool,
    /// Claude outside of this window may use the tools.
    tools: bool,
    /// Commands may be allowed on the dial, and it is there.
    commands: bool,
    /// The question whose command has been shown to its end.
    read: Option<u64>,
    limits: Limits,
    codex: Subscription,
    heard: HashMap<Provider, u64>,
}

pub struct Claude { app: AppHandle, pipe: String, inner: Mutex<Inner>, talk: Mutex<Talk>, problem: Option<String> }

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> { mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }
fn now() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|time| time.as_millis() as u64).unwrap_or_default() }

impl Inner {
    /// A screen has just started to show limits that nobody has asked for.
    fn is_waiting(&self) -> bool { self.codex.wanted && self.codex.limits == Limits::default() && !self.codex.asked }
    fn front(&self) -> Option<&Session> {
        let chosen = self.chosen.as_ref().filter(|(_, until)| *until > now()).and_then(|(id, _)| self.sessions.list().iter().find(|session| session.id == *id).map(|session| session.slot));
        chosen.and_then(|slot| self.sessions.at(slot)).or_else(|| self.sessions.urgent())
    }
    fn snapshot(&self) -> Snapshot { Snapshot { sessions: self.sessions.list(), front: self.front().map(|session| session.id.clone()), question: self.questions.first().map(|(question, _)| question.clone()), limits: self.limits, codex: self.codex.limits, heard: self.heard.clone() } }
}

impl Claude {
    pub fn start(app: AppHandle) -> Self {
        // A test build has its own pipe, so it does not take over the hooks of the installed application.
        let pipe = format!("{}-claude", app.config().identifier);
        let answers = app.clone();
        let served = executor::serve_pipe(&pipe, Arc::new(move |line, waits| match (serde_json::from_str(line), answers.try_state::<Self>()) {
            (Ok(request), Some(claude)) => claude.answer(request, waits).to_string(),
            _ => "{}".into(),
        }));
        let problem = served.err().map(|error| format!("Nie udało się przygotować połączenia z Claude: {error}"));
        if let Some(problem) = &problem { crate::journal::write(&app, &format!("[CLAUDE-ERROR] {problem}")); }
        let watched = app.clone();
        thread::spawn(move || {
            thread::sleep(FIRST_CHECK);
            if let Some(claude) = watched.try_state::<Self>() { let _ = claude.connection(); }
            loop {
                if let Some(claude) = watched.try_state::<Self>() { claude.look(); }
                thread::sleep(CHECK);
            }
        });
        let asked = app.clone();
        thread::spawn(move || loop {
            if let Some(claude) = asked.try_state::<Self>() { claude.ask_limits(); }
            // A wish that comes meanwhile does not wait for the whole time.
            for _ in 0..LIMITS_CHECK.as_secs() { thread::sleep(Duration::from_secs(1)); if asked.try_state::<Self>().is_some_and(|claude| lock(&claude.inner).is_waiting()) { break; } }
        });
        Self { app, pipe, inner: Mutex::default(), talk: Mutex::default(), problem }
    }

    /// The own server of the program does it with the account of the user and ends at once.
    fn ask_limits(&self) {
        {
            let mut inner = lock(&self.inner);
            if !inner.codex.wanted { return; }
            inner.codex.asked = true;
        }
        let Some(limits) = find_program(Provider::Codex).and_then(|program| ask_server(&program, &others::limit_question(env!("CARGO_PKG_VERSION")), others::limits_from)) else { return };
        let changed = lock(&self.inner).codex.limits.learn(limits, now());
        if changed { self.show(); }
    }

    /// Reads the settings of Claude Code, and remembers whether it tells about its sessions.
    fn connection(&self) -> Result<hooks::Connection, String> {
        let (settings, _) = claude_files()?;
        let found = hooks::connection(&hooks::read_settings(fs::read_to_string(settings).ok().as_deref())?, &own_program()?, &self.pipe);
        lock(&self.inner).on = found.on;
        Ok(found)
    }

    /// Finds the sessions that run now, also those that wait since before this application started, and forgets the ended ones.
    fn look(&self) {
        let own = self.folder().ok();
        let running = if lock(&self.inner).on { running_sessions().into_iter().filter(|session| own.as_deref() != Some(Path::new(&session.folder))).collect() } else { Vec::new() };
        let changed = {
            let mut inner = lock(&self.inner);
            let gone = !inner.sessions.is_empty() && inner.sessions.tidy(now(), executor::is_running);
            // It may have been turned off in the meantime.
            let found = inner.on && inner.sessions.list_running(running, now());
            let ended = inner.codex.limits.learn(Limits::default(), now());
            inner.limits.learn(Limits::default(), now()) || gone || found || ended
        };
        if changed { self.show(); }
    }

    fn show(&self) {
        let snapshot = lock(&self.inner).snapshot();
        let _ = self.app.emit("claude-state", snapshot);
    }

    /// The assistants work in it and read its files, so it has the path that they know.
    fn folder(&self) -> Result<PathBuf, String> {
        let folder = self.app.path().app_data_dir().map_err(|error| error.to_string())?.join("claude");
        fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
        Ok(executor::path_for_others(folder))
    }

    fn report(&self, report: &Report) {
        // The assistant of this window is not a session of the user.
        if self.folder().is_ok_and(|own| Path::new(&report.folder) == own) { return; }
        let (mut inner, now) = (lock(&self.inner), now());
        let before = inner.heard.insert(report.provider, now);
        // The window shows the time to the minute.
        let news = before.is_none_or(|before| now / 60_000 != before / 60_000);
        let changed = inner.sessions.report(report, now) || news;
        drop(inner);
        if changed { self.show(); }
    }

    fn answer(&self, request: Request, waits: &dyn Fn() -> bool) -> Value {
        match request {
            Request::Report { report } => {
                if matches!(report.event.as_str(), "PermissionRequest" | "PreToolUse") { self.note(&format!("A question about {} stays in the window of {}.", report.tool.as_deref().unwrap_or("a tool"), report.provider.name())); }
                self.report(&report);
                json!({})
            }
            Request::Ask { report, questions } => {
                self.report(&report);
                match self.ask(&report, questions, waits) { Some(chosen) => json!({ "chosen": chosen }), None => json!({}) }
            }
            Request::Status { limits } => { self.learn(limits); json!({}) }
            Request::Call { tool, arguments, key } => match self.call(&tool, arguments, key) { Ok(text) => json!({ "text": text }), Err(error) => json!({ "error": error }) },
        }
    }

    /// Why a question has not come to the modules is not seen anywhere else. What it was about is never written.
    fn note(&self, text: &str) { crate::journal::write(&self.app, &format!("[CLAUDE] {text}")); }

    fn learn(&self, limits: Limits) {
        let changed = lock(&self.inner).limits.learn(limits, now());
        if changed { self.show(); }
    }

    /// Shows the questions one after another. Nothing when any of them stays without an answer.
    fn ask(&self, report: &Report, questions: Vec<hooks::Asked>, waits: &dyn Fn() -> bool) -> Option<Vec<usize>> {
        let mut chosen = Vec::new();
        let count = questions.len();
        for question in questions {
            let kind = question.kind;
            let (sender, answer) = mpsc::channel();
            let (id, until) = {
                let mut inner = lock(&self.inner);
                let command = question.kind == QuestionKind::Command;
                if !(if command { inner.commands } else { inner.ready }) { drop(inner); self.note(&format!("A question ({kind:?}) stays in the window of Claude, because the modules cannot answer it now.")); return None; }
                inner.next += 1;
                let (id, came) = (inner.next, now());
                let until = came + hooks::time_for(kind, count) * 1000;
                let project = inner.sessions.list().into_iter().find(|session| session.id == report.session).map(|session| session.project).unwrap_or_default();
                inner.questions.push((Question { id, provider: report.provider, session: report.session.clone(), project, kind: question.kind, text: question.text, options: question.options, came, until }, sender));
                (id, until)
            };
            self.show();
            let given = loop {
                match answer.recv_timeout(LOOK) {
                    Ok(given) => break given,
                    Err(mpsc::RecvTimeoutError::Timeout) if now() < until && waits() => {}
                    Err(_) => break None,
                }
            };
            lock(&self.inner).questions.retain(|(question, _)| question.id != id);
            self.note(&format!("A question ({kind:?}) was on the modules: {}.", if given.is_some() { "answered" } else { "left to the window of Claude" }));
            let Some(given) = given else { self.show(); return None };
            chosen.push(given);
        }
        if chosen.is_empty() { return None; }
        lock(&self.inner).sessions.answered(&report.session, now());
        self.show();
        Some(chosen)
    }

    /// Without an id it is the question on the screen. False when it came too soon to be meant for this question.
    fn choose(&self, id: Option<u64>, index: Option<usize>) -> Result<bool, String> {
        let inner = lock(&self.inner);
        let (question, sender) = inner.questions.iter().find(|(question, _)| id.is_none_or(|id| id == question.id)).ok_or("Claude o nic teraz nie pyta.")?;
        let count = if question.options.is_empty() { 2 } else { question.options.len() };
        if index.is_some_and(|index| index >= count) { return Err("To pytanie ma mniej odpowiedzi.".into()); }
        if now() < question.came + MEANT_BEFORE { return Ok(false); }
        if question.kind == QuestionKind::Command && index == Some(0) && inner.read != Some(question.id) { return Err("Najpierw przeczytaj na Dialu całe polecenie. Obrót przewija je dalej.".into()); }
        sender.send(index).map(|()| true).map_err(|_| "Claude już nie czeka na tę odpowiedź.".into())
    }

    pub fn perform(&self, task: ClaudeTask) -> Result<(), String> {
        match task {
            ClaudeTask::Answer(index) => self.choose(None, index).map(|_| ()),
            ClaudeTask::Show(place) => {
                let session = { let inner = lock(&self.inner); match place { Some(slot) => inner.sessions.at(slot), None => inner.front() }.cloned() };
                self.bring(&session.ok_or("Nie ma teraz takiej sesji Claude Code.")?)
            }
            ClaudeTask::Prompt { place, text } => self.prompt(place, &text),
            ClaudeTask::Stop(place) => self.interrupt(place),
            ClaudeTask::New { folder, terminal: false, text } => executor::new_session(&folder, &text),
            ClaudeTask::New { folder, terminal: true, text } => executor::new_session_in_terminal(&find_claude().ok_or("Nie znaleziono Claude Code na tym komputerze.")?, &folder, &text),
            ClaudeTask::Browse(adjust) => {
                {
                    let mut inner = lock(&self.inner);
                    let all = inner.sessions.list();
                    let Some(at) = inner.front().and_then(|front| all.iter().position(|session| session.id == front.id)) else { return Ok(()) };
                    let next = match adjust { Adjust::By(steps) => (at as i32 + steps).rem_euclid(all.len() as i32) as usize, Adjust::To(level) => usize::from(level) * (all.len() - 1) / 100 };
                    inner.chosen = Some((all[next].id.clone(), now() + CHOSEN_TIME));
                }
                self.show();
                // The most urgent one comes back by itself.
                let app = self.app.clone();
                thread::spawn(move || { thread::sleep(Duration::from_millis(CHOSEN_TIME + 50)); if let Some(claude) = app.try_state::<Self>() { claude.show(); } });
                Ok(())
            }
        }
    }

    /// Only a session that waits for the user gets a prompt. While it asks for a permission, Enter would give it.
    fn prompt(&self, place: Option<usize>, text: &str) -> Result<(), String> {
        let session = { let inner = lock(&self.inner); match place { Some(slot) => inner.sessions.at(slot), None => inner.front() }.cloned() }.ok_or("Nie ma teraz takiej sesji Claude Code.")?;
        // Other programs take a text and a key that come so fast for something pasted.
        if session.provider != Provider::Claude { return Err("Polecenie można wysłać tylko do sesji Claude Code.".into()); }
        match session.state {
            SessionState::Asks => return Err("Claude czeka na odpowiedź, więc polecenie nie zostało wysłane.".into()),
            SessionState::Working => return Err("Claude jeszcze pracuje, więc polecenie nie zostało wysłane.".into()),
            SessionState::Ready | SessionState::Done => {}
        }
        match session.process.filter(|_| session.terminal) {
            Some((id, from)) if executor::is_running(id, from) => run_own(TYPE_ARG, id, text),
            Some(_) => Err("Nie ma teraz takiej sesji Claude Code.".into()),
            None => executor::write_in_application(session.process.map(|(id, _)| id), &session.folder, text),
        }
    }

    /// Escape means something else in a session that asks or waits, so only a working one gets it.
    fn interrupt(&self, place: Option<usize>) -> Result<(), String> {
        let session = { let inner = lock(&self.inner); match place { Some(slot) => inner.sessions.at(slot), None => inner.sessions.working() }.cloned() }.filter(|session| session.state == SessionState::Working).ok_or("Żadna taka sesja teraz nie pracuje.")?;
        let process = session.process.filter(|(id, from)| session.terminal && executor::is_running(*id, *from)).ok_or("Przerwać można tylko sesję w terminalu.")?.0;
        run_own(STOP_ARG, process, "")?;
        lock(&self.inner).sessions.interrupted(&session.id, now());
        self.show();
        Ok(())
    }

    fn bring(&self, session: &Session) -> Result<(), String> { executor::show_session(session.process.map(|(id, _)| id), &session.folder) }

    /// The window does what the tool asks for, because it knows the profiles.
    fn call(&self, tool: &str, arguments: Value, key: Option<String>) -> Result<String, String> {
        let own = key.is_some_and(|key| { let talk = lock(&self.talk); !talk.key.is_empty() && talk.key == key });
        let (sender, result) = mpsc::channel();
        let id = {
            let mut inner = lock(&self.inner);
            if !own && !inner.tools { return Err("The user has not allowed Claude to work with profiles. They can turn it on in MasterHUB X: Integrations, Claude.".into()); }
            inner.next += 1;
            let id = inner.next;
            inner.calls.insert(id, sender);
            id
        };
        self.app.emit("claude-call", json!({ "id": id, "tool": tool, "arguments": arguments, "assistant": own })).map_err(|error| error.to_string())?;
        let answer = result.recv_timeout(CALL_TIME).unwrap_or_else(|_| Err("The window of MasterHUB X does not answer. Ask the user to open it.".into()));
        lock(&self.inner).calls.remove(&id);
        answer
    }

    fn tell(&self, event: talk::Event) { let _ = self.app.emit("claude-talk", event); }

    fn begin(&self, language: &str) -> Result<(), String> {
        let program = find_claude().ok_or("Nie znaleziono Claude Code na tym komputerze.")?;
        let own = own_program()?;
        let folder = self.folder()?;
        let file = folder.join("tools.json");
        let mut talk = lock(&self.talk);
        talk.provider = Provider::Claude;
        talk.key = executor::random_token()?;
        fs::write(&file, talk::tools_file(&own, &[MCP_ARG, &self.pipe, &talk.key])).map_err(|error| error.to_string())?;
        let mut child = Command::new(program).args(talk::arguments(&file.to_string_lossy(), language, talk.session.as_deref())).current_dir(&folder)
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).creation_flags(NO_WINDOW).spawn().map_err(|error| format!("Nie udało się uruchomić Claude Code: {error}"))?;
        let (Some(output), Some(errors)) = (child.stdout.take(), child.stderr.take()) else { return Err("Nie udało się uruchomić Claude Code.".into()) };
        talk.input = child.stdin.take();
        talk.child = Some(child);
        self.listen(talk, output, errors);
        Ok(())
    }

    /// Starts a program of another provider with one message. It ends together with its answer.
    fn begin_other(&self, provider: Provider, text: &str, language: &str) -> Result<(), String> {
        let program = find_program(provider).ok_or_else(|| missing(provider))?;
        let own = own_program()?;
        let folder = self.folder()?;
        let mut talk = lock(&self.talk);
        talk.provider = provider;
        talk.key = executor::random_token()?;
        let tools = [MCP_ARG, self.pipe.as_str(), talk.key.as_str()];
        if provider == Provider::Gemini {
            let file = folder.join(others::tools_folder_file());
            file.parent().map_or(Ok(()), fs::create_dir_all).and_then(|()| fs::write(&file, talk::tools_file(&own, &tools))).map_err(|error| error.to_string())?;
        }
        let start = others::start(provider, text, language, talk.session.as_deref(), &own, &tools);
        let problem = |error: std::io::Error| format!("Nie udało się uruchomić programu {}: {error}", provider.name());
        let mut child = Command::new(program).args(start.arguments).current_dir(&folder).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).creation_flags(NO_WINDOW).spawn().map_err(problem)?;
        let (Some(output), Some(errors), Some(mut input)) = (child.stdout.take(), child.stderr.take(), child.stdin.take()) else { return Err(problem(std::io::ErrorKind::BrokenPipe.into())) };
        talk.child = Some(child);
        self.listen(talk, output, errors);
        // Without the end of the input the program would wait for more.
        input.write_all(start.input.as_bytes()).map_err(problem)
    }

    /// Reads the answers of a process that has just been started.
    fn listen(&self, mut talk: MutexGuard<'_, Talk>, output: ChildStdout, errors: ChildStderr) {
        talk.run += 1;
        let (run, provider, app) = (talk.run, talk.provider, self.app.clone());
        thread::spawn(move || {
            let said = thread::spawn(move || { let mut text = String::new(); let _ = errors.take(64 * 1024).read_to_string(&mut text); text });
            let claude = app.state::<Self>();
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                let (session, events) = if provider == Provider::Claude { talk::read_line(&line) } else { others::read_line(provider, &line) };
                {
                    let mut talk = lock(&claude.talk);
                    if talk.run != run { return; }
                    if session.is_some() { talk.session = session; }
                    if events.contains(&talk::Event::End) { talk.busy = false; }
                }
                for event in events { claude.tell(event); }
                if provider != Provider::Claude { continue; }
                if let Ok(line) = serde_json::from_str::<Value>(&line) { claude.learn(Limits::of_event(&line)); }
            }
            let (child, busy) = {
                let mut talk = lock(&claude.talk);
                if talk.run != run { return; }
                talk.input = None;
                (talk.child.take(), std::mem::take(&mut talk.busy))
            };
            if let Some(mut child) = child { let _ = child.wait(); }
            if busy { claude.tell(talk::failure(&said.join().unwrap_or_default())); claude.tell(talk::Event::End); }
        });
    }

    /// Ends the process. The next message goes on with the same conversation, unless it is forgotten.
    fn end(&self, forget: bool) {
        let mut talk = lock(&self.talk);
        talk.run += 1;
        talk.input = None;
        if forget { talk.session = None; }
        if let Some(mut child) = talk.child.take() { let _ = child.kill(); let _ = child.wait(); }
        if std::mem::take(&mut talk.busy) { drop(talk); self.tell(talk::Event::End); }
    }

    /// The process must not outlive the application.
    pub fn close(&self) { self.end(false); }
}

/// A process has one console, so another one of this program goes into the console of the session.
fn run_own(what: &str, process: u32, text: &str) -> Result<(), String> {
    let problem = |error: std::io::Error| format!("Nie udało się wpisać polecenia do terminala: {error}");
    let mut child = Command::new(own_program()?).args([what, &process.to_string()]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).creation_flags(NO_WINDOW).spawn().map_err(problem)?;
    if let Some(mut input) = child.stdin.take() { input.write_all(text.as_bytes()).map_err(problem)?; }
    let output = child.wait_with_output().map_err(problem)?;
    if output.status.success() && output.stdout.is_empty() { Ok(()) } else { Err(String::from_utf8_lossy(&output.stdout).trim().to_string()) }
}

/// Written into the settings of other programs, so it has to stay the same after an update.
fn own_program() -> Result<String, String> { executor::program_for_others().map(|path| path.to_string_lossy().into_owned()).map_err(|error| error.to_string()) }

/// Tests have a folder of their own, so that they do not touch the settings of the user.
fn home() -> Option<PathBuf> { std::env::var_os("MASTERHUB_X_HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from) }

/// The folder with the settings of Claude Code, and the file with its MCP servers.
fn claude_files() -> Result<(PathBuf, PathBuf), String> {
    if let Some(folder) = std::env::var_os("CLAUDE_CONFIG_DIR").filter(|folder| !folder.is_empty()).map(PathBuf::from) { return Ok((folder.join("settings.json"), folder.join(".claude.json"))); }
    let home = home().ok_or("Nie znaleziono folderu użytkownika.")?;
    Ok((home.join(".claude").join("settings.json"), home.join(".claude.json")))
}

/// What Claude Code writes about its processes. The files next to them, with other endings, are secrets of Claude and are not touched.
fn running_sessions() -> Vec<Running> {
    let Some(folder) = claude_files().ok().and_then(|(settings, _)| Some(settings.parent()?.join("sessions"))) else { return Vec::new() };
    let files = fs::read_dir(folder).into_iter().flatten().flatten().map(|entry| entry.path()).filter(|path| path.extension().is_some_and(|kind| kind == "json"));
    files.filter(|path| fs::metadata(path).is_ok_and(|data| data.len() <= SESSION_FILE))
        .filter_map(|path| Running::read(&serde_json::from_str(&fs::read_to_string(path).ok()?).ok()?))
        .filter(|session| executor::is_running(session.process.0, session.process.1)).collect()
}

/// All folders that match, one level for every part. The newest version comes first.
fn matching(root: PathBuf, levels: usize) -> Vec<PathBuf> {
    let mut found = vec![root];
    for _ in 0..levels { found = found.into_iter().flat_map(|folder| fs::read_dir(folder).into_iter().flatten().flatten().map(|entry| entry.path())).collect(); }
    found
}

/// Claude Code installed on its own comes first. The application of Claude has a copy as well.
fn find_claude() -> Option<PathBuf> {
    let from_path = std::env::var_os("PATH").map(|path| std::env::split_paths(&path).map(|folder| folder.join(ADDRESS_NAME)).collect::<Vec<_>>()).unwrap_or_default();
    let var = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let mut places = from_path;
    places.extend(home().map(|home| home.join(r".local\bin\claude.exe")));
    places.extend(var("APPDATA").map(|folder| folder.join(r"npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe")));
    if let Some(found) = places.into_iter().find(|place| place.is_file()) { return Some(found); }
    let mut copies: Vec<PathBuf> = var("APPDATA").map(|folder| matching(folder.join(r"Claude\claude-code"), 1)).unwrap_or_default();
    if let Some(local) = var("LOCALAPPDATA") {
        copies.extend(matching(local.join("Claude-Data"), 1).into_iter().flat_map(|folder| matching(folder.join("claude-code"), 2)));
    }
    copies.into_iter().map(|folder| folder.join(ADDRESS_NAME)).filter(|file| file.is_file()).max_by_key(|file| fs::metadata(file).and_then(|data| data.modified()).ok())
}

fn missing(provider: Provider) -> String { format!("Nie znaleziono programu {} na tym komputerze.", provider.name()) }

/// The program of a provider as it was installed: on its own, or with npm. Only a real program is taken, because a script of npm cannot get every text.
/// The application of Codex from the Store brings the same program with it.
fn find_program(provider: Provider) -> Option<PathBuf> {
    if provider == Provider::Claude { return find_claude(); }
    let file = format!("{}.exe", provider.program());
    let var = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let mut places: Vec<PathBuf> = var("PATH").map(|path| std::env::split_paths(&path).map(|folder| folder.join(&file)).collect()).unwrap_or_default();
    places.extend(home().map(|home| home.join(r".local\bin").join(&file)));
    if provider == Provider::Codex {
        let inside = r"vendor\x86_64-pc-windows-msvc\codex\codex.exe";
        places.extend(var("APPDATA").map(|folder| folder.join(r"npm\node_modules\@openai")).into_iter().flat_map(|folder| [folder.join("codex").join(inside), folder.join(r"codex\node_modules\@openai\codex-win32-x64").join(inside)]));
        places.extend(var("LOCALAPPDATA").map(|folder| folder.join(r"Programs\OpenAI\Codex\bin").join(&file)));
        places.extend(packages("OpenAI.Codex_").into_iter().map(|folder| folder.join(r"app\resources").join(&file)));
    } else { places.extend(var("LOCALAPPDATA").map(|folder| folder.join(r"agy\bin").join(&file))); }
    places.into_iter().find(|place| place.is_file())
}

/// The folders of applications from the Store that this user has, the newest first. After an update an older one may still be on the list.
fn packages(name: &str) -> Vec<PathBuf> {
    let Ok(all) = windows_registry::CURRENT_USER.open(r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages") else { return Vec::new() };
    let mut found: Vec<String> = all.keys().map(|keys| keys.filter(|key| key.starts_with(name)).collect()).unwrap_or_default();
    found.sort_by_key(|key| std::cmp::Reverse(key[name.len()..].split(['.', '_']).map_while(|part| part.parse::<u32>().ok()).collect::<Vec<_>>()));
    found.iter().filter_map(|key| all.open(key).ok()?.get_string("PackageRootFolder").ok()).map(PathBuf::from).collect()
}

/// The application of a provider with a window. The one of Codex has the program in it, and the one of Antigravity does not.
fn find_application(provider: Provider) -> Option<PathBuf> {
    if provider != Provider::Gemini { return None; }
    let folder = PathBuf::from(std::env::var_os("LOCALAPPDATA")?);
    Some(folder.join(r"Programs\antigravity\Antigravity.exe")).filter(|file| file.is_file())
}

/// The file with the hooks of another provider.
fn hooks_file(provider: Provider) -> Result<PathBuf, String> {
    let own = |name: &str| std::env::var_os(name).filter(|folder| !folder.is_empty()).map(PathBuf::from);
    let chosen = match provider { Provider::Codex => own("CODEX_HOME").map(|folder| folder.join("hooks.json")), _ => None };
    if let Some(file) = chosen { return Ok(file); }
    let home = home().ok_or("Nie znaleziono folderu użytkownika.")?;
    Ok(home.join(match provider { Provider::Codex => r".codex\hooks.json", _ => r".gemini\config\hooks.json" }))
}

fn read_file(file: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(file) { Ok(text) => Ok(Some(text)), Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None), Err(error) => Err(format!("Nie udało się odczytać ustawień: {error}")) }
}

type Lines = Box<dyn Iterator<Item = String>>;

/// Asks the server that Codex has for editors, and ends it. The answer needs the network.
fn ask_server<T: Send + 'static>(program: &Path, question: &str, read: impl FnOnce(Lines) -> Option<T> + Send + 'static) -> Option<T> {
    let mut child = Command::new(program).arg(others::SERVER).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).creation_flags(NO_WINDOW).spawn().ok()?;
    let (sender, answer) = mpsc::channel();
    let output = child.stdout.take();
    let mut input = child.stdin.take();
    thread::spawn(move || { if let Some(found) = output.and_then(|output| read(Box::new(BufReader::new(output).lines().map_while(Result::ok)))) { let _ = sender.send(found); } });
    let asked = input.as_mut().is_some_and(|input| input.write_all(question.as_bytes()).and_then(|()| input.flush()).is_ok());
    let found = if asked { answer.recv_timeout(SERVER_TIME).ok() } else { None };
    // The end of the input reaches every process that it has started.
    drop(input);
    let closed = Instant::now();
    while closed.elapsed() < SERVER_END && matches!(child.try_wait(), Ok(None)) { thread::sleep(Duration::from_millis(50)); }
    let _ = child.kill();
    let _ = child.wait();
    found
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OtherSetup {
    provider: Provider,
    #[serde(flatten)]
    hooks: hooks::Connection,
    installed: bool,
    /// Only its application with a window is here, which this program can neither ask nor sign in.
    only_application: bool,
    /// Nothing when the program does not tell.
    signed_in: Option<bool>,
}

/// Whether the programs of the other providers are here, whether they tell about their sessions, and whether they have an account.
#[tauri::command(async)]
pub fn get_other_setups(claude: State<'_, Claude>) -> Result<Vec<OtherSetup>, String> {
    let own = own_program()?;
    // Each of them may need a moment, so they are asked at the same time.
    let accounts: Vec<_> = Provider::OTHERS.into_iter().map(|provider| { let program = find_program(provider); (provider, program.is_some(), thread::spawn(move || program.and_then(|program| other_account(provider, &program)))) }).collect();
    Ok(accounts.into_iter().map(|(provider, installed, account)| {
        let file = hooks_file(provider).ok().and_then(|file| read_file(&file).ok()).and_then(|text| hooks::read_settings(text.as_deref()).ok()).unwrap_or_default();
        let only_application = !installed && find_application(provider).is_some();
        OtherSetup { provider, hooks: others::connection(&file, provider, &own, &claude.pipe), installed: installed || only_application, only_application, signed_in: account.join().unwrap_or_default() }
    }).collect())
}

/// Both programs tell it with the number they end with, and what they print is not read.
fn other_account(provider: Provider, program: &Path) -> Option<bool> {
    let question: &[&str] = if provider == Provider::Codex { &["login", "status"] } else { &["login", "--status"] };
    let status = Command::new(program).args(question).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).creation_flags(NO_WINDOW).status().ok()?;
    match status.code() { Some(0) => Some(true), Some(1) => Some(false), _ => None }
}

/// Adds the entries of this application to the hooks of another provider, or takes them away.
#[tauri::command(async)]
pub fn set_other_hooks(claude: State<'_, Claude>, provider: Provider, on: bool, answers: bool) -> Result<(), String> {
    if let Some(problem) = claude.problem.as_ref().filter(|_| on) { return Err(problem.clone()); }
    let file = hooks_file(provider)?;
    let old = read_file(&file)?;
    let settings = others::with_hooks(hooks::read_settings(old.as_deref())?, provider, &own_program()?, &claude.pipe, on, answers)?;
    write_settings(&file, old.as_deref(), &settings)?;
    if !on { lock(&claude.inner).sessions.clear(provider); claude.show(); }
    Ok(())
}

/// Opens a terminal in which the user signs in to their own account of another provider, or signs out without one.
#[tauri::command(async)]
pub fn sign_in_other(claude: State<'_, Claude>, provider: Provider, out: bool) -> Result<(), String> {
    let program = find_program(provider).ok_or_else(|| missing(provider))?;
    if lock(&claude.talk).provider == provider { claude.end(true); }
    let mut command = Command::new(&program);
    let problem = |error: std::io::Error| format!("Nie udało się uruchomić programu {}: {error}", provider.name());
    if out { return command.arg("logout").stdin(Stdio::null()).creation_flags(NO_WINDOW).output().map(|_| ()).map_err(problem); }
    if SIGNING_IN.swap(true, Ordering::Relaxed) { return Err("Okno logowania jest już otwarte.".into()); }
    let mut child = command.arg("login").creation_flags(NEW_CONSOLE).spawn().map_err(|error| { SIGNING_IN.store(false, Ordering::Relaxed); problem(error) })?;
    let app = claude.app.clone();
    thread::spawn(move || {
        let _ = child.wait();
        SIGNING_IN.store(false, Ordering::Relaxed);
        let _ = app.emit("other-account", provider);
    });
    Ok(())
}

/// Shows the window of an application, where the user signs in.
#[tauri::command(async)]
pub fn open_ai_application(provider: Provider) -> Result<(), String> {
    let program = find_application(provider).ok_or_else(|| missing(provider))?;
    // It must not end together with this program, and it has its own output.
    Command::new(program).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map(|_| ()).map_err(|error| format!("Nie udało się uruchomić programu {}: {error}", provider.name()))
}

/// Whether the limits of ChatGPT are on a screen now.
#[tauri::command]
pub fn watch_limits(claude: State<'_, Claude>, on: bool) {
    let codex = &mut lock(&claude.inner).codex;
    if on && !codex.wanted { codex.asked = false; }
    codex.wanted = on;
}

/// The old file stays next to it, and the new one replaces it at once.
fn write_settings(file: &Path, old: Option<&str>, settings: &Value) -> Result<(), String> {
    let problem = |error: std::io::Error| format!("Nie udało się zapisać ustawień Claude Code: {error}");
    if let Some(folder) = file.parent() { fs::create_dir_all(folder).map_err(problem)?; }
    if let Some(old) = old { fs::write(file.with_extension("json.masterhub-x-backup"), old).map_err(problem)?; }
    let fresh = file.with_extension("json.masterhub-x-new");
    fs::write(&fresh, format!("{settings:#}\n")).map_err(problem)?;
    fs::rename(&fresh, file).map_err(problem)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Setup {
    #[serde(flatten)]
    hooks: hooks::Connection,
    /// The tools are on the list of Claude.
    tools: bool,
    /// Claude Code is on this computer.
    installed: bool,
    /// What a user can write in a terminal to add the tools.
    command: String,
}

/// How the settings of Claude look now. They may have been changed by the user or by another program.
#[tauri::command(async)]
pub fn get_claude_setup(claude: State<'_, Claude>) -> Result<Setup, String> {
    let (_, servers) = claude_files()?;
    let own = own_program()?;
    let read = |file: &Path| hooks::read_settings(fs::read_to_string(file).ok().as_deref());
    let tools = read(&servers).is_ok_and(|all| all["mcpServers"][mcp::SERVER_NAME]["args"][1] == claude.pipe.as_str());
    Ok(Setup { hooks: claude.connection()?, tools, installed: find_claude().is_some(), command: format!("claude mcp add --scope user {} -- \"{own}\" {MCP_ARG} {}", mcp::SERVER_NAME, claude.pipe) })
}

/// Changes the settings of Claude Code and nothing else in them.
fn change_settings(change: impl FnOnce(Value) -> Result<Value, String>) -> Result<(), String> {
    let (file, _) = claude_files()?;
    let old = match fs::read_to_string(&file) { Ok(text) => Some(text), Err(error) if error.kind() == std::io::ErrorKind::NotFound => None, Err(error) => return Err(format!("Nie udało się odczytać ustawień Claude Code: {error}")) };
    let settings = change(hooks::read_settings(old.as_deref())?)?;
    write_settings(&file, old.as_deref(), &settings)
}

/// Adds the entries of this application to the settings of Claude Code, or takes them away.
#[tauri::command(async)]
pub fn set_claude_hooks(claude: State<'_, Claude>, on: bool, answers: bool) -> Result<(), String> {
    if let Some(problem) = claude.problem.as_ref().filter(|_| on) { return Err(problem.clone()); }
    let own = own_program()?;
    change_settings(|settings| hooks::with_hooks(settings, &own, &claude.pipe, on, answers))?;
    lock(&claude.inner).on = on;
    if on { claude.look(); } else { lock(&claude.inner).sessions.clear(Provider::Claude); claude.show(); }
    Ok(())
}

/// Makes this program the status line of Claude Code, because only there it tells the limits. A line of the user stays.
#[tauri::command(async)]
pub fn set_claude_limits(claude: State<'_, Claude>, on: bool) -> Result<(), String> {
    if let Some(problem) = claude.problem.as_ref().filter(|_| on) { return Err(problem.clone()); }
    let own = own_program()?;
    change_settings(|settings| hooks::with_status_line(settings, &own, &claude.pipe, on))
}

/// Adds the tools to Claude, or removes them. Claude Code changes its own list.
#[tauri::command(async)]
pub fn set_claude_tools(claude: State<'_, Claude>, on: bool) -> Result<(), String> {
    let program = find_claude().ok_or("Nie znaleziono Claude Code na tym komputerze.")?;
    let run = |arguments: &[&str]| Command::new(&program).args(arguments).stdin(Stdio::null()).creation_flags(NO_WINDOW).output().map_err(|error| format!("Nie udało się uruchomić Claude Code: {error}"));
    // It refuses to add a name that it already has.
    let removed = run(&["mcp", "remove", "--scope", "user", mcp::SERVER_NAME])?;
    if !on { return if removed.status.success() || !claude_files().and_then(|(_, file)| hooks::read_settings(fs::read_to_string(file).ok().as_deref())).is_ok_and(|all| all["mcpServers"][mcp::SERVER_NAME].is_object()) { Ok(()) } else { Err("Claude Code nie usunął narzędzi ze swojej listy.".into()) }; }
    let added = run(&["mcp", "add", "--scope", "user", mcp::SERVER_NAME, "--", &own_program()?, MCP_ARG, &claude.pipe])?;
    if added.status.success() { Ok(()) } else { Err(format!("Claude Code nie dodał narzędzi: {}", String::from_utf8_lossy(&added.stderr).trim())) }
}

#[tauri::command]
pub fn get_claude_state(claude: State<'_, Claude>) -> Snapshot { lock(&claude.inner).snapshot() }

/// Whether questions can be answered on the modules now, and whether Claude may use the tools.
#[tauri::command]
pub fn set_claude(claude: State<'_, Claude>, ready: bool, tools: bool, commands: bool) {
    let mut inner = lock(&claude.inner);
    (inner.ready, inner.tools, inner.commands) = (ready, tools, commands);
}

/// The dial has shown the command to its end, so it can be allowed.
#[tauri::command]
pub fn claude_question_read(claude: State<'_, Claude>, id: u64) { lock(&claude.inner).read = Some(id); }

/// Without an answer the question goes to the window of Claude.
#[tauri::command]
pub fn answer_claude(claude: State<'_, Claude>, id: u64, index: Option<usize>) -> Result<bool, String> { claude.choose(Some(id), index) }

/// Shows a question of this application on the modules, so that the user can see how answering works. Gives the number of the chosen answer.
#[tauri::command(async)]
pub fn try_claude_question(claude: State<'_, Claude>, text: String, options: Vec<String>) -> Result<Option<usize>, String> {
    {
        let inner = lock(&claude.inner);
        if !inner.ready { return Err("Podłącz IPS Dial albo ustaw na widocznej stronie przycisk „Odpowiedz Claude”.".into()); }
        if !inner.questions.is_empty() { return Err("Na modułach jest już pytanie.".into()); }
    }
    Ok(claude.ask(&Report::default(), vec![hooks::Asked { kind: QuestionKind::Choice, text, options }], &|| true).and_then(|chosen| chosen.first().copied()))
}

#[tauri::command(async)]
pub fn show_claude_session(claude: State<'_, Claude>, id: String) -> Result<(), String> {
    let session = lock(&claude.inner).sessions.list().into_iter().find(|session| session.id == id);
    claude.bring(&session.ok_or("Nie ma teraz takiej sesji Claude Code.")?)
}

/// The user looks at the session, so nothing has to tell them about it.
#[tauri::command(async)]
pub fn is_claude_session_seen(claude: State<'_, Claude>, id: String) -> bool {
    let session = lock(&claude.inner).sessions.list().into_iter().find(|session| session.id == id);
    session.is_some_and(|session| executor::session_in_front(session.process.map(|(id, _)| id), &session.folder))
}

/// The window has done what a tool asked for.
#[tauri::command]
pub fn claude_result(claude: State<'_, Claude>, id: u64, text: String, failed: bool) {
    if let Some(sender) = lock(&claude.inner).calls.remove(&id) { let _ = sender.send(if failed { Err(text) } else { Ok(text) }); }
}

/// Sends a message to the assistant. The answer comes as events.
#[tauri::command(async)]
pub fn say_to_claude(claude: State<'_, Claude>, text: String, language: String, provider: Provider) -> Result<(), String> {
    // The conversation belongs to one provider.
    if lock(&claude.talk).provider != provider { claude.end(true); }
    let running = {
        let mut talk = lock(&claude.talk);
        if std::mem::replace(&mut talk.busy, true) { return Err("Asystent jeszcze odpowiada.".into()); }
        talk.input.is_some()
    };
    if provider != Provider::Claude {
        let sent = claude.begin_other(provider, &text, &language);
        if sent.is_err() { lock(&claude.talk).busy = false; }
        return sent;
    }
    let sent = (if running { Ok(()) } else { claude.begin(&language) }).and_then(|()| {
        let mut talk = lock(&claude.talk);
        let input = talk.input.as_mut().ok_or("Nie udało się uruchomić Claude Code.")?;
        writeln!(input, "{}", talk::message_line(&text)).and_then(|()| input.flush()).map_err(|error| format!("Claude Code przestał odpowiadać: {error}"))
    });
    if sent.is_err() { lock(&claude.talk).busy = false; }
    sent
}

#[tauri::command(async)]
pub fn stop_claude(claude: State<'_, Claude>, forget: bool) { claude.end(forget); }

/// Whether Claude Code has an account. The rest of its answer, such as the address of the user, is left out. `None` when it does not tell.
fn has_account(program: &Path) -> Option<bool> {
    let answer = Command::new(program).args(["auth", "status", "--json"]).stdin(Stdio::null()).creation_flags(NO_WINDOW).output().ok()?;
    signed_in(&answer.stdout)
}

fn signed_in(answer: &[u8]) -> Option<bool> { serde_json::from_slice::<Value>(answer).ok()?["loggedIn"].as_bool() }

/// For the window.
#[tauri::command(async)]
pub fn get_claude_account() -> Option<bool> { has_account(&find_claude()?) }

/// Signs Claude Code out on this computer. The application of Claude has its own account.
#[tauri::command(async)]
pub fn sign_out_claude(claude: State<'_, Claude>) -> Result<Option<bool>, String> {
    if SIGNING_IN.load(Ordering::Relaxed) { return Err("Okno logowania jest już otwarte.".into()); }
    let program = find_claude().ok_or("Nie znaleziono Claude Code na tym komputerze.")?;
    // The conversation belongs to the account.
    claude.end(true);
    let done = Command::new(&program).args(["auth", "logout"]).stdin(Stdio::null()).creation_flags(NO_WINDOW).output().map_err(|error| format!("Nie udało się uruchomić Claude Code: {error}"))?;
    let left = has_account(&program);
    // A key from the settings of the computer signs in by itself.
    if left == Some(true) || !done.status.success() { return Err("Claude Code nadal jest zalogowany. Wyloguj się poleceniem claude auth logout w terminalu.".into()); }
    Ok(left)
}

/// The window for signing in is open.
static SIGNING_IN: AtomicBool = AtomicBool::new(false);

/// Opens a terminal in which the user signs in to their own account. This application sees only whether it has worked, and tells the window.
#[tauri::command(async)]
pub fn sign_in_claude(claude: State<'_, Claude>) -> Result<(), String> {
    claude.end(false);
    let program = find_claude().ok_or("Nie znaleziono Claude Code na tym komputerze.")?;
    if SIGNING_IN.swap(true, Ordering::Relaxed) { return Err("Okno logowania jest już otwarte.".into()); }
    let mut child = Command::new(&program).args(["auth", "login"]).creation_flags(NEW_CONSOLE).spawn().map_err(|error| {
        SIGNING_IN.store(false, Ordering::Relaxed);
        format!("Nie udało się uruchomić Claude Code: {error}")
    })?;
    let app = claude.app.clone();
    thread::spawn(move || {
        let _ = child.wait();
        SIGNING_IN.store(false, Ordering::Relaxed);
        let _ = app.emit("claude-account", has_account(&program));
    });
    Ok(())
}

fn ask(pipe: &str, request: &Request) -> Option<Value> { serde_json::from_str(&executor::ask_pipe(pipe, &serde_json::to_string(request).ok()?).ok()?).ok() }

/// Claude Code has started this program after an event. Every problem is silent, because a hook must not disturb the work.
fn on_event(pipe: &str, provider: Provider, answers: bool) {
    // Antigravity wants an answer after every event, and this one changes nothing.
    if provider == Provider::Gemini { println!("{{}}"); }
    let mut text = String::new();
    // The input may have a whole file in it.
    let _ = std::io::stdin().take(64 * 1024 * 1024).read_to_string(&mut text);
    let Ok(input) = serde_json::from_str::<Value>(&text) else { return };
    let report = Report { process: executor::ai_process(provider.processes()), terminal: provider == Provider::Claude && std::env::var("CLAUDE_CODE_ENTRYPOINT").is_ok_and(|place| place == "cli"), ..others::read_report(provider, &input) };
    let questions = if answers { hooks::questions_of(&input) } else { Vec::new() };
    if questions.is_empty() { ask(pipe, &Request::Report { report }); return; }
    let Some(answer) = ask(pipe, &Request::Ask { report, questions: questions.clone() }) else { return };
    let chosen: Vec<usize> = serde_json::from_value(answer["chosen"].clone()).unwrap_or_default();
    if let Some(output) = hooks::answer(&input, &questions, &chosen) { println!("{output}"); }
}

/// Claude Code asks for its status line. The limits go to the application, and the same numbers are the line.
fn on_status(pipe: &str) {
    let mut text = String::new();
    let _ = std::io::stdin().take(1024 * 1024).read_to_string(&mut text);
    let limits = Limits::of_status(&serde_json::from_str(text.trim_start_matches('\u{feff}')).unwrap_or_default());
    if limits != Limits::default() { ask(pipe, &Request::Status { limits }); }
    println!("{}", limits.line());
}

/// The application has started this program to write a prompt into the terminal of a session.
fn on_type(process: &str) {
    let mut text = String::new();
    let _ = std::io::stdin().take(64 * 1024).read_to_string(&mut text);
    in_session(process, |process| executor::type_into_console(process, &text));
}

/// The error is all that this program says.
fn in_session(process: &str, act: impl FnOnce(u32) -> Result<(), String>) {
    if let Err(error) = process.parse().map_err(|_| String::from("Nie ma teraz takiej sesji Claude Code.")).and_then(act) { print!("{error}"); }
}

/// Claude has started this program to use its tools.
fn serve_tools(pipe: &str, key: Option<String>) {
    for line in std::io::stdin().lines().map_while(Result::ok) {
        let Ok(message) = serde_json::from_str::<Value>(&line) else { continue };
        let answer = mcp::answer(&message, env!("CARGO_PKG_VERSION"), |tool, arguments| {
            let answer = ask(pipe, &Request::Call { tool: tool.into(), arguments: arguments.clone(), key: key.clone() }).ok_or("MasterHUB X is not running. Ask the user to start it and try again.")?;
            answer["text"].as_str().map(String::from).ok_or_else(|| answer["error"].as_str().unwrap_or("MasterHUB X did not answer.").into())
        });
        let Some(answer) = answer else { continue };
        let mut output = std::io::stdout().lock();
        if writeln!(output, "{answer}").and_then(|()| output.flush()).is_err() { return; }
    }
}

/// True when Claude has started this program and not the user. Then there is no window.
pub fn serve_claude() -> bool {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    match arguments.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        // Claude Code has no name there, because its entries are older than the others.
        [EVENT_ARG, pipe, ref rest @ ..] => on_event(pipe, rest.first().and_then(|id| Provider::read(id)).unwrap_or_default(), rest.last() == Some(&ANSWER_ARG)),
        [STATUS_ARG, pipe] => on_status(pipe),
        [TYPE_ARG, process] => on_type(process),
        [STOP_ARG, process] => in_session(process, executor::interrupt_console),
        [MCP_ARG, pipe, ref rest @ ..] => serve_tools(pipe, rest.first().map(|key| key.to_string())),
        _ => return false,
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_clear_answer_tells_about_the_account() {
        assert_eq!(signed_in(br#"{"loggedIn":true,"email":"someone@example.com"}"#), Some(true));
        assert_eq!(signed_in(br#"{"loggedIn":false}"#), Some(false));
        assert_eq!((signed_in(b""), signed_in(b"error: unknown command"), signed_in(b"{}")), (None, None, None));
    }
}
