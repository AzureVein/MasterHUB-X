//! Scenes that show something real: the sound of the speakers, the time and how busy the computer is. What matters lies
//! behind the keys, because nobody sees the picture between them.

use crate::canvas::{mix, Canvas, Color};
use crate::Look;
use std::f32::consts::{PI, TAU};

/// Where the keys begin on the panel, and their side.
const ACROSS: [f32; 5] = [5.0, 104.0, 203.0, 303.0, 402.0];
const DOWN: [f32; 3] = [1.0, 101.0, 199.0];
const KEY: f32 = 72.0;
const WHITE: Color = [1.0; 3];
/// The light of the dial begins and ends here, so that it stays round.
const ROUND: f32 = 104.0;

/// The columns and the rows of the keys as the user sees them.
fn grid(canvas: &Canvas) -> (Vec<f32>, Vec<f32>) { if canvas.width > canvas.height { (ACROSS.into(), DOWN.into()) } else { (DOWN.into(), ACROSS.into()) } }
fn is_dial(canvas: &Canvas) -> bool { canvas.width == canvas.height }
fn ground(canvas: &mut Canvas, look: &Look) { canvas.fall(&[(0.0, mix([0.02, 0.018, 0.04], look.second, 0.05)), (1.0, mix([0.03, 0.025, 0.06], look.first, 0.09))]); }

/// A value from a list with other places than ours, smoothed between them.
fn from_list(list: &[f32], part: f32) -> f32 {
    let Some(last) = list.len().checked_sub(1) else { return 0.0 };
    let at = part.clamp(0.0, 1.0) * last as f32;
    let left = at.floor() as usize;
    let right = (left + 1).min(last);
    list[left] + (list[right] - list[left]) * at.fract()
}

/// Bars that jump with the tones, from the low ones on the left to the high ones.
pub(crate) fn spectrum(canvas: &mut Canvas, look: &Look) {
    ground(canvas, look);
    let shown = 0.35 + 0.65 * look.amount;
    // A low line stays while nothing plays.
    let height_of = |list: &[f32], part: f32| (from_list(list, part) * (0.6 + 0.4 * shown)).clamp(0.0, 1.0);
    let press = |x: f32, y: f32| look.presses.iter().map(|press| { let far = (press.x - x).hypot(press.y - y) - look.unit * press.age * 130.0; (-(far / (look.unit * 14.0)).powi(2)).exp() * (1.0 - press.age / crate::PRESS_TIME) }).fold(0.0, f32::max);
    if is_dial(canvas) {
        let middle = canvas.width as f32 / 2.0;
        canvas.glow(middle, middle, 70.0 + 30.0 * look.world.pulse, look.first, 0.12 + 0.3 * look.world.pulse);
        let count = 48;
        for index in 0..count {
            // Low tones below, high ones above, the same on both sides.
            let side = (index as f32 + 0.5) / count as f32 * 2.0 - 1.0;
            let part = side.abs();
            let angle = PI / 2.0 + side * PI;
            let (x, y) = (angle.cos(), angle.sin());
            let level = height_of(look.world.bands, part);
            let color = mix(look.first, look.second, part);
            let more = press(middle + x * 80.0, middle + y * 80.0);
            let end = 58.0 + 3.0 + (ROUND - 62.0) * (level + more * 0.4).min(1.0);
            canvas.line((middle + x * 58.0, middle + y * 58.0), (middle + x * end, middle + y * end), 7.0, color, (0.22, 0.22), true);
            canvas.line((middle + x * 58.0, middle + y * 58.0), (middle + x * end, middle + y * end), 4.2, mix(color, WHITE, level * 0.35), (0.75, 1.0), false);
        }
        return;
    }
    let (columns, rows) = grid(canvas);
    let bars = 4;
    let bottom = rows[rows.len() - 1] + KEY - 6.0;
    let top = rows[0] + 8.0;
    let count = columns.len() * bars;
    let wide = 11.0;
    let push = |x: f32| look.presses.iter().map(|press| (-((press.x - x).abs() - look.unit * press.age * 130.0).powi(2) / (look.unit * 14.0).powi(2)).exp() * (1.0 - press.age / crate::PRESS_TIME)).fold(0.0, f32::max);
    for (index, (column, bar)) in columns.iter().flat_map(|column| (0..bars).map(move |bar| (column, bar))).enumerate() {
        let part = index as f32 / (count - 1) as f32;
        let x = column + 9.0 + bar as f32 * (KEY - 18.0 - wide) / (bars - 1) as f32 + wide / 2.0;
        let color = mix(look.first, look.second, part);
        let level = height_of(look.world.bands, part);
        let peak = bottom - (bottom - top) * height_of(look.world.peaks, part).max(level);
        let head = bottom - (bottom - top) * (level + push(x) * 0.45).min(1.0);
        canvas.glow(x, (head + bottom) / 2.0, 16.0 + (bottom - head) * 0.55, color, 0.12);
        // Segments, as on the front of a stereo.
        let step = 10.0;
        let mut y = bottom;
        while y > top - 1.0 {
            let lit = ((y - head) / step + 1.0).clamp(0.0, 1.0);
            let high = (bottom - y) / (bottom - top);
            canvas.block(x - wide / 2.0, y - 7.0, wide, 7.0, mix(mix(color, [0.02; 3], 0.86), mix(color, WHITE, high * 0.55), lit), 1.0);
            y -= step;
        }
        if peak < head - step { canvas.block(x - wide / 2.0, peak - 3.0, wide, 3.0, WHITE, 0.85); }
    }
}

/// Which lines of a digit are lit: top, upper left, upper right, middle, lower left, lower right, bottom.
const DIGITS: [[bool; 7]; 10] = {
    const X: bool = true;
    const O: bool = false;
    [[X, X, X, O, X, X, X], [O, O, X, O, O, X, O], [X, O, X, X, X, O, X], [X, O, X, X, O, X, X], [O, X, X, X, O, X, O], [X, X, O, X, O, X, X], [X, X, O, X, X, X, X], [X, O, X, O, O, X, O], [X, X, X, X, X, X, X], [X, X, X, X, O, X, X]]
};

/// Where a digit lies: its lines from left to right and the three heights from the top.
struct Frame { left: f32, right: f32, heights: [f32; 3], width: f32 }

fn digit(canvas: &mut Canvas, value: u8, Frame { left, right, heights: [top, middle, bottom], width }: Frame, color: impl Fn(f32) -> Color, light: f32) {
    let ends = [((left, top), (right, top)), ((left, top), (left, middle)), ((right, top), (right, middle)), ((left, middle), (right, middle)), ((left, middle), (left, bottom)), ((right, middle), (right, bottom)), ((left, bottom), (right, bottom))];
    let lit: Vec<_> = DIGITS[usize::from(value % 10)].iter().zip(ends).filter(|(lit, _)| **lit).map(|(_, ends)| ends).collect();
    canvas.beams(&lit, width * 2.4, color(middle), 0.55 * light);
    for (from, to) in lit { canvas.line(from, to, width, color((from.1 + to.1) / 2.0), (1.0, 1.0), false); }
}

/// The time over the whole module.
pub(crate) fn time(canvas: &mut Canvas, look: &Look) {
    ground(canvas, look);
    let (width, height) = (canvas.width as f32, canvas.height as f32);
    for index in 0..3 {
        let phase = index as f32 * 2.1;
        let x = width / 2.0 + (look.time * 0.23 + phase).sin() * width * 0.42;
        let y = height / 2.0 + (look.time * 0.31 + phase * 1.7).cos() * height * 0.4;
        canvas.glow(x, y, look.unit * 80.0, if index % 2 == 0 { look.first } else { look.second }, (0.10 + 0.16 * look.amount) * (1.0 + look.world.pulse));
    }
    let [hours, minutes, seconds] = look.world.clock;
    let part = (f32::from(seconds) + look.world.moment.clamp(0.0, 1.0)) / 60.0;
    let color = |y: f32| mix(mix(look.first, WHITE, 0.25), mix(look.second, WHITE, 0.25), y / height);
    let signs = [hours / 10, hours % 10, minutes / 10, minutes % 10];
    if is_dial(canvas) {
        let middle = width / 2.0;
        for step in 0..120 {
            let angle = step as f32 / 120.0;
            let (from, to) = (angle * TAU - PI / 2.0, (angle + 1.0 / 120.0) * TAU - PI / 2.0);
            let lit = ((part - angle) * 120.0).clamp(0.0, 1.0);
            let color = mix([0.13, 0.12, 0.18], mix(look.first, look.second, angle), lit);
            canvas.line((middle + from.cos() * ROUND, middle + from.sin() * ROUND), (middle + to.cos() * ROUND, middle + to.sin() * ROUND), 6.0, color, (1.0, 1.0), false);
        }
        for (sign, left) in signs.into_iter().zip([-74.0, -38.0, 14.0, 50.0]) { digit(canvas, sign, Frame { left: middle + left, right: middle + left + 24.0, heights: [middle - 27.0, middle, middle + 27.0], width: 7.0 }, color, 1.0); }
        for y in [-12.0, 12.0] { canvas.disc(middle, middle + y, 4.0, color(middle + y), 1.0); }
        return;
    }
    let (columns, rows) = grid(canvas);
    let edge = 15.0;
    if columns.len() == 5 {
        let heights = [rows[0] + edge, rows[1] + KEY / 2.0, rows[2] + KEY - edge];
        for (sign, column) in signs.into_iter().zip([0, 1, 3, 4]) { digit(canvas, sign, Frame { left: columns[column] + edge, right: columns[column] + KEY - edge, heights, width: 15.0 }, color, 1.0); }
        // The dots of the clock go dark for a moment every second.
        let light = 0.45 + 0.55 * (look.world.moment * PI).sin().abs();
        for row in [0, 2] { let y = rows[row] + KEY / 2.0; canvas.glow(columns[2] + KEY / 2.0, y, 30.0, color(y), 0.4 * light); canvas.disc(columns[2] + KEY / 2.0, y, 10.0, color(y), light); }
        // The seconds go across the middle key.
        let (left, y) = (columns[2] + 8.0, rows[1] + KEY / 2.0);
        canvas.line((left, y), (left + KEY - 16.0, y), 7.0, [0.14, 0.13, 0.2], (1.0, 1.0), false);
        canvas.line((left, y), (left + (KEY - 16.0) * part, y), 7.0, color(y), (1.0, 1.0), false);
    } else {
        for (pair, first) in [(0, 0), (1, 3)] {
            let heights = [rows[first] + edge, (rows[first] + KEY + rows[first + 1]) / 2.0, rows[first + 1] + KEY - edge];
            // The line in the middle would be between the keys.
            let heights = [heights[0], rows[first + 1] + edge, heights[2]];
            for (index, (left, right)) in [(columns[0] + edge, columns[1] + edge), (columns[1] + KEY - edge, columns[2] + KEY - edge)].into_iter().enumerate() { digit(canvas, signs[pair * 2 + index], Frame { left, right, heights, width: 15.0 }, color, 1.0); }
        }
        for column in 0..3 {
            let (left, y) = (columns[column] + 8.0, rows[2] + KEY / 2.0);
            canvas.line((left, y), (left + KEY - 16.0, y), 7.0, [0.14, 0.13, 0.2], (1.0, 1.0), false);
            let done = (part * 3.0 - column as f32).clamp(0.0, 1.0);
            if done > 0.0 { canvas.line((left, y), (left + (KEY - 16.0) * done, y), 7.0, color(y), (1.0, 1.0), false); }
        }
    }
}

/// How busy the processor and the graphics card were in the last two minutes, and how busy they are now.
pub(crate) fn graph(canvas: &mut Canvas, look: &Look) {
    ground(canvas, look);
    let (width, height) = (canvas.width as f32, canvas.height as f32);
    let dial = is_dial(canvas);
    let (columns, rows) = grid(canvas);
    let (top, bottom) = if dial { (108.0, 200.0) } else { (rows[1] + 6.0, height - 8.0) };
    for step in 0..=4 { let y = top + (bottom - top) * step as f32 / 4.0; canvas.line((0.0, y), (width, y), 1.0, WHITE, (0.09, 0.09), false); }
    let every = width / 6.0;
    let shift = (look.world.moment + look.world.history[0].len() as f32) % 20.0 / 20.0 * every;
    for step in 0..=7 { let x = step as f32 * every - shift; canvas.line((x, top), (x, bottom), 1.0, WHITE, (0.06, 0.06), false); }
    let second = width / 120.0;
    for (list, color) in [(look.world.history[1], look.second), (look.world.history[0], look.first)] {
        if list.is_empty() { continue; }
        // The newest value comes in from the right side.
        let value = |x: f32| {
            let back = (width - x) / second + look.world.moment - 1.0;
            let at = list.len() as f32 - 1.0 - back;
            if at < 0.0 { return None; }
            let left = (at.floor() as usize).min(list.len() - 1);
            let right = (left + 1).min(list.len() - 1);
            let part = at.fract();
            let smooth = part * part * (3.0 - 2.0 * part);
            Some(((list[left] + (list[right] - list[left]) * smooth) / 100.0).clamp(0.0, 1.0))
        };
        let place = |x: f32| value(x).map(|value| bottom - (bottom - top) * value);
        for column in 0..canvas.width {
            let x = column as f32;
            let (Some(y), Some(next)) = (place(x), place(x + 1.0)) else { continue };
            canvas.line((x, y), (x, bottom), 1.2, color, (0.17 + 0.2 * look.world.pulse, 0.02), true);
            canvas.line((x, y), (x + 1.0, next), 3.2, mix(color, WHITE, 0.25), (1.0, 1.0), false);
        }
        if let Some(y) = place(width - 3.0) { canvas.glow(width - 3.0, y, 22.0, color, 0.6); }
    }
    // The numbers of now.
    let places = if dial { vec![(56.0, 46.0), (134.0, 46.0)] } else { vec![(columns[0] + 9.0, rows[0] + 16.0), (columns[1] + 9.0, rows[0] + 16.0)] };
    for ((list, color), (left, high)) in look.world.history.into_iter().zip([look.first, look.second]).zip(places) {
        let Some(value) = list.last() else { continue };
        let value = value.round().clamp(0.0, 100.0) as u8;
        let color = mix(color, WHITE, 0.3);
        let signs: Vec<u8> = if value >= 100 { vec![1, 0, 0] } else if value >= 10 { vec![value / 10, value % 10] } else { vec![value] };
        let (wide, gap) = if signs.len() == 3 { (11.0, 9.0) } else { (17.0, 12.0) };
        let whole = signs.len() as f32 * wide + (signs.len() as f32 - 1.0) * gap;
        let start = left + (KEY - 18.0 - whole) / 2.0;
        for (index, sign) in signs.into_iter().enumerate() { let left = start + index as f32 * (wide + gap); digit(canvas, sign, Frame { left, right: left + wide, heights: [high, high + 18.0, high + 36.0], width: 5.5 }, |_| color, 0.8); }
        // How much of the whole it is.
        let part = f32::from(value) / 100.0;
        canvas.line((left, high + 48.0), (left + KEY - 18.0, high + 48.0), 4.0, [0.14, 0.13, 0.2], (1.0, 1.0), false);
        canvas.line((left, high + 48.0), (left + (KEY - 18.0) * part, high + 48.0), 4.0, color, (1.0, 1.0), false);
    }
}
