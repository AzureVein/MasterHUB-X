//! Live pictures of windows and of parts of the screens. Only what is asked for is read, and the pictures stay in memory.
//!
//! Windows lays its own small pictures of windows on one window of ours, far outside the screens, and only that one is read back. No other program
//! is asked for anything, so one that hangs changes nothing. Parts of a screen are copied straight from it.
//!
//! Based on `wins.rs` of HubDeck (<https://github.com/Przemotar/hubdeck>, MIT license, see THIRD_PARTY_NOTICES.md).

use crate::arrange::{screens, window_for, Rect};
use action_engine::{Area, Shape, WindowRef, WHOLE};
use std::collections::HashMap;
use std::sync::{Arc, Condvar, Mutex, Once};
use std::thread;
use std::time::{Duration, Instant};
use windows::core::{factory, w, Interface};
use windows::Foundation::TimeSpan;
use windows::Graphics::Capture::{Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Win32::Foundation::{HMODULE, HWND, LPARAM, LRESULT, RECT, SIZE, WPARAM};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D, D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAPPED_SUBRESOURCE, D3D11_MAP_READ, D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
};
use windows::Win32::Graphics::Dwm::{
    DwmQueryThumbnailSourceSize, DwmRegisterThumbnail, DwmUnregisterThumbnail, DwmUpdateThumbnailProperties, DWM_THUMBNAIL_PROPERTIES, DWM_TNP_OPACITY, DWM_TNP_RECTDESTINATION, DWM_TNP_RECTSOURCE, DWM_TNP_SOURCECLIENTAREAONLY, DWM_TNP_VISIBLE,
};
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::Graphics::Gdi::{
    CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, GetStockObject, ReleaseDC, SelectObject, SetBrushOrgEx, SetStretchBltMode, StretchBlt, BITMAPINFO, BITMAPINFOHEADER, BLACK_BRUSH, DIB_RGB_COLORS, HALFTONE, HBRUSH, SRCCOPY,
};
use windows::Win32::System::Com::CoIncrementMTAUsage;
use windows::Win32::System::WinRT::Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;
use windows::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, PeekMessageW, RegisterClassW, ShowWindow, MSG, PM_REMOVE, SW_SHOWNOACTIVATE, WNDCLASSW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
};

/// Larger than a key, so that the preview in the window is sharp.
const CELL: i32 = 96;
const ACROSS: i32 = 5;
const LIMIT: usize = 15;
/// The screens of the keys share one slow cable, so many pictures change less often.
const PAUSE: Duration = Duration::from_millis(200);
const PAUSE_FOR_MANY: Duration = Duration::from_millis(500);
const MANY: usize = 4;
/// A program may close its window and open another one.
const SEARCH: Duration = Duration::from_secs(1);
/// Outside of every screen.
const FAR: i32 = -30_000;
/// Windows needs a moment to draw what has just been laid out.
const SETTLE: Duration = Duration::from_millis(80);

/// A wanted picture: a window filling the picture, or a part that is seen whole.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct View { pub shape: Shape, pub part: Option<Area> }

/// Rows from the top, four bytes for a pixel: blue, green, red and nothing.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Picture { pub width: u32, pub height: u32, pixels: Vec<u8> }

impl Picture {
    pub(crate) fn new(width: u32, height: u32, pixels: Vec<u8>) -> Self { Self { width, height, pixels } }

    pub fn pixels(&self) -> &[u8] { &self.pixels }

    /// Whether nobody would see a difference.
    pub(crate) fn looks_like(&self, other: &Self) -> bool { self.pixels.len() == other.pixels.len() && self.pixels.iter().zip(&other.pixels).all(|(one, other)| one.abs_diff(*other) <= 3) }

    /// The whole BMP file. The window reads such files.
    pub fn file(&self) -> Vec<u8> {
        const HEADERS: u32 = 54;
        let size = self.pixels.len() as u32;
        let mut file = Vec::with_capacity(self.pixels.len() + HEADERS as usize);
        file.extend(b"BM");
        for number in [HEADERS + size, 0, HEADERS, 40, self.width, self.height.wrapping_neg(), 1 | 32 << 16, 0, size, 0, 0, 0, 0] { file.extend(number.to_le_bytes()); }
        file.extend(&self.pixels);
        file
    }

    /// Windows has nothing to give for a protected or a hidden window.
    fn is_empty(&self) -> bool { self.pixels.chunks_exact(4).all(|pixel| pixel[..3] == self.pixels[..3]) }
}

struct Shared { wanted: Mutex<Option<Vec<View>>>, changed: Condvar }

/// Ends when it is dropped.
pub struct LivePictures(Arc<Shared>);

impl LivePictures {
    /// `on_pictures` gets only those that have changed, and nothing for a window that is gone.
    pub fn start(on_pictures: impl Fn(Vec<(View, Option<Picture>)>) + Send + 'static) -> Self {
        let shared = Arc::new(Shared { wanted: Mutex::new(Some(Vec::new())), changed: Condvar::new() });
        let mine = shared.clone();
        thread::spawn(move || {
            prepare_thread();
            while let Some(views) = wait_for_work(&mine) {
                if let Err(error) = read(&mine, views, &on_pictures) {
                    eprintln!("[PICTURES] {}", error.message());
                    thread::sleep(Duration::from_secs(5));
                }
            }
        });
        Self(shared)
    }

    /// These from now on, and all of them anew.
    pub fn show(&self, mut views: Vec<View>) {
        views.truncate(LIMIT);
        *self.0.wanted.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(views);
        self.0.changed.notify_all();
    }
}

impl Drop for LivePictures {
    fn drop(&mut self) {
        *self.0.wanted.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = None;
        self.0.changed.notify_all();
    }
}

fn wait_for_work(shared: &Shared) -> Option<Vec<View>> {
    let wanted = shared.wanted.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    shared.changed.wait_while(wanted, |wanted| wanted.as_ref().is_some_and(Vec::is_empty)).unwrap_or_else(|poisoned| poisoned.into_inner()).clone()
}

pub(crate) fn prepare_thread() {
    static KEPT: Once = Once::new();
    // SAFETY: plain calls. The objects of Windows stay loaded, because the library keeps their factories between two uses.
    unsafe {
        KEPT.call_once(|| { let _ = CoIncrementMTAUsage(); });
        SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    }
}

/// Reads until there is nothing to show.
fn read(shared: &Shared, mut views: Vec<View>, on_pictures: &dyn Fn(Vec<(View, Option<Picture>)>)) -> windows::core::Result<()> {
    let mut desk: Option<Desk> = None;
    let mut shown: HashMap<View, Picture> = HashMap::new();
    let mut thumbs: Vec<(View, Thumb)> = Vec::new();
    let (mut laid, mut searched) = (None, Instant::now());
    let mut odd = false;
    loop {
        let start = Instant::now();
        let wanted = shared.wanted.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone();
        let Some(wanted) = wanted.filter(|views| !views.is_empty()) else { return Ok(()) };
        if wanted != views { views = wanted; laid = None; shown.clear(); }
        let mut new = Vec::new();
        for view in &views { if let Shape::Screen(screen) = view.shape { if let Some(picture) = screen_part(screen, view.part.unwrap_or([0, 0, WHOLE, WHOLE]), false, CELL, CELL) { new.push((view.clone(), picture)); } } }
        if laid.is_none() || searched.elapsed() >= SEARCH {
            searched = Instant::now();
            let windows: Vec<(View, isize)> = views.iter().filter_map(|view| { let Shape::Window(window) = &view.shape else { return None }; Some((view.clone(), window_for(window)?.0 as isize)) }).collect();
            if !windows.iter().map(|(view, id)| (view, *id)).eq(thumbs.iter().map(|(view, thumb)| (view, thumb.window))) || laid.is_none() {
                thumbs.clear();
                if windows.is_empty() { desk = None; }
                else {
                    if desk.is_none() { desk = Some(Desk::new(CELL * ACROSS, CELL * (LIMIT as i32).div_euclid(ACROSS))?); }
                    let stage = desk.as_ref().expect("made above").stage.0;
                    for (view, id) in windows { if let Some(thumb) = Thumb::new(stage, id, view.part) { thumbs.push((view, thumb)); } }
                }
                laid = Some(Instant::now());
                let gone: Vec<View> = shown.keys().filter(|view| matches!(view.shape, Shape::Window(_)) && !thumbs.iter().any(|(other, _)| other == *view)).cloned().collect();
                for view in &gone { shown.remove(view); }
                if !gone.is_empty() { on_pictures(gone.into_iter().map(|view| (view, None)).collect()); }
            }
        }
        if let Some(desk) = &mut desk {
            for (index, (_, thumb)) in thumbs.iter_mut().enumerate() { thumb.fit([index as i32 % ACROSS * CELL, index as i32 / ACROSS * CELL, CELL, CELL]); }
            odd = !odd;
            if let Some((_, first)) = thumbs.first() { first.stir(odd); }
            desk.stage.pump();
            if desk.camera.take() && laid.is_some_and(|at| at.elapsed() >= SETTLE) {
                for (index, (view, _)) in thumbs.iter().enumerate() {
                    let picture = desk.camera.part([index as i32 % ACROSS * CELL, index as i32 / ACROSS * CELL, CELL, CELL]);
                    if !picture.is_empty() { new.push((view.clone(), picture)); }
                }
            }
        }
        new.retain(|(view, picture)| shown.get(view) != Some(picture));
        if !new.is_empty() {
            shown.extend(new.iter().cloned());
            on_pictures(new.into_iter().map(|(view, picture)| (view, Some(picture))).collect());
        }
        let pause = if laid.is_some_and(|at| at.elapsed() < SETTLE * 2) { SETTLE / 2 } else { (if views.len() > MANY { PAUSE_FOR_MANY } else { PAUSE }).saturating_sub(start.elapsed()).max(PAUSE / 4) };
        let wanted = shared.wanted.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        // A new wish does not wait.
        if wanted.as_ref() == Some(&views) { let _ = shared.changed.wait_timeout(wanted, pause); }
    }
}

/// One picture of a whole window or a screen, as large as fits, for choosing a part of it.
pub fn still(shape: Shape, width: i32, height: i32) -> Result<Picture, String> {
    const NONE: &str = "Windows nie dał obrazu tego okna. Pokaż je na ekranie i spróbuj jeszcze raz.";
    thread::spawn(move || {
        prepare_thread();
        match shape {
            Shape::Screen(screen) => screen_part(screen, [0, 0, WHOLE, WHOLE], true, width, height).ok_or_else(|| "Nie ma teraz takiego ekranu.".to_string()),
            Shape::Window(window) => window_still(&window, width, height).map_err(|error| { eprintln!("[PICTURES] {}", error.message()); NONE.to_string() })?.ok_or_else(|| NONE.to_string()),
        }
    }).join().map_err(|_| NONE.to_string())?
}

fn window_still(window: &WindowRef, width: i32, height: i32) -> windows::core::Result<Option<Picture>> {
    let Some(id) = window_for(window) else { return Ok(None) };
    let mut desk = Desk::new(width, height)?;
    let Some(mut thumb) = Thumb::new(desk.stage.0, id.0 as isize, Some([0, 0, WHOLE, WHOLE])) else { return Ok(None) };
    let start = Instant::now();
    let mut odd = false;
    while start.elapsed() < Duration::from_millis(1500) {
        thumb.fit([0, 0, width, height]);
        odd = !odd;
        thumb.stir(odd);
        desk.stage.pump();
        if desk.camera.take() && start.elapsed() > SETTLE * 2 {
            let picture = desk.camera.part(thumb.lies);
            if !picture.is_empty() { return Ok(Some(picture)); }
        }
        thread::sleep(SETTLE / 2);
    }
    Ok(None)
}

/// A place of a window again and again, as a square with sides of `size`. It is laid out in points of the window, also while other windows cover it.
pub(crate) fn film(window: HWND, [left, top, width, height]: Rect, size: i32, length: Duration, gap: Duration) -> windows::core::Result<Vec<Picture>> {
    let mut desk = Desk::new(size, size)?;
    let Some(mut thumb) = Thumb::new(desk.stage.0, window.0 as isize, None) else { return Ok(Vec::new()) };
    thumb.place([left, top, width, height], [0, 0, size, size]);
    let start = Instant::now();
    let mut pictures: Vec<Picture> = Vec::new();
    let mut odd = false;
    while start.elapsed() < length + SETTLE * 2 {
        let from = Instant::now();
        odd = !odd;
        thumb.stir(odd);
        desk.stage.pump();
        if start.elapsed() > SETTLE * 2 {
            // A picture that has not come yet looks like the one before.
            let new = desk.camera.take().then(|| desk.camera.part([0, 0, size, size])).filter(|picture| !picture.is_empty());
            if let Some(picture) = new.or_else(|| pictures.last().cloned()) { pictures.push(picture); }
        }
        thread::sleep(gap.saturating_sub(from.elapsed()));
    }
    Ok(pictures)
}

/// The largest size with the same shape.
fn fitted((width, height): (i32, i32), (most_width, most_height): (i32, i32)) -> (i32, i32) {
    let scale = (f64::from(most_width) / f64::from(width)).min(f64::from(most_height) / f64::from(height));
    (((f64::from(width) * scale).round() as i32).clamp(1, most_width), ((f64::from(height) * scale).round() as i32).clamp(1, most_height))
}

fn part_of((width, height): (i32, i32), area: Area) -> Rect {
    let at = |part: u16, size: i32| (f64::from(part) / f64::from(WHOLE) * f64::from(size)).round() as i32;
    let (left, top) = (at(area[0], width).clamp(0, width - 1), at(area[1], height).clamp(0, height - 1));
    [left, top, at(area[2], width).clamp(1, width - left), at(area[3], height).clamp(1, height - top)]
}

/// What a view takes from a window, and where it lies in its cell. A whole window fills the cell without bending, with its top and rather its left side, where texts begin.
fn layout((width, height): (i32, i32), part: Option<Area>, [x, y, w, h]: Rect) -> (Rect, Rect) {
    let Some(part) = part else {
        let (pw, ph) = if i64::from(width) * i64::from(h) > i64::from(height) * i64::from(w) { ((height * w / h).max(1), height) } else { (width, (width * h / w).max(1)) };
        return ([(width - pw) * 3 / 10, 0, pw, ph], [x, y, w, h]);
    };
    let from = part_of((width, height), part);
    let (fw, fh) = fitted((from[2], from[3]), (w, h));
    (from, [x + (w - fw) / 2, y + (h - fh) / 2, fw, fh])
}

/// Copies a part of a screen, with black around it when it has another shape. For choosing a part it comes in its own shape.
fn screen_part(screen: u8, part: Area, own_shape: bool, width: i32, height: i32) -> Option<Picture> {
    let [left, top, w, h] = screens().get(usize::from(screen.checked_sub(1)?))?.whole;
    let (width, height) = if own_shape { fitted((w, h), (width, height)) } else { (width, height) };
    let from = part_of((w, h), part);
    let (fw, fh) = fitted((from[2], from[3]), (width, height));
    let info = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: width, biHeight: -height, biPlanes: 1, biBitCount: 32, ..Default::default() }, ..Default::default() };
    // SAFETY: the pixels live as long as the bitmap and are read before it goes away. Everything made here is released once.
    unsafe {
        let source = GetDC(None);
        if source.is_invalid() { return None; }
        let target = CreateCompatibleDC(Some(source));
        let mut bits = std::ptr::null_mut();
        let picture = CreateDIBSection(Some(target), &info, DIB_RGB_COLORS, &mut bits, None, 0).ok().and_then(|bitmap| {
            let before = SelectObject(target, bitmap.into());
            SetStretchBltMode(target, HALFTONE);
            let _ = SetBrushOrgEx(target, 0, 0, None);
            let copied = StretchBlt(target, (width - fw) / 2, (height - fh) / 2, fw, fh, Some(source), left + from[0], top + from[1], from[2], from[3], SRCCOPY).as_bool();
            let pixels = copied.then(|| std::slice::from_raw_parts(bits.cast::<u8>(), (width * height * 4) as usize).to_vec());
            SelectObject(target, before);
            let _ = DeleteObject(bitmap.into());
            pixels
        });
        let _ = DeleteDC(target);
        ReleaseDC(None, source);
        picture.map(|pixels| Picture { width: width as u32, height: height as u32, pixels })
    }
}

unsafe extern "system" fn on_message(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    // SAFETY: passes on exactly what came.
    unsafe { DefWindowProcW(window, message, wparam, lparam) }
}

/// Our window outside of the screens, where Windows lays its pictures.
struct Stage(HWND);

impl Stage {
    fn new(width: i32, height: i32) -> windows::core::Result<Self> {
        // SAFETY: a second registration of the class only fails, the names are static, and the window goes away on this thread.
        unsafe {
            let class = WNDCLASSW { lpfnWndProc: Some(on_message), lpszClassName: w!("MasterHubXPictures"), hbrBackground: HBRUSH(GetStockObject(BLACK_BRUSH).0), ..Default::default() };
            RegisterClassW(&class);
            let window = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, class.lpszClassName, w!("MasterHUB X pictures"), WS_POPUP, FAR, FAR, width, height, None, None, None, None)?;
            let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
            Ok(Self(window))
        }
    }

    fn pump(&self) {
        let mut message = MSG::default();
        // SAFETY: only messages of this thread.
        unsafe { while PeekMessageW(&mut message, None, 0, 0, PM_REMOVE).as_bool() { DispatchMessageW(&message); } }
    }
}

impl Drop for Stage {
    // SAFETY: made by this thread and destroyed once.
    fn drop(&mut self) { let _ = unsafe { DestroyWindow(self.0) }; }
}

/// The picture of one window on the stage.
struct Thumb { window: isize, handle: isize, part: Option<Area>, size: SIZE, lies: Rect }

impl Thumb {
    fn new(stage: HWND, window: isize, part: Option<Area>) -> Option<Self> {
        // SAFETY: a window that is gone only fails.
        let handle = unsafe { DwmRegisterThumbnail(stage, HWND(window as *mut _)) }.ok()?;
        Some(Self { window, handle, part, size: SIZE::default(), lies: [0; 4] })
    }

    /// Again only when the size of the window has changed.
    fn fit(&mut self, cell: Rect) {
        // SAFETY: a handle of our own.
        let Ok(size) = (unsafe { DwmQueryThumbnailSourceSize(self.handle) }) else { return };
        if size == self.size || size.cx < 1 || size.cy < 1 { return; }
        self.size = size;
        let (from, to) = layout((size.cx, size.cy), self.part, cell);
        self.place(from, to);
    }

    fn place(&mut self, from: Rect, to: Rect) {
        self.lies = to;
        let area = |[left, top, width, height]: Rect| RECT { left, top, right: left + width, bottom: top + height };
        let settings = DWM_THUMBNAIL_PROPERTIES {
            dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_RECTSOURCE | DWM_TNP_VISIBLE | DWM_TNP_SOURCECLIENTAREAONLY,
            rcDestination: area(to), rcSource: area(from), fVisible: true.into(), fSourceClientAreaOnly: false.into(), ..Default::default()
        };
        // SAFETY: the structure outlives the call.
        let _ = unsafe { DwmUpdateThumbnailProperties(self.handle, &settings) };
    }

    /// Windows draws our window again only when something of its own has changed, so one picture gets a difference that nobody can see.
    fn stir(&self, odd: bool) {
        let settings = DWM_THUMBNAIL_PROPERTIES { dwFlags: DWM_TNP_OPACITY, opacity: 254 + u8::from(odd), ..Default::default() };
        // SAFETY: the structure outlives the call.
        let _ = unsafe { DwmUpdateThumbnailProperties(self.handle, &settings) };
    }
}

impl Drop for Thumb {
    // SAFETY: a handle of our own, given back once.
    fn drop(&mut self) { let _ = unsafe { DwmUnregisterThumbnail(self.handle) }; }
}

/// The camera goes away before the stage that it looks at.
struct Desk { camera: Camera, stage: Stage }

impl Desk {
    fn new(width: i32, height: i32) -> windows::core::Result<Self> {
        let stage = Stage::new(width, height)?;
        Ok(Self { camera: Camera::new(&stage)?, stage })
    }
}

/// Reads our window back from the graphics card.
struct Camera { context: ID3D11DeviceContext, copy: ID3D11Texture2D, pool: Direct3D11CaptureFramePool, session: GraphicsCaptureSession, width: i32, height: i32, last: Vec<u8> }

impl Camera {
    fn new(stage: &Stage) -> windows::core::Result<Self> {
        let (mut device, mut context): (Option<ID3D11Device>, Option<ID3D11DeviceContext>) = (None, None);
        // SAFETY: all places outlive the calls, and the objects count their own references.
        unsafe {
            D3D11CreateDevice(None, D3D_DRIVER_TYPE_HARDWARE, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut device), None, Some(&mut context))?;
            let (Some(device), Some(context)) = (device, context) else { return Err(windows::core::Error::empty()) };
            let shared: IDirect3DDevice = CreateDirect3D11DeviceFromDXGIDevice(&device.cast::<IDXGIDevice>()?)?.cast()?;
            let item: GraphicsCaptureItem = factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?.CreateForWindow(stage.0)?;
            let size = item.Size()?;
            let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(&shared, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, size)?;
            let session = pool.CreateCaptureSession(&item)?;
            let _ = session.SetIsCursorCaptureEnabled(false);
            let _ = session.SetIsBorderRequired(false);
            let _ = session.SetMinUpdateInterval(TimeSpan { Duration: SETTLE.as_nanos() as i64 / 200 });
            let form = D3D11_TEXTURE2D_DESC {
                Width: size.Width as u32, Height: size.Height as u32, MipLevels: 1, ArraySize: 1, Format: DXGI_FORMAT_B8G8R8A8_UNORM, SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                Usage: D3D11_USAGE_STAGING, CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32, ..Default::default()
            };
            let mut copy = None;
            device.CreateTexture2D(&form, None, Some(&mut copy))?;
            let copy = copy.ok_or_else(windows::core::Error::empty)?;
            session.StartCapture()?;
            Ok(Self { context, copy, pool, session, width: size.Width, height: size.Height, last: Vec::new() })
        }
    }

    /// Whether there is a picture newer than the last one.
    fn take(&mut self) -> bool {
        let mut newest = None;
        while let Ok(frame) = self.pool.TryGetNextFrame() { newest = Some(frame); }
        let Some(frame) = newest else { return false };
        let row = self.width as usize * 4;
        // SAFETY: the memory is read only while it is mapped, within its rows.
        let read = || unsafe {
            let texture: ID3D11Texture2D = frame.Surface()?.cast::<IDirect3DDxgiInterfaceAccess>()?.GetInterface()?;
            self.context.CopyResource(&self.copy, &texture);
            let mut map = D3D11_MAPPED_SUBRESOURCE::default();
            self.context.Map(&self.copy, 0, D3D11_MAP_READ, 0, Some(&mut map))?;
            let mut pixels = Vec::with_capacity(row * self.height as usize);
            for y in 0..self.height as usize { pixels.extend_from_slice(std::slice::from_raw_parts(map.pData.cast::<u8>().add(y * map.RowPitch as usize), row)); }
            self.context.Unmap(&self.copy, 0);
            windows::core::Result::Ok(pixels)
        };
        let result = read();
        let _ = frame.Close();
        let Ok(pixels) = result else { return false };
        self.last = pixels;
        true
    }

    fn part(&self, [left, top, width, height]: Rect) -> Picture {
        let (width, height) = (width.min(self.width - left).max(0), height.min(self.height - top).max(0));
        let mut pixels = Vec::with_capacity((width * height * 4) as usize);
        for y in top..top + height { let start = ((y * self.width + left) * 4) as usize; pixels.extend_from_slice(&self.last[start..start + width as usize * 4]); }
        Picture { width: width as u32, height: height as u32, pixels }
    }
}

impl Drop for Camera {
    fn drop(&mut self) {
        let _ = self.session.Close();
        let _ = self.pool.Close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    #[test]
    fn a_window_fills_its_cell_and_a_part_is_whole() {
        let cell = [96, 0, 96, 96];
        assert_eq!(layout((1920, 1080), None, cell), ([252, 0, 1080, 1080], cell));
        assert_eq!(layout((500, 1000), None, cell), ([0, 0, 500, 500], cell));
        assert_eq!(layout((1000, 1000), Some([5000, 0, 5000, 2500]), cell), ([500, 0, 500, 250], [96, 24, 96, 48]));
        assert_eq!(fitted((2560, 1440), (960, 600)), (960, 540));
    }

    #[test]
    fn a_picture_becomes_a_file() {
        let picture = Picture { width: 2, height: 1, pixels: vec![1, 2, 3, 0, 4, 5, 6, 0] };
        let file = picture.file();
        assert_eq!((&file[..2], file.len(), file[10], &file[22..26]), (&b"BM"[..], 62, 54, &(-1i32).to_le_bytes()[..]));
        assert!(!picture.is_empty() && Picture { pixels: vec![7; 8], ..picture }.is_empty());
    }

    /// Looks at a window of the test itself. The pictures are not kept.
    #[test]
    #[ignore = "needs a desktop"]
    fn a_window_and_a_screen_are_pictured() {
        let (sender, pictures) = mpsc::channel();
        let live = LivePictures::start(move |new| { let _ = sender.send(new); });
        let front = crate::open_windows().into_iter().next().expect("an open window");
        let views = vec![View { shape: Shape::Window(WindowRef::Id(front.id)), part: None }, View { shape: Shape::Screen(1), part: Some([0, 9000, 1000, 1000]) }];
        let start = Instant::now();
        live.show(views.clone());
        let mut seen = std::collections::HashSet::new();
        while seen.len() < 2 { for (view, picture) in pictures.recv_timeout(Duration::from_secs(5)).expect("a picture") { let picture = picture.expect("not gone"); assert_eq!((picture.width, picture.height), (96, 96)); seen.insert(view); } }
        println!("both after {:?}", start.elapsed());
        let whole = still(Shape::Window(WindowRef::Id(front.id)), 960, 600).expect("a still picture");
        println!("still {} x {} after {:?}", whole.width, whole.height, start.elapsed());
        assert!(still(Shape::Screen(1), 960, 600).is_ok() && still(Shape::Screen(9), 960, 600).is_err());
    }
}
