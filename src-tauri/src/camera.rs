//! Tells the window about the camera that is being set. The picture stays in memory.

use crate::actions::ActionRunner;
use crate::desk::address;
use action_executor_windows::{self as executor, CameraControl, CameraNews};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Clone, Serialize)]
struct Level { control: Option<String>, part: &'static str, value: i32, lowest: i32, percent: u8 }

/// `value` is empty when the camera takes care of it by itself, and `has` is false when it cannot be set.
#[derive(Serialize)]
pub struct Value { part: &'static str, value: Option<i32>, has: bool }

/// The `camera-picture` event has a picture for the dial, or nothing when it is over.
pub fn control(app: &AppHandle) -> CameraControl {
    let app = app.clone();
    CameraControl::start(move |news| {
        let _ = match news {
            CameraNews::Level(control, level) => app.emit("camera-level", Level { control, part: level.part.id(), value: level.value, lowest: level.lowest, percent: level.percent }),
            CameraNews::Picture(picture) => app.emit("camera-picture", Some(address(&picture))),
            CameraNews::NoPicture => app.emit("camera-picture", None::<String>),
            CameraNews::Problem(message) => { app.state::<ActionRunner>().failed(message); return; }
        };
    })
}

#[tauri::command(async)]
pub fn list_cameras() -> Vec<String> { executor::cameras() }

/// How the camera is set now. Its light stays off.
#[tauri::command(async)]
pub fn camera_values(camera: String) -> Result<Vec<Value>, String> {
    executor::camera_values(&camera).map(|values| values.into_iter().map(|value| Value { part: value.part.id(), value: value.value, has: value.has }).collect())
}
