//! A picture that shapes are drawn on. Colors are from 0 to 1 and may go over 1 on the way.

pub type Color = [f32; 3];

pub fn mix(from: Color, to: Color, part: f32) -> Color {
    let part = part.clamp(0.0, 1.0);
    std::array::from_fn(|index| from[index] + (to[index] - from[index]) * part)
}

/// The same number for the same seed, from 0 to 1.
pub fn random(seed: i32) -> f32 {
    let mut value = (seed as u32).wrapping_mul(0x9E37_79B9) ^ 0x5bd1_e995;
    value ^= value >> 15;
    value = value.wrapping_mul(0x85EB_CA6B);
    value ^= value >> 13;
    value = value.wrapping_mul(0xC2B2_AE35);
    value ^= value >> 16;
    (value >> 8) as f32 / 16_777_216.0
}

/// Smooth hills and valleys, from 0 to 1.
pub fn noise(x: f32, y: f32) -> f32 {
    let (left, top) = (x.floor(), y.floor());
    let smooth = |part: f32| part * part * (3.0 - 2.0 * part);
    let (across, down) = (smooth(x - left), smooth(y - top));
    let at = |dx: i32, dy: i32| random((left as i32 + dx).wrapping_mul(7919).wrapping_add((top as i32 + dy).wrapping_mul(104_729)));
    let upper = at(0, 0) + (at(1, 0) - at(0, 0)) * across;
    let lower = at(0, 1) + (at(1, 1) - at(0, 1)) * across;
    upper + (lower - upper) * down
}

/// Hills with smaller ones on them.
pub fn hills(x: f32, y: f32) -> f32 { noise(x, y) * 0.6 + noise(x * 2.1 + 17.0, y * 2.1 + 5.0) * 0.28 + noise(x * 4.3 + 3.0, y * 4.3 + 29.0) * 0.12 }

pub struct Canvas { pub width: usize, pub height: usize, pixels: Vec<Color> }

impl Canvas {
    pub fn new(width: usize, height: usize) -> Self { Self { width, height, pixels: vec![[0.0; 3]; width * height] } }

    /// Colors from the top to the bottom. The places go from 0 to 1.
    pub fn fall(&mut self, stops: &[(f32, Color)]) {
        for (row, line) in self.pixels.chunks_exact_mut(self.width).enumerate() {
            let place = row as f32 / self.height as f32;
            let after = stops.iter().position(|(at, _)| *at > place).unwrap_or(stops.len());
            let color = if after == 0 { stops[0].1 } else if after == stops.len() { stops[after - 1].1 } else {
                let ((from, first), (to, second)) = (stops[after - 1], stops[after]);
                mix(first, second, (place - from) / (to - from))
            };
            line.fill(color);
        }
    }

    /// Something soft over the whole picture. It is worked out for some of the pixels and smoothed in between.
    pub fn soft<const STEP: usize>(&mut self, color: impl Fn(f32, f32) -> Color) {
        let columns = self.width / STEP + 2;
        let line = |row: usize| (0..columns).map(|column| color((column * STEP) as f32, (row * STEP) as f32)).collect::<Vec<_>>();
        let mut upper = line(0);
        for (block, lines) in self.pixels.chunks_mut(self.width * STEP).enumerate() {
            let lower = line(block + 1);
            for (row, pixels) in lines.chunks_exact_mut(self.width).enumerate() {
                let down = row as f32 / STEP as f32;
                for (column, pixel) in pixels.iter_mut().enumerate() {
                    let (left, across) = (column / STEP, (column % STEP) as f32 / STEP as f32);
                    for (index, part) in pixel.iter_mut().enumerate() {
                        let top = upper[left][index] + (upper[left + 1][index] - upper[left][index]) * across;
                        let bottom = lower[left][index] + (lower[left + 1][index] - lower[left][index]) * across;
                        *part += top + (bottom - top) * down;
                    }
                }
            }
            upper = lower;
        }
    }

    /// Asks about every pixel near a shape. The answer is how much of it belongs to the shape.
    fn shape(&mut self, (left, top): (f32, f32), (right, bottom): (f32, f32), color: Color, light: bool, part: impl Fn(f32, f32) -> f32) {
        let range = |from: f32, to: f32, end: usize| (from.floor().max(0.0) as usize).min(end)..((to.ceil() + 1.0).max(0.0) as usize).min(end);
        for y in range(top, bottom, self.height) {
            for x in range(left, right, self.width) {
                let part = part(x as f32, y as f32);
                if part <= 0.0 { continue; }
                let pixel = &mut self.pixels[y * self.width + x];
                for (index, value) in pixel.iter_mut().enumerate() { if light { *value += color[index] * part; } else { *value += (color[index] - *value) * part.min(1.0); } }
            }
        }
    }

    /// Light without an edge, added to what is there.
    pub fn glow(&mut self, x: f32, y: f32, radius: f32, color: Color, strength: f32) {
        let square = radius * radius;
        self.shape((x - radius, y - radius), (x + radius, y + radius), color, true, |px, py| {
            let left = 1.0 - ((px - x).powi(2) + (py - y).powi(2)) / square;
            if left > 0.0 { left * left * strength } else { 0.0 }
        });
    }

    /// Light around a line. The brightest place wins, so lines that meet do not leave a spot.
    pub fn beams(&mut self, lines: &[((f32, f32), (f32, f32))], reach: f32, color: Color, strength: f32) {
        let ends = || lines.iter().flat_map(|(from, to)| [*from, *to]);
        let corner = |pick: fn(f32, f32) -> f32, start: f32| ends().fold((start, start), |(x, y), end| (pick(x, end.0), pick(y, end.1)));
        let ((left, top), (right, bottom)) = (corner(f32::min, f32::MAX), corner(f32::max, f32::MIN));
        self.shape((left - reach, top - reach), (right + reach, bottom + reach), color, true, |x, y| {
            let far = lines.iter().map(|(from, to)| {
                let (dx, dy) = (to.0 - from.0, to.1 - from.1);
                let along = (((x - from.0) * dx + (y - from.1) * dy) / (dx * dx + dy * dy).max(0.0001)).clamp(0.0, 1.0);
                (x - from.0 - dx * along).hypot(y - from.1 - dy * along)
            }).fold(f32::MAX, f32::min);
            let left = 1.0 - far / reach;
            if left > 0.0 { left * left * strength } else { 0.0 }
        });
    }

    pub fn disc(&mut self, x: f32, y: f32, radius: f32, color: Color, strength: f32) {
        self.shape((x - radius - 1.0, y - radius - 1.0), (x + radius + 1.0, y + radius + 1.0), color, false, |px, py| (radius + 0.5 - (px - x).hypot(py - y)).clamp(0.0, 1.0) * strength);
    }

    pub fn ring(&mut self, x: f32, y: f32, radius: f32, width: f32, color: Color, strength: f32) {
        let far = radius + width;
        self.shape((x - far, y - far), (x + far, y + far), color, true, |px, py| {
            let left = 1.0 - ((px - x).hypot(py - y) - radius).abs() / width;
            if left > 0.0 { left * left * strength } else { 0.0 }
        });
    }

    /// A box with straight sides.
    pub fn block(&mut self, x: f32, y: f32, width: f32, height: f32, color: Color, strength: f32) {
        let inside = |at: f32, from: f32, length: f32| (at + 1.0 - from).min(from + length - at).clamp(0.0, 1.0);
        self.shape((x, y), (x + width, y + height), color, false, |px, py| inside(px, x, width) * inside(py, y, height) * strength);
    }

    /// A line with round ends. The strength may change from one end to the other. With `light` it is added to what is there.
    pub fn line(&mut self, from: (f32, f32), to: (f32, f32), width: f32, color: Color, strength: (f32, f32), light: bool) {
        let (dx, dy) = (to.0 - from.0, to.1 - from.1);
        let square = (dx * dx + dy * dy).max(0.0001);
        let reach = width / 2.0 + 1.0;
        // In one row only the pixels next to the line are worth asking about.
        let aside = if dy.abs() < 0.01 { f32::MAX } else { reach * square.sqrt() / dy.abs() };
        let (left, right) = (from.0.min(to.0) - reach, from.0.max(to.0) + reach);
        let (top, bottom) = ((from.1.min(to.1) - reach).max(0.0), (from.1.max(to.1) + reach).min(self.height as f32 - 1.0));
        let mut row = top.floor();
        while row <= bottom {
            let middle = if aside == f32::MAX { 0.0 } else { from.0 + (row - from.1) / dy * dx };
            self.shape((left.max(middle - aside), row), (right.min(middle + aside), row - 0.5), color, light, |px, py| {
                let along = (((px - from.0) * dx + (py - from.1) * dy) / square).clamp(0.0, 1.0);
                let far = (px - from.0 - dx * along).hypot(py - from.1 - dy * along);
                (reach - 0.5 - far).clamp(0.0, 1.0) * (strength.0 + (strength.1 - strength.0) * along)
            });
            row += 1.0;
        }
    }

    /// A line across the whole picture at the heights that `at` tells.
    pub fn curve(&mut self, at: impl Fn(f32) -> f32, width: f32, color: Color, strength: f32) {
        let mut middle = at(0.0);
        for column in 0..self.width {
            let next = at(column as f32 + 1.0);
            // A steep line covers more of a column.
            let lean = (1.0 + (next - middle).powi(2)).sqrt();
            let reach = (width / 2.0 + 0.5) * lean;
            self.shape((column as f32, middle - reach), (column as f32 - 0.5, middle + reach), color, false, |_, y| (width / 2.0 + 0.5 - (y - middle).abs() / lean).clamp(0.0, 1.0) * strength);
            middle = next;
        }
    }

    pub fn change(&mut self, change: impl Fn(f32, f32, Color) -> Color) {
        for (index, pixel) in self.pixels.iter_mut().enumerate() { *pixel = change((index % self.width) as f32, (index / self.width) as f32, *pixel); }
    }

    /// RGB, one byte for each part. The light over 1 goes to the other parts, as in a photo.
    pub fn bytes(&self) -> Vec<u8> {
        self.pixels.iter().flat_map(|color| {
            let over = (color[0].max(color[1]).max(color[2]) - 1.0).max(0.0) * 0.45;
            color.map(|part| ((part + over).clamp(0.0, 1.0) * 255.0 + 0.5) as u8)
        }).collect()
    }
}
