//! The little of OpenGL that the scenes need, through the library that is a part of Windows. The newer functions are
//! asked from the driver. Everything here belongs to the thread that opened it.

use std::ffi::{c_char, c_void, CString};
use windows::core::{s, w};
use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Gdi::{GetDC, ReleaseDC, HDC};
use windows::Win32::Graphics::OpenGL::*;
use windows::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, HWND_MESSAGE, WINDOW_EX_STYLE, WINDOW_STYLE};

const FRAGMENT_SHADER: u32 = 0x8B30;
const VERTEX_SHADER: u32 = 0x8B31;
const COMPILE_STATUS: u32 = 0x8B81;
const LINK_STATUS: u32 = 0x8B82;
const FRAMEBUFFER: u32 = 0x8D40;
const READ_FRAMEBUFFER: u32 = 0x8CA8;
const DRAW_FRAMEBUFFER: u32 = 0x8CA9;
const COLOR_ATTACHMENT0: u32 = 0x8CE0;
const FRAMEBUFFER_COMPLETE: u32 = 0x8CD5;
const TEXTURE0: u32 = 0x84C0;
const CLAMP_TO_EDGE: i32 = 0x812F;
const RGBA8: i32 = 0x8058;
const RGBA16F: i32 = 0x881A;
const VERTEX: &str = "#version 330\nvoid main(){vec2 a=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(a,0,1);}";

macro_rules! driver {
    ($($name:ident: $symbol:literal($($kind:ty),*) $(-> $result:ty)?;)*) => {
        /// Functions newer than the library of Windows.
        struct Driver { $($name: unsafe extern "system" fn($($kind),*) $(-> $result)?,)* }
        impl Driver {
            unsafe fn load() -> Option<Self> {
                // The type of each function is the one in the specification of OpenGL.
                Some(Self { $($name: std::mem::transmute::<unsafe extern "system" fn() -> isize, unsafe extern "system" fn($($kind),*) $(-> $result)?>(wglGetProcAddress(s!($symbol))?),)* })
            }
        }
    };
}
driver! {
    create_shader: "glCreateShader"(u32) -> u32;
    shader_source: "glShaderSource"(u32, i32, *const *const c_char, *const i32);
    compile_shader: "glCompileShader"(u32);
    shader_value: "glGetShaderiv"(u32, u32, *mut i32);
    shader_log: "glGetShaderInfoLog"(u32, i32, *mut i32, *mut u8);
    delete_shader: "glDeleteShader"(u32);
    create_program: "glCreateProgram"() -> u32;
    attach_shader: "glAttachShader"(u32, u32);
    link_program: "glLinkProgram"(u32);
    program_value: "glGetProgramiv"(u32, u32, *mut i32);
    program_log: "glGetProgramInfoLog"(u32, i32, *mut i32, *mut u8);
    delete_program: "glDeleteProgram"(u32);
    use_program: "glUseProgram"(u32);
    place: "glGetUniformLocation"(u32, *const c_char) -> i32;
    whole: "glUniform1i"(i32, i32);
    ones: "glUniform1fv"(i32, i32, *const f32);
    twos: "glUniform2fv"(i32, i32, *const f32);
    threes: "glUniform3fv"(i32, i32, *const f32);
    fours: "glUniform4fv"(i32, i32, *const f32);
    new_frames: "glGenFramebuffers"(i32, *mut u32);
    delete_frames: "glDeleteFramebuffers"(i32, *const u32);
    bind_frame: "glBindFramebuffer"(u32, u32);
    frame_texture: "glFramebufferTexture2D"(u32, u32, u32, u32, i32);
    frame_state: "glCheckFramebufferStatus"(u32) -> u32;
    copy_frame: "glBlitFramebuffer"(i32, i32, i32, i32, i32, i32, i32, i32, u32, u32);
    new_arrays: "glGenVertexArrays"(i32, *mut u32);
    bind_array: "glBindVertexArray"(u32);
    texture_unit: "glActiveTexture"(u32);
    mipmap: "glGenerateMipmap"(u32);
}

/// A value of a shader. Lists are lists of four numbers.
pub enum Value<'a> { Whole(i32), One(f32), Two([f32; 2]), Three([f32; 3]), Four([f32; 4]), Fours(&'a [[f32; 4]]), Picture(u32) }

pub struct Program(u32);
#[derive(Clone, Copy)]
pub struct Target { frame: u32, pub texture: u32, pub width: i32, pub height: i32 }

pub struct Gl { window: HWND, screen: HDC, context: HGLRC, driver: Driver }

impl Gl {
    /// `None` when the computer has no graphics driver that can draw the scenes.
    pub fn open() -> Option<Self> {
        unsafe {
            // Nobody sees this window and it gets no messages. OpenGL only needs its surface.
            let window = CreateWindowExW(WINDOW_EX_STYLE(0), w!("STATIC"), w!(""), WINDOW_STYLE(0), 0, 0, 16, 16, Some(HWND_MESSAGE), None, None, None).ok()?;
            let screen = GetDC(Some(window));
            let format = PIXELFORMATDESCRIPTOR { nSize: size_of::<PIXELFORMATDESCRIPTOR>() as u16, nVersion: 1, dwFlags: PFD_DRAW_TO_WINDOW | PFD_SUPPORT_OPENGL, iPixelType: PFD_TYPE_RGBA, cColorBits: 32, ..Default::default() };
            let close = || { ReleaseDC(Some(window), screen); let _ = DestroyWindow(window); };
            if SetPixelFormat(screen, ChoosePixelFormat(screen, &format), &format).is_err() { close(); return None; }
            let Ok(context) = wglCreateContext(screen) else { close(); return None };
            let driver = wglMakeCurrent(screen, context).ok().and_then(|_| Driver::load());
            let Some(driver) = driver else { let _ = wglMakeCurrent(HDC::default(), HGLRC::default()); let _ = wglDeleteContext(context); close(); return None };
            // Drawing needs one, also without any points.
            let mut array = 0;
            (driver.new_arrays)(1, &mut array);
            (driver.bind_array)(array);
            glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
            glPixelStorei(GL_PACK_ALIGNMENT, 1);
            Some(Self { window, screen, context, driver })
        }
    }

    fn log(read: unsafe extern "system" fn(u32, i32, *mut i32, *mut u8), of: u32) -> String {
        let (mut text, mut length) = (vec![0; 2000], 0);
        unsafe { read(of, text.len() as i32, &mut length, text.as_mut_ptr()); }
        String::from_utf8_lossy(&text[..length.clamp(0, 2000) as usize]).into_owned()
    }

    pub fn program(&self, code: &str) -> Result<Program, String> {
        let gl = &self.driver;
        unsafe {
            let program = Program((gl.create_program)());
            let fail = |text: String| { (gl.delete_program)(program.0); Err(text) };
            for (kind, code) in [(VERTEX_SHADER, VERTEX), (FRAGMENT_SHADER, code)] {
                let shader = (gl.create_shader)(kind);
                (gl.shader_source)(shader, 1, &code.as_ptr().cast(), &(code.len() as i32));
                (gl.compile_shader)(shader);
                let mut good = 0;
                (gl.shader_value)(shader, COMPILE_STATUS, &mut good);
                let text = if good == 0 { Self::log(gl.shader_log, shader) } else { String::new() };
                if good != 0 { (gl.attach_shader)(program.0, shader); }
                (gl.delete_shader)(shader);
                if good == 0 { return fail(text); }
            }
            (gl.link_program)(program.0);
            let mut good = 0;
            (gl.program_value)(program.0, LINK_STATUS, &mut good);
            if good == 0 { return fail(Self::log(gl.program_log, program.0)); }
            Ok(program)
        }
    }

    fn texture(&self, width: i32, height: i32, floats: bool, small: bool, pixels: Option<&[u8]>) -> u32 {
        let mut texture = 0;
        unsafe {
            glGenTextures(1, &mut texture);
            (self.driver.texture_unit)(TEXTURE0);
            glBindTexture(GL_TEXTURE_2D, texture);
            glTexImage2D(GL_TEXTURE_2D, 0, if floats { RGBA16F } else { RGBA8 }, width, height, 0, if pixels.is_some() { GL_RGB } else { GL_RGBA }, GL_UNSIGNED_BYTE, pixels.map_or(std::ptr::null::<c_void>(), |pixels| pixels.as_ptr().cast()));
            if small { (self.driver.mipmap)(GL_TEXTURE_2D); }
            for (name, value) in [(GL_TEXTURE_MIN_FILTER, if small { GL_LINEAR_MIPMAP_LINEAR as i32 } else { GL_LINEAR as i32 }), (GL_TEXTURE_MAG_FILTER, GL_LINEAR as i32), (GL_TEXTURE_WRAP_S, CLAMP_TO_EDGE), (GL_TEXTURE_WRAP_T, CLAMP_TO_EDGE)] { glTexParameteri(GL_TEXTURE_2D, name, value); }
        }
        texture
    }

    /// RGB from the lowest row to the highest.
    pub fn picture(&self, width: i32, height: i32, pixels: &[u8]) -> u32 { self.texture(width, height, false, false, Some(pixels)) }

    /// Something to draw on. `floats` keep more than 255 levels, `small` adds smaller copies for soft light.
    pub fn target(&self, width: i32, height: i32, floats: bool, small: bool) -> Option<Target> {
        let texture = self.texture(width, height, floats, small, None);
        unsafe {
            let mut frame = 0;
            (self.driver.new_frames)(1, &mut frame);
            (self.driver.bind_frame)(FRAMEBUFFER, frame);
            (self.driver.frame_texture)(FRAMEBUFFER, COLOR_ATTACHMENT0, GL_TEXTURE_2D, texture, 0);
            let target = Target { frame, texture, width, height };
            if (self.driver.frame_state)(FRAMEBUFFER) != FRAMEBUFFER_COMPLETE { self.forget_target(target); return None; }
            glClearColor(0.0, 0.0, 0.0, 0.0);
            glClear(GL_COLOR_BUFFER_BIT);
            Some(target)
        }
    }

    pub fn shrink(&self, target: &Target) {
        unsafe { (self.driver.texture_unit)(TEXTURE0); glBindTexture(GL_TEXTURE_2D, target.texture); (self.driver.mipmap)(GL_TEXTURE_2D); }
    }

    pub fn draw(&self, program: &Program, to: &Target, values: &[(&str, Value)]) {
        let gl = &self.driver;
        unsafe {
            (gl.use_program)(program.0);
            (gl.bind_frame)(FRAMEBUFFER, to.frame);
            glViewport(0, 0, to.width, to.height);
            let mut pictures = 0;
            for (name, value) in values {
                let name = CString::new(*name).expect("a name without zeros");
                let at = (gl.place)(program.0, name.as_ptr());
                match value {
                    Value::Whole(value) => (gl.whole)(at, *value),
                    Value::One(value) => (gl.ones)(at, 1, value),
                    Value::Two(value) => (gl.twos)(at, 1, value.as_ptr()),
                    Value::Three(value) => (gl.threes)(at, 1, value.as_ptr()),
                    Value::Four(value) => (gl.fours)(at, 1, value.as_ptr()),
                    Value::Fours(values) => (gl.fours)(at, values.len() as i32, values.as_ptr().cast()),
                    Value::Picture(texture) => { (gl.texture_unit)(TEXTURE0 + pictures); glBindTexture(GL_TEXTURE_2D, *texture); (gl.whole)(at, pictures as i32); pictures += 1; }
                }
            }
            glDrawArrays(GL_TRIANGLES, 0, 3);
        }
    }

    /// The target made smaller, as RGB from the highest row. `None` when the driver has lost its work, for example after an update.
    pub fn read(&self, from: &Target, small: &Target) -> Option<Vec<u8>> {
        let gl = &self.driver;
        let mut pixels = vec![0u8; (small.width * small.height * 3) as usize];
        unsafe {
            (gl.bind_frame)(READ_FRAMEBUFFER, from.frame);
            (gl.bind_frame)(DRAW_FRAMEBUFFER, small.frame);
            (gl.copy_frame)(0, 0, from.width, from.height, 0, small.height, small.width, 0, GL_COLOR_BUFFER_BIT, GL_LINEAR);
            (gl.bind_frame)(FRAMEBUFFER, small.frame);
            glReadPixels(0, 0, small.width, small.height, GL_RGB, GL_UNSIGNED_BYTE, pixels.as_mut_ptr().cast());
            (glGetError() == GL_NO_ERROR).then_some(pixels)
        }
    }

    pub fn forget_program(&self, program: Program) { unsafe { (self.driver.delete_program)(program.0) } }
    pub fn forget_picture(&self, texture: u32) { unsafe { glDeleteTextures(1, &texture) } }
    pub fn forget_target(&self, target: Target) { unsafe { (self.driver.delete_frames)(1, &target.frame); glDeleteTextures(1, &target.texture); } }
}

impl Drop for Gl {
    /// The driver frees everything that was made in the context.
    fn drop(&mut self) {
        unsafe {
            let _ = wglMakeCurrent(HDC::default(), HGLRC::default());
            let _ = wglDeleteContext(self.context);
            ReleaseDC(Some(self.window), self.screen);
            let _ = DestroyWindow(self.window);
        }
    }
}
