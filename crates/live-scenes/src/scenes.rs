use crate::canvas::{hills, mix, noise, random, Canvas, Color};
use crate::facts::{graph, spectrum, time};
use crate::{Look, PRESS_TIME};
use std::f32::consts::{PI, TAU};

pub(crate) type Scene = fn(&mut Canvas, &Look);
/// In the order of `NAMES`.
pub(crate) const SCENES: [Scene; 15] = [drive, warp, plasma, digits, waves, sparks, circuit, deep, aurora, snow, lava, pond, spectrum, time, graph];

const WHITE: Color = [1.0; 3];
const fn hex(color: u32) -> Color { [(color >> 16 & 255) as f32 / 255.0, (color >> 8 & 255) as f32 / 255.0, (color & 255) as f32 / 255.0] }
fn count(few: f32, many: f32, look: &Look) -> i32 { (few + many * look.amount) as i32 }
/// The rest of a number after its whole part.
fn turn(value: f32) -> f32 { value - value.floor() }

/// A road into a sunset.
fn drive(canvas: &mut Canvas, look: &Look) {
    let (width, height) = (canvas.width as f32, canvas.height as f32);
    let (middle, horizon) = (width / 2.0, height * 0.45);
    let dark = hex(0x150a2c);
    canvas.fall(&[(0.0, hex(0x0a0618)), (0.44, mix(dark, look.first, 0.35)), (0.451, hex(0x0a0716)), (1.0, hex(0x120a24))]);
    canvas.glow(middle, horizon, look.unit * 85.0, look.first, 0.3 + 0.35 * look.pulse);
    let sun = look.unit * (27.0 + 3.0 * look.pulse);
    let sky = mix(dark, look.first, 0.3);
    canvas.change(|x, y, color| {
        let far = (x - middle).hypot(y - horizon);
        if y > horizon || far > sun + 0.5 { return color; }
        // Stripes that get wider towards the road.
        let up = (horizon - y) / sun;
        let stripe = turn(up * 5.0) < 0.5 - up * 0.45;
        mix(color, if stripe { sky } else { mix(look.first, hex(0xffd36b), up) }, (sun + 0.5 - far).min(1.0))
    });
    for index in 0..11 {
        let part = turn((index as f32 + look.time * 1.6) / 11.0);
        let y = horizon + (height - horizon) * part.powf(2.4);
        canvas.line((0.0, y), (width, y), 0.7 + 1.6 * part, look.second, (0.2 + part * 0.75, 0.2 + part * 0.75), false);
    }
    for index in -16..=16 {
        let index = index as f32;
        canvas.line((middle + index * width * 0.034, horizon), (middle + index * width * 0.175, height), 1.5, look.second, (0.25, 0.85), false);
    }
}

/// Stars that rush by.
fn warp(canvas: &mut Canvas, look: &Look) {
    let (x, y) = (canvas.width as f32 / 2.0, canvas.height as f32 / 2.0);
    canvas.fall(&[(0.0, hex(0x04030c)), (1.0, hex(0x0a0720))]);
    canvas.glow(x, y, look.unit * 75.0, look.first, 0.4 + 0.45 * look.pulse);
    for index in 0..count(50.0, 170.0, look) {
        let angle = random(index) * TAU;
        let part = turn(random(index + 500) + look.time * (0.16 + 0.14 * random(index + 900)));
        let far = look.unit * 3.5 + part.powf(2.6) * x.hypot(y) * 1.1;
        let near = far * (1.0 - 0.22 * part);
        let color = if index % 3 != 0 { WHITE } else if index % 2 != 0 { look.first } else { look.second };
        let strength = (part * 1.2).min(1.0);
        canvas.line((x + angle.cos() * near, y + angle.sin() * near), (x + angle.cos() * far, y + angle.sin() * far), look.unit * (0.3 + part * 1.3), color, (strength * 0.4, strength), false);
    }
}

/// Clouds of light that flow through each other.
fn plasma(canvas: &mut Canvas, look: &Look) {
    let (width, height) = (canvas.width as f32, canvas.height as f32);
    canvas.fall(&[(0.0, hex(0x0a0716)), (1.0, hex(0x0d0820))]);
    for index in 0..count(5.0, 4.5, look) {
        let (phase, speed) = (index as f32, 0.3 + random(index) * 0.4);
        let x = width / 2.0 + (look.time * speed + phase * 2.1).sin() * width * 0.45;
        let y = height / 2.0 + (look.time * speed * 0.8 + phase * 1.7).cos() * height * 0.42;
        canvas.glow(x, y, look.unit * (42.0 + 24.0 * random(index + 9) + 14.0 * look.pulse), if index % 2 != 0 { look.first } else { look.second }, 0.5 + 0.2 * look.pulse);
    }
}

/// Five columns and seven rows for each sign.
const SIGNS: [[u8; 7]; 10] = [
    [14, 17, 19, 21, 25, 17, 14], [4, 12, 4, 4, 4, 4, 14], [2, 4, 8, 16, 8, 4, 2], [8, 4, 2, 1, 2, 4, 8], [0, 4, 4, 31, 4, 4, 0],
    [0, 21, 14, 31, 14, 21, 0], [17, 17, 10, 4, 10, 17, 17], [31, 1, 2, 4, 8, 8, 8], [10, 10, 31, 10, 31, 10, 10], [0, 0, 31, 0, 31, 0, 0],
];

/// Signs that fall in columns.
fn digits(canvas: &mut Canvas, look: &Look) {
    canvas.fall(&[(0.0, mix([0.0; 3], look.first, 0.04)), (1.0, mix([0.0; 3], look.first, 0.1))]);
    let dot = (look.unit * 0.75).max(1.6);
    let (across, down) = (dot * 7.2, dot * 9.0);
    let (columns, rows) = ((canvas.width as f32 / across) as i32 + 1, (canvas.height as f32 / down) as i32 + 1);
    let long = 12;
    for column in 0..columns {
        if random(column + 70) > 0.35 + 0.65 * look.amount { continue; }
        let head = (look.time * (4.0 + random(column) * 8.0) + random(column + 40) * 60.0) % (rows + long + 4) as f32;
        for index in 0..long {
            let row = head as i32 - index;
            if row < 0 || row >= rows { continue; }
            let sign = SIGNS[(random(column * 31 + row * 7 + (look.time * 2.0 + random(row) * 9.0) as i32) * 9.99) as usize];
            let (color, strength) = if index == 0 { (look.second, 1.0) } else { (look.first, (1.0 - index as f32 / long as f32) * (0.75 + 0.25 * look.pulse)) };
            for (line, bits) in sign.iter().enumerate() {
                for place in 0..5 {
                    if bits >> (4 - place) & 1 == 1 { canvas.block(column as f32 * across + place as f32 * dot, row as f32 * down + line as f32 * dot, dot * 0.95, dot * 0.95, color, strength); }
                }
            }
        }
    }
}

/// Lines that swing with the sound.
fn waves(canvas: &mut Canvas, look: &Look) {
    let (width, height) = (canvas.width as f32, canvas.height as f32);
    canvas.fall(&[(0.0, hex(0x07060f)), (1.0, hex(0x0e0a1f))]);
    for index in 0..4 {
        let line = index as f32;
        let color = mix(look.first, look.second, line / 3.0);
        let swing = look.unit * (10.0 + 16.0 * look.amount) * (0.55 + 1.1 * look.pulse) * (1.0 - line * 0.14);
        let at = |x: f32| {
            let part = x / width;
            height / 2.0 + (line - 1.5) * look.unit * 6.0 + (part * 8.0 + look.time * (1.2 + line * 0.35) + line).sin() * swing * (part * PI).sin() + (part * 22.0 - look.time * 2.0 + line * 2.0).sin() * swing * 0.3
        };
        for (wide, strength) in [(9.0, 0.1), (5.5, 0.18), (1.7, 0.95)] { canvas.curve(at, look.unit * wide, color, strength); }
    }
}

/// Sparks over a fire. More of them fly up from a press.
fn sparks(canvas: &mut Canvas, look: &Look) {
    let (width, height) = (canvas.width as f32, canvas.height as f32);
    canvas.fall(&[(0.0, hex(0x0b0506)), (1.0, mix(hex(0x1a0806), look.second, 0.3))]);
    canvas.glow(width * 0.27, height * 1.08, look.unit * 85.0, look.second, 0.55 + 0.15 * (look.time * 2.3).sin() + 0.25 * look.pulse);
    canvas.glow(width * 0.76, height * 1.1, look.unit * 78.0, look.first, 0.45 + 0.15 * (look.time * 3.1 + 1.0).sin() + 0.25 * look.pulse);
    let mut spark = |x: f32, y: f32, size: f32, strength: f32, index: i32| {
        let color = if index % 4 != 0 { look.first } else { hex(0xffe2a6) };
        canvas.glow(x, y, size * 4.0, color, strength * 0.3);
        canvas.disc(x, y, size, color, strength);
    };
    for index in 0..count(30.0, 110.0, look) {
        let part = turn(random(index) + look.time * (0.07 + 0.12 * random(index + 300)));
        let x = (random(index + 100) * width + (look.time * 1.4 + index as f32).sin() * look.unit * 7.0 * part).rem_euclid(width);
        spark(x, height * (1.04 - part * 1.12), look.unit * (1.0 - part) * (0.55 + 1.2 * random(index + 200)), (1.0 - part) * (0.65 + 0.35 * (look.time * 9.0 + index as f32).sin()), index);
    }
    for press in look.presses.iter().filter(|press| press.age < PRESS_TIME) {
        let part = press.age / PRESS_TIME;
        for index in 0..26 {
            let (angle, far) = (random(index + 700) * TAU, look.unit * (12.0 + 50.0 * random(index + 800)) * (1.0 - (1.0 - part).powi(2)));
            spark(press.x + angle.cos() * far, press.y + angle.sin() * far - look.unit * 22.0 * part, look.unit * (1.0 - part) * 1.5, 1.0 - part, index);
        }
    }
}

/// Paths with signals that run along them.
fn circuit(canvas: &mut Canvas, look: &Look) {
    let (width, height) = (canvas.width as f32, canvas.height as f32);
    canvas.fall(&[(0.0, hex(0x050a14)), (1.0, hex(0x080b1c))]);
    for index in 0..count(8.0, 12.0, look) {
        let y = height * (0.04 + random(index) * 0.92);
        let first = width * (0.1 + random(index + 20) * 0.45);
        let aside = (random(index + 50) - 0.5) * height * 0.5;
        let color = if index % 2 != 0 { look.first } else { look.second };
        let points = [(-4.0, y), (first, y), (first + aside.abs(), y + aside), (width + 4.0, y + aside)];
        for pair in points.windows(2) { canvas.line(pair[0], pair[1], look.unit * 0.9, color, (0.26, 0.26), false); }
        let lengths: Vec<f32> = points.windows(2).map(|pair| (pair[1].0 - pair[0].0).hypot(pair[1].1 - pair[0].1)).collect();
        let whole: f32 = lengths.iter().sum();
        let long = look.unit * (15.0 + 8.0 * look.pulse);
        let head = turn(look.time * (0.12 + 0.16 * random(index + 80)) + random(index + 90)) * (whole + long);
        let mut start = 0.0;
        for (pair, length) in points.windows(2).zip(&lengths) {
            let (from, to) = (((head - long - start) / length).clamp(0.0, 1.0), ((head - start) / length).clamp(0.0, 1.0));
            start += length;
            if to <= from { continue; }
            let at = |part: f32| (pair[0].0 + (pair[1].0 - pair[0].0) * part, pair[0].1 + (pair[1].1 - pair[0].1) * part);
            canvas.line(at(from), at(to), look.unit * 3.8, color, (0.2, 0.35), true);
            canvas.line(at(from), at(to), look.unit * 1.4, mix(color, WHITE, 0.45), (0.5, 1.0), false);
        }
        canvas.disc(first, y, look.unit * 1.7, color, 0.8);
    }
}

/// Rays of light and bubbles under the water.
fn deep(canvas: &mut Canvas, look: &Look) {
    let (width, height) = (canvas.width as f32, canvas.height as f32);
    canvas.fall(&[(0.0, mix(hex(0x04182c), look.first, 0.4)), (0.5, mix(hex(0x041024), look.second, 0.45)), (1.0, hex(0x020714))]);
    let (time, first, bright) = (look.time, look.first, 0.3 + 0.25 * look.pulse);
    canvas.soft::<4>(|x, y| {
        let down = y / height;
        // The rays lean and get wider with the depth.
        let across = (x / width + down * 0.22 - 0.5) / (1.0 + down * 0.5);
        let ray = noise(across * 9.0 + time * 0.12, 3.0) * noise(across * 17.0 - time * 0.2, 40.0);
        first.map(|part| part * (ray * 2.6 - 0.35).clamp(0.0, 1.0) * (1.0 - down) * bright * 2.0)
    });
    for index in 0..count(8.0, 30.0, look) {
        let part = turn(random(index) + look.time * (0.04 + 0.07 * random(index + 30)));
        let size = look.unit * (0.9 + 2.7 * random(index + 60));
        let (x, y) = (random(index + 90) * width + (look.time * 1.5 + index as f32).sin() * look.unit * 3.5, height * (1.05 - part * 1.1));
        canvas.ring(x, y, size, look.unit * 0.8, hex(0xdff6ff), 1.1 * (1.0 - part));
        canvas.disc(x - size * 0.35, y - size * 0.35, size * 0.2, WHITE, 0.8 * (1.0 - part));
    }
}

/// Northern lights over mountains.
fn aurora(canvas: &mut Canvas, look: &Look) {
    let (width, height) = (canvas.width as f32, canvas.height as f32);
    canvas.fall(&[(0.0, hex(0x03050f)), (0.7, hex(0x0a1026)), (1.0, hex(0x0c1430))]);
    for index in 0..70 {
        let bright = 0.35 + 0.4 * (look.time * (0.6 + random(index + 40)) + index as f32).sin();
        canvas.disc(random(index) * width, random(index + 200) * height * 0.75, look.unit * (0.2 + 0.4 * random(index + 100)), WHITE, bright.max(0.08));
    }
    let (time, first, second) = (look.time, look.first, look.second);
    let strength = (0.55 + 0.6 * look.amount) * (0.85 + 0.6 * look.pulse);
    canvas.soft::<4>(|x, y| {
        let mut color = [0.0; 3];
        for curtain in 0..3 {
            let layer = curtain as f32;
            let across = x / width * 2.2 + layer * 3.7;
            let foot = height * (0.66 - layer * 0.13) + (hills(across + time * 0.05, layer * 9.0 + time * 0.04) - 0.5) * height * 0.55;
            let above = (foot - y) / height;
            let shine = if above < 0.0 { (above * 26.0).exp() } else { (-above * 4.2).exp() };
            // Folds that stand upright.
            let folds = 0.35 + 0.65 * noise(across * 13.0 + time * 0.35, layer * 20.0 + time * 0.1);
            let tint = mix(first, second, (above * 2.6).clamp(0.0, 1.0));
            for (index, part) in color.iter_mut().enumerate() { *part += tint[index] * shine * folds * strength * (0.9 - layer * 0.2); }
        }
        color
    });
    canvas.change(|x, y, color| {
        let ridge = height * (0.8 + 0.16 * (hills(x / width * 5.0, 50.0) - 0.5) * 2.0);
        mix(color, hex(0x04060d), (y - ridge).clamp(0.0, 1.0))
    });
}

/// Snow in the evening.
fn snow(canvas: &mut Canvas, look: &Look) {
    let (width, height) = (canvas.width as f32, canvas.height as f32);
    canvas.fall(&[(0.0, mix(hex(0x060814), look.second, 0.12)), (0.7, mix(hex(0x0d1330), look.first, 0.35)), (1.0, mix(hex(0x141c3c), look.first, 0.5))]);
    canvas.glow(width * 0.72, height * 0.2, look.unit * (34.0 + 8.0 * look.pulse), look.second, 0.3 + 0.3 * look.pulse);
    canvas.disc(width * 0.72, height * 0.2, look.unit * 7.0, mix(look.second, WHITE, 0.7), 0.95);
    for (layer, foot) in [0.74, 0.87].into_iter().enumerate() {
        let color = mix(mix(hex(0x1a2450), look.first, 0.35), WHITE, 0.12 + layer as f32 * 0.3);
        canvas.change(|x, y, below| {
            let top = height * (foot + 0.1 * (noise(x / width * 3.0 + layer as f32 * 7.0, 80.0) - 0.5));
            mix(below, mix(color, [0.0; 3], ((y - top) / height).clamp(0.0, 0.4)), (y - top).clamp(0.0, 1.0))
        });
    }
    for index in 0..count(40.0, 150.0, look) {
        let near = random(index + 400);
        let part = turn(random(index) + look.time * (0.05 + 0.1 * near));
        let x = (random(index + 100) * width + (look.time * 0.7 + index as f32).sin() * look.unit * (3.0 + 6.0 * near) + look.time * look.unit * 2.0).rem_euclid(width);
        let y = height * (part * 1.08 - 0.04);
        // A press blows the snow away.
        let (mut push_x, mut push_y) = (0.0, 0.0);
        for press in look.presses.iter().filter(|press| press.age < PRESS_TIME) {
            let (dx, dy) = (x - press.x, y - press.y);
            let far = dx.hypot(dy).max(1.0);
            let push = look.unit * 26.0 * (-far / (look.unit * 40.0)).exp() * (press.age / PRESS_TIME * PI).sin();
            push_x += dx / far * push;
            push_y += dy / far * push;
        }
        canvas.disc(x + push_x, y + push_y, look.unit * (0.3 + 1.1 * near * near), WHITE, 0.45 + 0.5 * near);
    }
}

/// Hot rock that flows under a crust.
fn lava(canvas: &mut Canvas, look: &Look) {
    let unit = look.unit;
    let (time, first, second) = (look.time, look.first, look.second);
    let (level, pulse) = (0.68 - 0.2 * look.amount, look.pulse);
    let presses = look.presses;
    canvas.soft::<3>(|x, y| {
        let (across, down) = (x / unit / 26.0, y / unit / 26.0);
        let bend = hills(across + time * 0.06, down - time * 0.05);
        let heat = hills(across * 1.3 + bend * 2.2 - time * 0.04, down * 1.3 + bend * 1.6 + time * 0.09);
        // A press cracks the crust around it.
        let extra: f32 = presses.iter().filter(|press| press.age < PRESS_TIME).map(|press| 0.5 * (1.0 - press.age / PRESS_TIME) * (-((x - press.x).hypot(y - press.y) / unit / 22.0).powi(2)).exp()).sum();
        let hot = ((heat - level + extra) * 3.6 + 0.12 * pulse).clamp(0.0, 1.3);
        let crust = mix(hex(0x0c0608), second, 0.1 + 0.12 * bend);
        let melted = mix(second, first, hot);
        let shine = (hot - 0.85).max(0.0) * (0.5 + 0.6 * pulse);
        std::array::from_fn(|index| crust[index] + (melted[index] - crust[index]) * hot.min(1.0) + shine * [1.0, 0.8, 0.45][index])
    });
}

/// Calm water in the moonlight. A press falls into it like a stone.
fn pond(canvas: &mut Canvas, look: &Look) {
    let (width, height, unit) = (canvas.width as f32, canvas.height as f32, look.unit);
    let (time, first, second) = (look.time, look.first, look.second);
    // Drops of rain fall into the pond on their own.
    let mut drops: Vec<(f32, f32, f32, f32)> = look.presses.iter().filter(|press| press.age < PRESS_TIME).map(|press| (press.x, press.y, press.age / PRESS_TIME, 1.0)).collect();
    for index in 0..count(1.0, 7.0, look) {
        let beat = time * (0.22 + 0.12 * random(index + 30)) + random(index);
        let which = index * 53 + beat.floor() as i32 * 17;
        drops.push((random(which) * width, random(which + 400) * height, turn(beat), 0.35));
    }
    let pulse = look.pulse;
    let surface = |x: f32, y: f32| {
        let calm = hills(x / unit / 22.0 + time * 0.12, y / unit / 14.0 - time * 0.09) + 0.05 * pulse * (x / unit * 0.5 + time * 6.0).sin();
        calm * 0.5 + drops.iter().map(|(from_x, from_y, part, strong)| {
            let far = (x - from_x).hypot(y - from_y) / unit;
            let front = part * 95.0;
            let near = 1.0 - (far - front).abs() / 14.0;
            if near > 0.0 { near * near * ((far - front) * 0.75).cos() * (1.0 - part) * strong * 0.32 } else { 0.0 }
        }).sum::<f32>()
    };
    canvas.fall(&[(0.0, mix(hex(0x03101c), second, 0.3)), (1.0, mix(hex(0x020812), first, 0.22))]);
    canvas.soft::<2>(|x, y| {
        // The slope of the water decides how much of the sky it shows.
        let (here, right, below) = (surface(x, y), surface(x + 3.0, y), surface(x, y + 3.0));
        let slope = (here - right) * 7.0 + (here - below) * 9.0;
        let light = slope.max(0.0);
        let moon = (-((x / width - 0.62).powi(2) * 14.0)).exp() * (0.5 + 0.5 * pulse);
        let tint = mix(second, first, (0.5 + slope).clamp(0.0, 1.0));
        std::array::from_fn(|index| tint[index] * (light * 0.9 - 0.05).max(0.0) + (light * light * 1.1) * moon + slope.min(0.0) * 0.12)
    });
}
