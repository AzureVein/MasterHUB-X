//! The fire is a small simulation of burning gas, so it curls and breaks off as a real one does.

use crate::gl::{Gl, Program, Target, Value};
use crate::life::Touch;

const SLOW: (i32, i32) = (160, 118);
const FINE: (i32, i32) = (640, 474);
/// One step of the simulation in seconds.
const STEP: f32 = 1.0 / 60.0;

pub struct Fire { gas: Program, flow: [Target; 2], heat: [Target; 2], press: [Target; 2], squeeze: Target, clock: f32, last: Option<f32> }

/// Where in the fire a press points, in the measure of the gas. The camera is the one of `hearth_show.glsl`.
fn in_fire(x: f32, y: f32) -> [f32; 2] {
    let unit = |v: [f32; 3]| { let length = v.iter().map(|part| part * part).sum::<f32>().sqrt(); v.map(|part| part / length) };
    let cross = |a: [f32; 3], b: [f32; 3]| [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let eye = [-1.30, 1.27, -4.55];
    let front = unit([0.390, -0.062, 0.915]);
    let right = unit(cross([0.0, 1.0, 0.0], front));
    let up = cross(front, right);
    let ray: [f32; 3] = std::array::from_fn(|i| front[i] * 1.47 + right[i] * x + up[i] * y);
    let far = (-0.054 - eye[2]) / ray[2];
    [((eye[0] + ray[0] * far) / 0.62).clamp(-0.7, 0.7), ((eye[1] + ray[1] * far - 0.2) / 0.62).clamp(0.35, 1.0)]
}

impl Fire {
    pub fn new(gl: &Gl, code: &str) -> Result<Self, String> {
        let gas = gl.program(code)?;
        let target = |size: (i32, i32), small| gl.target(size.0, size.1, true, small).ok_or("no floating point targets");
        Ok(Self { gas, flow: [target(SLOW, false)?, target(SLOW, false)?], heat: [target(FINE, true)?, target(FINE, true)?], press: [target(SLOW, false)?, target(SLOW, false)?], squeeze: target(SLOW, false)?, clock: 20.0, last: None })
    }

    /// Burns until the given second. `strength` is 1 for a usual fire.
    pub fn burn(&mut self, gl: &Gl, now: f32, strength: f32, touches: &[Touch]) {
        // At first the fire has to spread.
        let steps = self.last.map_or(260, |last| ((now - last) / STEP).round().clamp(0.0, 8.0) as usize);
        if steps == 0 { return; }
        self.last = Some(now);
        let mut presses = [[0.0; 4]; 4];
        for (place, touch) in presses.iter_mut().zip(touches) { let [x, y] = in_fire(touch.x, touch.y); *place = [x, y, touch.part, 1.0]; }
        for _ in 0..steps {
            self.clock += STEP;
            let pass = |number: i32, to: &Target, inputs: &[(&'static str, &Target)]| {
                let mut values = vec![("P", Value::Whole(number)), ("T", Value::One(self.clock)), ("DT", Value::One(STEP)), ("S", Value::Two([to.width as f32, to.height as f32])), ("H", Value::One(strength)), ("K[0]", Value::Fours(&presses))];
                values.extend(inputs.iter().map(|(name, target)| (*name, Value::Picture(target.texture))));
                gl.draw(&self.gas, to, &values);
            };
            pass(0, &self.flow[1], &[("V", &self.flow[0]), ("D", &self.heat[0])]);
            pass(1, &self.squeeze, &[("V", &self.flow[1])]);
            for turn in 0..18 { pass(2, &self.press[(turn + 1) % 2], &[("Q", &self.press[turn % 2]), ("D", &self.squeeze)]); }
            pass(3, &self.flow[0], &[("V", &self.flow[1]), ("Q", &self.press[0])]);
            pass(4, &self.heat[1], &[("V", &self.flow[0]), ("D", &self.heat[0])]);
            self.heat.swap(0, 1);
        }
        gl.shrink(&self.heat[0]);
    }

    pub fn heat(&self) -> u32 { self.heat[0].texture }

    pub fn forget(self, gl: &Gl) {
        gl.forget_program(self.gas);
        for target in self.flow.into_iter().chain(self.heat).chain(self.press).chain([self.squeeze]) { gl.forget_target(target); }
    }
}
