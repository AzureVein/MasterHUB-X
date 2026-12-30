//! The controls of a camera, through the interfaces of Windows for them. They work next to a call: the camera is asked for a value and never for
//! a picture, so its light stays as it is. Only the preview, which the user turns on for an action, asks for pictures, and they stay in memory.
//!
//! Based on `camera.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::pictures::Picture;
use action_engine::{Adjust, CameraPart, CameraTask};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};
use windows::core::{h, w, Interface, BSTR, GUID, HSTRING};
use windows::Devices::Enumeration::{DeviceClass, DeviceInformation};
use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
use windows::Media::Capture::Frames::{MediaFrameReader, MediaFrameReaderAcquisitionMode, MediaFrameSourceKind};
use windows::Media::Capture::{MediaCapture, MediaCaptureInitializationSettings, MediaCaptureMemoryPreference, MediaCaptureSharingMode, StreamingCaptureMode};
use windows::Storage::Streams::{Buffer, DataReader};
use windows::Win32::Foundation::E_ACCESSDENIED;
use windows::Win32::Media::DirectShow::{
    CameraControl_Flags_Auto, CameraControl_Flags_Manual, CameraControl_Focus, CameraControl_Zoom, IAMCameraControl, IAMVideoProcAmp, IBaseFilter, ICreateDevEnum, VideoProcAmp_Brightness, VideoProcAmp_WhiteBalance,
};
use windows::Win32::System::Com::StructuredStorage::IPropertyBag;
use windows::Win32::System::Com::{CoCreateInstance, IEnumMoniker, IMoniker, CLSCTX_INPROC_SERVER};
use windows::Win32::System::Variant::VARIANT;

/// `CLSID_SystemDeviceEnum` and `CLSID_VideoInputDeviceCategory` from strmiids.h.
const DEVICES: GUID = GUID::from_u128(0x62be5d10_60eb_11d0_bd3b_00a0c911ce86);
const CAMERAS: GUID = GUID::from_u128(0x860bb310_5d01_11d0_bd3b_00a0c911ce86);

/// The camera and its preview are let go of this long after the last turn.
const HELD_FOR: Duration = Duration::from_secs(4);
/// The preview has the size of the screen of the dial.
const SIDE: u32 = 240;
const PICTURE_GAP: Duration = Duration::from_millis(70);
const NO_CAMERA: &str = "Nie znaleziono kamery.";

/// What a camera says about one of its controls.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Range { lowest: i32, highest: i32, step: i32, usual: i32, /** The camera can take care of it by itself. */ automatic: bool }

impl Range {
    fn percent(self, value: i32) -> u8 { ((f64::from(value) - f64::from(self.lowest)) * 100.0 / (f64::from(self.highest) - f64::from(self.lowest)).max(1.0)).round().clamp(0.0, 100.0) as u8 }

    /// The nearest value that the camera takes.
    fn nearest(self, value: f64) -> i32 {
        let step = f64::from(self.step.max(1));
        let lowest = f64::from(self.lowest);
        ((lowest + ((value - lowest) / step).round() * step) as i32).clamp(self.lowest, self.highest)
    }

    fn adjusted(self, now: i32, adjust: Adjust) -> i32 {
        let whole = f64::from(self.highest) - f64::from(self.lowest);
        match adjust {
            Adjust::To(percent) => self.nearest(f64::from(self.lowest) + whole * f64::from(percent) / 100.0),
            Adjust::By(percent) => {
                let change = whole * f64::from(percent) / 100.0;
                // Less than one step of the camera would do nothing.
                let least = f64::from(self.step.max(1)) * f64::from(percent.signum());
                self.nearest(f64::from(now) + if change.abs() < least.abs() { least } else { change })
            }
        }
    }
}

/// An open camera. Tests have one of their own.
trait Controls {
    fn range(&self, part: CameraPart) -> Option<Range>;
    /// The value, and whether the camera takes care of it now.
    fn value(&self, part: CameraPart) -> Option<(i32, bool)>;
    fn set(&self, part: CameraPart, value: i32, automatic: bool) -> Result<(), String>;
}

/// Where a control is after a turn.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CameraLevel { pub part: CameraPart, pub value: i32, pub lowest: i32, pub percent: u8 }

/// `None` means that the camera does not have the control, or takes care of it by itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CameraValue { pub part: CameraPart, pub value: Option<i32>, pub has: bool }

fn missing(part: CameraPart) -> String {
    match part {
        CameraPart::Zoom => "Ta kamera nie ma regulowanego zoomu.",
        CameraPart::Brightness => "Ta kamera nie pozwala zmieniać jasności.",
        CameraPart::Focus => "Ta kamera nie pozwala ustawiać ostrości.",
        CameraPart::Warmth => "Ta kamera nie pozwala zmieniać ciepła obrazu.",
    }.into()
}

/// Some drivers answer with an empty range for what the camera does not have.
fn range_of(camera: &dyn Controls, part: CameraPart) -> Option<Range> { camera.range(part).filter(|range| range.highest > range.lowest) }

fn turn(camera: &dyn Controls, part: CameraPart, adjust: Adjust) -> Result<CameraLevel, String> {
    let range = range_of(camera, part).ok_or_else(|| missing(part))?;
    let value = range.adjusted(camera.value(part).map_or(range.usual, |(value, _)| value), adjust);
    camera.set(part, value, false)?;
    Ok(CameraLevel { part, value, lowest: range.lowest, percent: range.percent(value) })
}

/// Another camera may lack some of the controls, and the rest is still worth setting.
fn set_all(camera: &dyn Controls, values: &[(CameraPart, Option<i32>)]) -> Result<(), String> {
    let mut problem = None;
    let mut done = 0;
    for (part, value) in values {
        let result = range_of(camera, *part).ok_or_else(|| missing(*part)).and_then(|range| match value {
            Some(value) => camera.set(*part, range.nearest(f64::from(*value)), false),
            None => camera.set(*part, range.usual, range.automatic),
        });
        match result { Ok(()) => done += 1, Err(message) => { problem.get_or_insert(message); } }
    }
    match problem { Some(message) if done == 0 => Err(message), _ => Ok(()) }
}

fn values_of(camera: &dyn Controls) -> Vec<CameraValue> {
    CameraPart::ALL.into_iter().map(|part| {
        let range = range_of(camera, part);
        let value = range.and_then(|_| camera.value(part)).filter(|(_, automatic)| !automatic).map(|(value, _)| value);
        CameraValue { part, value, has: range.is_some() }
    }).collect()
}

type Done = Box<dyn FnOnce(Result<(), String>) + Send>;
struct Job { task: CameraTask, control: Option<String>, done: Vec<Done> }

/// What the window hears.
pub enum CameraNews { /** With the control that was turned. */ Level(Option<String>, CameraLevel), Picture(Picture), /** The preview is over. */ NoPicture, Problem(String) }

/// Works on its own thread, which opens the camera for a turn and lets go of it soon after. Turns that come meanwhile are joined.
pub struct CameraControl { sender: Sender<Job> }

impl CameraControl {
    pub fn start(news: impl Fn(CameraNews) + Send + Sync + 'static) -> Self {
        let (sender, receiver) = mpsc::channel();
        thread::spawn(move || run(&receiver, &(Arc::new(news) as News)));
        Self { sender }
    }

    pub fn perform(&self, task: CameraTask, control: Option<String>, done: impl FnOnce(Result<(), String>) + Send + 'static) {
        if self.sender.send(Job { task, control, done: vec![Box::new(done)] }).is_err() { eprintln!("[CAMERA-THREAD-GONE]"); }
    }
}

type News = Arc<dyn Fn(CameraNews) + Send + Sync>;

fn run(receiver: &Receiver<Job>, news: &News) {
    crate::init_thread();
    let mut open: Option<(String, Camera)> = None;
    let mut preview: Option<(String, Preview)> = None;
    loop {
        let first = if open.is_some() { receiver.recv_timeout(HELD_FOR) } else { receiver.recv().map_err(|_| RecvTimeoutError::Disconnected) };
        let first = match first {
            Ok(job) => job,
            Err(RecvTimeoutError::Timeout) => { open = None; preview = None; continue; }
            Err(RecvTimeoutError::Disconnected) => return,
        };
        for Job { task, control, done } in joined(std::iter::once(first).chain(receiver.try_iter())) {
            let name = match &task { CameraTask::Turn { camera, .. } | CameraTask::Set { camera, .. } => camera };
            if open.as_ref().is_some_and(|(known, _)| known != name) { open = None; }
            if open.is_none() { match Camera::open(name) { Ok(camera) => open = Some((name.clone(), camera)), Err(message) => { for done in done { done(Err(message.clone())); } continue; } } }
            let Some((_, camera)) = &open else { continue };
            let result = match &task {
                CameraTask::Turn { part, adjust, picture, .. } => turn(camera, *part, *adjust).map(|level| {
                    news(CameraNews::Level(control, level));
                    if !*picture { preview = None; } else if preview.as_ref().is_none_or(|(known, _)| known != name) { preview = Some((name.clone(), Preview::start(name.clone(), news.clone()))); }
                }),
                CameraTask::Set { values, .. } => set_all(camera, values),
            };
            // It may have been unplugged, so the next turn looks for it again.
            if result.is_err() { open = None; }
            for done in done { done(result.clone()); }
        }
    }
}

fn joined(jobs: impl Iterator<Item = Job>) -> Vec<Job> {
    let mut all: Vec<Job> = Vec::new();
    for job in jobs {
        if let (Some(last), CameraTask::Turn { camera, part, adjust, .. }) = (all.last_mut(), &job.task) {
            if let CameraTask::Turn { camera: known, part: same, adjust: before, .. } = &mut last.task {
                let both = match (*before, *adjust) { (Adjust::By(one), Adjust::By(other)) => Some(Adjust::By(one + other)), (_, Adjust::To(level)) => Some(Adjust::To(level)), _ => None };
                if let (true, true, Some(both)) = (*known == *camera, *same == *part, both) { *before = both; last.control = job.control; last.done.extend(job.done); continue; }
            }
        }
        all.push(job);
    }
    all
}

/// Names of the cameras. Reading them opens none.
pub fn cameras() -> Vec<String> { crate::init_thread(); found().unwrap_or_default().iter().filter_map(name_of).collect() }

/// How the camera is set now, for keeping it. Its light stays off.
pub fn camera_values(name: &str) -> Result<Vec<CameraValue>, String> { crate::init_thread(); Camera::open(name).map(|camera| values_of(&camera)) }

fn found() -> windows::core::Result<Vec<IMoniker>> {
    // SAFETY: COM calls whose pointers are local.
    unsafe {
        let devices: ICreateDevEnum = CoCreateInstance(&DEVICES, None, CLSCTX_INPROC_SERVER)?;
        let mut list: Option<IEnumMoniker> = None;
        // Without a camera there is no list and no error.
        devices.CreateClassEnumerator(&CAMERAS, &mut list, 0)?;
        let mut all = Vec::new();
        let Some(list) = list else { return Ok(all) };
        loop {
            let mut one = [None];
            if list.Next(&mut one, None).is_err() { return Ok(all); }
            let [Some(camera)] = one else { return Ok(all) };
            all.push(camera);
        }
    }
}

fn name_of(camera: &IMoniker) -> Option<String> {
    // SAFETY: as above.
    unsafe {
        let bag: IPropertyBag = camera.BindToStorage(None, None).ok()?;
        let mut name = VARIANT::default();
        bag.Read(w!("FriendlyName"), &mut name, None).ok()?;
        Some(BSTR::try_from(&name).ok()?.to_string())
    }
}

struct Camera { lens: Option<IAMCameraControl>, picture: Option<IAMVideoProcAmp> }

impl Camera {
    fn open(wanted: &str) -> Result<Self, String> {
        let all = found().map_err(|error| format!("Nie udało się odczytać kamer: {}", error.message()))?;
        let camera = if wanted.is_empty() { all.first().ok_or(NO_CAMERA)? } else { all.iter().find(|camera| name_of(camera).is_some_and(|name| name == wanted)).ok_or_else(|| format!("Ta kamera nie jest podłączona: {wanted}"))? };
        // SAFETY: as above. The camera is only bound and nothing runs, so it sends no picture.
        let filter: IBaseFilter = unsafe { camera.BindToObject(None, None) }.map_err(|error| format!("Kamera nie odpowiada: {}", error.message()))?;
        Ok(Self { lens: filter.cast().ok(), picture: filter.cast().ok() })
    }
}

impl Controls for Camera {
    fn range(&self, part: CameraPart) -> Option<Range> {
        let (mut lowest, mut highest, mut step, mut usual, mut flags) = (0, 0, 0, 0, 0);
        // SAFETY: five valid pointers.
        unsafe {
            match part {
                CameraPart::Zoom => self.lens.as_ref()?.GetRange(CameraControl_Zoom.0, &mut lowest, &mut highest, &mut step, &mut usual, &mut flags),
                CameraPart::Focus => self.lens.as_ref()?.GetRange(CameraControl_Focus.0, &mut lowest, &mut highest, &mut step, &mut usual, &mut flags),
                CameraPart::Brightness => self.picture.as_ref()?.GetRange(VideoProcAmp_Brightness.0, &mut lowest, &mut highest, &mut step, &mut usual, &mut flags),
                CameraPart::Warmth => self.picture.as_ref()?.GetRange(VideoProcAmp_WhiteBalance.0, &mut lowest, &mut highest, &mut step, &mut usual, &mut flags),
            }
        }.ok()?;
        Some(Range { lowest, highest, step, usual, automatic: flags & CameraControl_Flags_Auto.0 != 0 })
    }

    fn value(&self, part: CameraPart) -> Option<(i32, bool)> {
        let (mut value, mut flags) = (0, 0);
        // SAFETY: two valid pointers.
        unsafe {
            match part {
                CameraPart::Zoom => self.lens.as_ref()?.Get(CameraControl_Zoom.0, &mut value, &mut flags),
                CameraPart::Focus => self.lens.as_ref()?.Get(CameraControl_Focus.0, &mut value, &mut flags),
                CameraPart::Brightness => self.picture.as_ref()?.Get(VideoProcAmp_Brightness.0, &mut value, &mut flags),
                CameraPart::Warmth => self.picture.as_ref()?.Get(VideoProcAmp_WhiteBalance.0, &mut value, &mut flags),
            }
        }.ok()?;
        Some((value, flags & CameraControl_Flags_Auto.0 != 0))
    }

    fn set(&self, part: CameraPart, value: i32, automatic: bool) -> Result<(), String> {
        // Both interfaces have the same flags.
        let flags = if automatic { CameraControl_Flags_Auto.0 } else { CameraControl_Flags_Manual.0 };
        let none = || missing(part);
        // SAFETY: calls of interfaces that are held.
        unsafe {
            match part {
                CameraPart::Zoom => self.lens.as_ref().ok_or_else(none)?.Set(CameraControl_Zoom.0, value, flags),
                CameraPart::Focus => self.lens.as_ref().ok_or_else(none)?.Set(CameraControl_Focus.0, value, flags),
                CameraPart::Brightness => self.picture.as_ref().ok_or_else(none)?.Set(VideoProcAmp_Brightness.0, value, flags),
                CameraPart::Warmth => self.picture.as_ref().ok_or_else(none)?.Set(VideoProcAmp_WhiteBalance.0, value, flags),
            }
        }.map_err(|error| format!("Kamera nie przyjęła ustawienia: {}", error.message()))
    }
}

/// Pictures from the camera until it is dropped.
struct Preview(Arc<AtomicBool>);

impl Preview {
    fn start(name: String, news: News) -> Self {
        let over = Arc::new(AtomicBool::new(false));
        let mine = over.clone();
        thread::spawn(move || {
            crate::init_thread();
            if let Err(error) = film(&name, &mine, &news) {
                news(CameraNews::Problem(if error.code() == E_ACCESSDENIED { "Windows nie pozwala programom na obraz z kamery. Włącz to w Ustawieniach, Prywatność, Kamera.".into() } else { format!("Kamera nie dała podglądu: {}", error.message()) }));
            }
            news(CameraNews::NoPicture);
        });
        Self(over)
    }
}

impl Drop for Preview { fn drop(&mut self) { self.0.store(true, Ordering::Relaxed); } }

fn film(name: &str, over: &AtomicBool, news: &News) -> windows::core::Result<()> {
    let capture = MediaCapture::new()?;
    let settings = MediaCaptureInitializationSettings::new()?;
    if let Some(id) = id_of(name)? { settings.SetVideoDeviceId(&id)?; }
    settings.SetStreamingCaptureMode(StreamingCaptureMode::Video)?;
    // Only looks at what the camera gives, so a call that uses it goes on.
    settings.SetSharingMode(MediaCaptureSharingMode::SharedReadOnly)?;
    settings.SetMemoryPreference(MediaCaptureMemoryPreference::Cpu)?;
    capture.InitializeWithSettingsAsync(&settings)?.join()?;
    let result = look(&capture, over, news);
    let _ = capture.Close();
    result
}

fn look(capture: &MediaCapture, over: &AtomicBool, news: &News) -> windows::core::Result<()> {
    let mut source = None;
    for entry in capture.FrameSources()? {
        let one = entry.Value()?;
        // Some cameras have a second one for signing in to Windows, which sees only infrared.
        if one.Info()?.SourceKind()? == MediaFrameSourceKind::Color { source = Some(one); break; }
    }
    let Some(source) = source else { return Err(windows::core::Error::new(windows::Win32::Foundation::E_FAIL, NO_CAMERA)) };
    let reader = capture.CreateFrameReaderWithSubtypeAsync(&source, h!("ARGB32"))?.join()?;
    reader.SetAcquisitionMode(MediaFrameReaderAcquisitionMode::Realtime)?;
    reader.StartAsync()?.join()?;
    let mut problem = Ok(());
    while !over.load(Ordering::Relaxed) {
        let start = Instant::now();
        match frame(&reader) { Ok(Some(picture)) => news(CameraNews::Picture(picture)), Ok(None) => {} Err(error) => { problem = Err(error); break; } }
        thread::sleep(PICTURE_GAP.saturating_sub(start.elapsed()));
    }
    let _ = reader.StopAsync().and_then(|stopping| stopping.join());
    let _ = reader.Close();
    problem
}

/// Nothing when the camera has no new picture yet.
fn frame(reader: &MediaFrameReader) -> windows::core::Result<Option<Picture>> {
    let Ok(frame) = reader.TryAcquireLatestFrame() else { return Ok(None) };
    let Ok(bitmap) = frame.VideoMediaFrame().and_then(|video| video.SoftwareBitmap()) else { return Ok(None) };
    let bitmap = if bitmap.BitmapPixelFormat()? == BitmapPixelFormat::Bgra8 { bitmap } else { SoftwareBitmap::Convert(&bitmap, BitmapPixelFormat::Bgra8)? };
    let (width, height) = (bitmap.PixelWidth()? as u32, bitmap.PixelHeight()? as u32);
    let buffer = Buffer::Create(width * height * 4)?;
    bitmap.CopyToBuffer(&buffer)?;
    let mut pixels = vec![0; buffer.Length()? as usize];
    DataReader::FromBuffer(&buffer)?.ReadBytes(&mut pixels)?;
    Ok(middle(&pixels, width, height))
}

/// Windows names the same cameras in the same way in both of its lists.
fn id_of(name: &str) -> windows::core::Result<Option<HSTRING>> {
    if name.is_empty() { return Ok(None); }
    for device in DeviceInformation::FindAllAsyncDeviceClass(DeviceClass::VideoCapture)?.join()? { if device.Name()? == name { return Ok(Some(device.Id()?)); } }
    Ok(None)
}

/// The square in the middle, in the size of the dial. Each pixel is the average of those that it covers.
fn middle(pixels: &[u8], width: u32, height: u32) -> Option<Picture> {
    let side = width.min(height);
    if side == 0 || pixels.len() < (width * height * 4) as usize { return None; }
    let (left, top) = ((width - side) / 2, (height - side) / 2);
    let mut small = Vec::with_capacity((SIDE * SIDE * 4) as usize);
    let span = |at: u32| (at * side / SIDE, ((at + 1) * side / SIDE).max(at * side / SIDE + 1).min(side));
    for y in 0..SIDE {
        let (from_y, to_y) = span(y);
        for x in 0..SIDE {
            let (from_x, to_x) = span(x);
            let mut sum = [0u32; 3];
            for row in from_y..to_y { for column in from_x..to_x {
                let at = (((top + row) * width + left + column) * 4) as usize;
                for (sum, value) in sum.iter_mut().zip(&pixels[at..at + 3]) { *sum += u32::from(*value); }
            } }
            let count = (to_y - from_y) * (to_x - from_x);
            small.extend(sum.map(|sum| (sum / count) as u8));
            small.push(255);
        }
    }
    Some(Picture::new(SIDE, SIDE, small))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    /// Has a zoom from 100 to 400 and a warmth, but nothing else.
    struct Made { zoom: Cell<(i32, bool)>, warmth: Cell<(i32, bool)> }
    fn made() -> Made { Made { zoom: Cell::new((100, false)), warmth: Cell::new((4600, true)) } }

    impl Controls for Made {
        fn range(&self, part: CameraPart) -> Option<Range> {
            match part {
                CameraPart::Zoom => Some(Range { lowest: 100, highest: 400, step: 10, usual: 100, automatic: false }),
                CameraPart::Warmth => Some(Range { lowest: 2800, highest: 6500, step: 1, usual: 4600, automatic: true }),
                CameraPart::Focus => Some(Range { lowest: 0, highest: 0, step: 0, usual: 0, automatic: false }),
                CameraPart::Brightness => None,
            }
        }
        fn value(&self, part: CameraPart) -> Option<(i32, bool)> { Some(if part == CameraPart::Zoom { self.zoom.get() } else { self.warmth.get() }) }
        fn set(&self, part: CameraPart, value: i32, automatic: bool) -> Result<(), String> { if part == CameraPart::Zoom { &self.zoom } else { &self.warmth }.set((value, automatic)); Ok(()) }
    }

    #[test]
    fn turns_follow_the_steps_of_the_camera() {
        let camera = made();
        let zoom = |adjust| turn(&camera, CameraPart::Zoom, adjust).map(|level| (level.value, level.percent));
        assert_eq!(zoom(Adjust::By(40)), Ok((220, 40)));
        assert_eq!(zoom(Adjust::By(1)), Ok((230, 43)));
        assert_eq!(zoom(Adjust::By(-900)), Ok((100, 0)));
        assert_eq!(zoom(Adjust::To(100)), Ok((400, 100)));
        // Turning takes the control from the camera.
        assert_eq!(turn(&camera, CameraPart::Warmth, Adjust::To(0)).map(|level| level.value), Ok(2800));
        assert_eq!(camera.warmth.get(), (2800, false));
        for part in [CameraPart::Focus, CameraPart::Brightness] { assert_eq!(turn(&camera, part, Adjust::By(5)), Err(missing(part))); }
    }

    #[test]
    fn kept_settings_come_back() {
        let camera = made();
        camera.zoom.set((250, false));
        let kept = values_of(&camera);
        assert_eq!(kept.iter().map(|value| (value.value, value.has)).collect::<Vec<_>>(), [(Some(250), true), (None, false), (None, false), (None, true)]);
        camera.zoom.set((100, false));
        camera.warmth.set((3000, false));
        // What this camera does not have does not stop the rest.
        assert_eq!(set_all(&camera, &[(CameraPart::Brightness, Some(3)), (CameraPart::Zoom, Some(253)), (CameraPart::Warmth, None)]), Ok(()));
        assert_eq!((camera.zoom.get(), camera.warmth.get()), ((250, false), (4600, true)));
        assert_eq!(set_all(&camera, &[(CameraPart::Focus, None)]), Err(missing(CameraPart::Focus)));
    }

    #[test]
    fn turns_that_wait_become_one() {
        let job = |part, adjust| Job { task: CameraTask::Turn { camera: String::new(), part, adjust, picture: false }, control: None, done: vec![Box::new(|_| {})] };
        let all = joined([job(CameraPart::Zoom, Adjust::By(5)), job(CameraPart::Zoom, Adjust::By(5)), job(CameraPart::Focus, Adjust::By(1)), job(CameraPart::Focus, Adjust::To(9)), job(CameraPart::Focus, Adjust::By(2))].into_iter());
        let seen: Vec<_> = all.iter().map(|job| match &job.task { CameraTask::Turn { part, adjust, .. } => (*part, *adjust, job.done.len()), CameraTask::Set { .. } => panic!() }).collect();
        assert_eq!(seen, [(CameraPart::Zoom, Adjust::By(10), 2), (CameraPart::Focus, Adjust::To(9), 2), (CameraPart::Focus, Adjust::By(2), 1)]);
    }

    #[test]
    fn the_preview_is_the_middle_of_the_picture() {
        // Green at the sides, red in the middle.
        let (width, height) = (640, 480);
        let pixels: Vec<u8> = (0..width * height).flat_map(|at| if (80..560).contains(&(at % width)) { [0, 0, 200, 255] } else { [0, 200, 0, 255] }).collect();
        let picture = middle(&pixels, width, height).unwrap();
        assert_eq!((picture.width, picture.height), (SIDE, SIDE));
        assert!(picture.pixels().chunks_exact(4).all(|pixel| pixel == [0, 0, 200, 255]));
        // A smaller picture is made larger.
        assert!(middle(&pixels, 100, 90).is_some());
        assert!(middle(&pixels[..8], width, height).is_none());
    }
}
