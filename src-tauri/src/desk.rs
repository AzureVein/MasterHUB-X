//! What the keys show about the desktop: windows, live pictures and copied things. All of it stays in memory.

use action_engine::{read_part, Shape, WindowRef};
use action_executor_windows::{self as executor, ClipKeeper, ClipKind, LivePictures, View};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::{ipc::Response, AppHandle, Emitter, State};

/// Tells the window which sheet takes all keys, or that it goes away.
pub const SHEET: &str = "action-sheet";
const STILL: (i32, i32) = (960, 600);

#[derive(Default)]
pub struct Desk { pictures: Mutex<Option<LivePictures>>, wanted: Arc<Mutex<Vec<(String, View)>>>, clips: Mutex<Option<ClipKeeper>> }

fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> { value.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }

/// The window reads BMP files.
fn address(picture: &executor::Picture) -> String { format!("data:image/bmp;base64,{}", STANDARD.encode(picture.file())) }

/// The setting of a key, with two lines when it shows a part.
fn view(param: &str, part: bool) -> Option<View> {
    if part { return read_part(param).ok().map(|(shape, part)| View { shape, part: Some(part) }); }
    WindowRef::read(param).ok().map(|window| View { shape: Shape::Window(window), part: None })
}

/// Settings of the keys on the screen: whole windows and parts. Pictures come with the `pictures` event under the same texts, and an empty one takes the old one away.
#[tauri::command]
pub fn watch_pictures(app: AppHandle, desk: State<'_, Desk>, windows: Vec<String>, parts: Vec<String>) {
    let wanted: Vec<(String, View)> = windows.into_iter().map(|param| (param, false)).chain(parts.into_iter().map(|param| (param, true))).filter_map(|(param, part)| view(&param, part).map(|view| (param, view))).collect();
    let mut views: Vec<View> = Vec::new();
    for (_, view) in &wanted { if !views.contains(view) { views.push(view.clone()); } }
    *lock(&desk.wanted) = wanted;
    let mut pictures = lock(&desk.pictures);
    if views.is_empty() { *pictures = None; return; }
    let wanted = desk.wanted.clone();
    pictures.get_or_insert_with(|| LivePictures::start(move |new| {
        let wanted = lock(&wanted);
        let shown: HashMap<&str, String> = new.iter().flat_map(|(view, picture)| {
            let address = picture.as_ref().map(address).unwrap_or_default();
            wanted.iter().filter(move |(_, other)| other == view).map(move |(param, _)| (param.as_str(), address.clone()))
        }).collect();
        let _ = app.emit("pictures", shown);
    })).show(views);
}

/// A picture for choosing a part: the number of a screen or a program.
#[tauri::command(async)]
pub fn get_still(source: String) -> Result<Response, String> {
    let shape = match source.parse() { Ok(screen) => Shape::Screen(screen), Err(_) => Shape::Window(WindowRef::read(&source)?) };
    executor::still(shape, STILL.0, STILL.1).map(|picture| Response::new(picture.file()))
}

#[tauri::command(async)]
pub fn count_screens() -> usize { executor::screen_count() }

/// The lines of a set, as the action keeps them.
#[tauri::command(async)]
pub fn remember_windows() -> Vec<String> { executor::remember_windows().iter().map(action_engine::KeptWindow::line).collect() }

#[derive(Serialize)]
pub struct WindowEntry { id: String, program: String, title: String }

#[tauri::command(async)]
pub fn list_windows() -> Vec<WindowEntry> { executor::open_windows().into_iter().map(|window| WindowEntry { id: window.id.to_string(), program: window.program, title: window.title }).collect() }

#[derive(Clone, Serialize)]
struct ClipEntry { kind: &'static str, title: String, picture: Option<String>, pinned: bool }

/// After a change that did not come from the clipboard.
pub fn publish_clips(app: &AppHandle) { use tauri::Manager; publish(app, lock(&app.state::<Desk>().clips).as_ref()); }

fn publish(app: &AppHandle, keeper: Option<&ClipKeeper>) {
    let entries: Vec<ClipEntry> = keeper.map(ClipKeeper::list).unwrap_or_default().into_iter().map(|clip| ClipEntry {
        kind: match clip.kind { ClipKind::Text => "text", ClipKind::Link => "link", ClipKind::Files => "files", ClipKind::Picture => "picture" },
        title: clip.title, picture: clip.picture.as_ref().map(address), pinned: clip.pinned,
    }).collect();
    let _ = app.emit("clips", entries);
}

/// Copied things are kept only while a profile has an action for them.
#[tauri::command(async)]
pub fn watch_clips(app: AppHandle, desk: State<'_, Desk>, on: bool) -> Result<(), String> {
    let mut clips = lock(&desk.clips);
    if !on { *clips = None; }
    else if clips.is_none() {
        let handle = app.clone();
        *clips = Some(ClipKeeper::start(move || { use tauri::Manager; publish(&handle, lock(&handle.state::<Desk>().clips).as_ref()); })?);
    }
    publish(&app, clips.as_ref());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_asks_for_a_window_or_a_part() {
        assert_eq!(view("#5\nx.exe", false), Some(View { shape: Shape::Window(WindowRef::Id(5)), part: None }));
        assert_eq!(view("2\n0 0 10 10", true), Some(View { shape: Shape::Screen(2), part: Some([0, 0, 10, 10]) }));
        assert_eq!([view("", false), view("2", true)], [None, None]);
    }
}
