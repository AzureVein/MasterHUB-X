//! What moves on its own in a scene: fish, fireflies, wheels and lamps. It remembers where it was, so it needs the time
//! of the previous picture. Places are those of the shaders: the middle is zero and the height of the picture is one.

use std::f32::consts::PI;

/// A press at a place of the scene. `part` goes from 0 to 1 until the press is over.
#[derive(Clone, Copy, Debug)]
pub struct Touch { pub x: f32, pub y: f32, pub part: f32, /** Seconds since the press. */ pub age: f32 }

type Values = Vec<(&'static str, Vec<[f32; 4]>)>;

/// The same number for the same place in the list, from 0 to 1.
fn number(index: usize) -> f32 { let value = (index as f32 * 127.1 + 11.7).sin() * 43758.547; value - value.floor() }
fn toward(value: f32, goal: f32, part: f32) -> f32 { value + (goal - value) * part.min(1.0) }

struct Fish { x: f32, y: f32, angle: f32, speed: f32, bend: f32, beat: f32, size: f32, kind: f32, look: f32, goal: (f32, f32), called: f32 }
struct Fly { x: f32, y: f32, speed: (f32, f32), depth: f32, phase: f32, goal: (f32, f32), called: f32 }
/// Ice melted at a place, with the time of the press.
struct Hole { x: f32, y: f32, at: f32 }

enum Kind {
    Still,
    Koi(Vec<Fish>),
    Summer(Vec<Fly>),
    Ice(Vec<Hole>),
    Clock { turn: f32, speed: f32, balance: f32 },
    /// One light that a press raises: how fast it goes up and down.
    Station(f32),
    Metro(f32),
    Garage { light: f32, hold: f32, since: f32 },
}

pub struct Life { kind: Kind, last: Option<f32> }

impl Life {
    pub fn new(scene: &str) -> Self {
        let kind = match scene {
            "koi" => Kind::Koi((0..7).map(|k| Fish { x: (number(k) - 0.5) * 1.3, y: (number(k + 9) - 0.5) * 0.8, angle: number(k + 20) * 6.3, speed: 0.07, bend: 0.0, beat: number(k + 30) * 6.0, size: 0.20 + 0.09 * number(k + 40), kind: number(k + 50), look: [0.0, 1.0, 2.0, 0.0, 3.0, 4.0, 0.0][k], goal: (0.0, 0.0), called: 0.0 }).collect()),
            "summer" => Kind::Summer((0..16).map(|k| Fly { x: (number(k) - 0.5) * 1.4, y: -0.32 + 0.42 * number(k + 20), speed: (0.0, 0.0), depth: 0.15 + 0.85 * number(k + 40), phase: number(k + 60) * 9.0, goal: (0.0, 0.0), called: 0.0 }).collect()),
            "ice" => Kind::Ice(Vec::new()),
            "clock" => Kind::Clock { turn: 0.0, speed: 1.0, balance: 0.0 },
            "station" => Kind::Station(0.0),
            "metro" => Kind::Metro(0.0),
            "garage" => Kind::Garage { light: 0.0, hold: 0.0, since: 9.0 },
            _ => Kind::Still,
        };
        Self { kind, last: None }
    }

    /// `time` follows the speed of the scene and `now` the clock.
    pub fn values(&mut self, time: f32, now: f32, touches: &[Touch]) -> Values {
        let step = self.last.map_or(0.05, |last| (time - last).clamp(0.0, 0.2));
        self.last = Some(time);
        let touched = !touches.is_empty();
        match &mut self.kind {
            Kind::Still => vec![("LN", vec![[0.10, 0.17, 0.020, 0.0], [0.235, 0.02, 0.024, 0.0], [0.36, 0.20, 0.019, 0.0], [0.60, 0.05, 0.023, 0.0], [-0.05, 0.085, 0.018, 0.0], [0.50, 0.235, 0.017, 0.0]])],
            Kind::Koi(fish) => { swim(fish, time, step, touches.last()); vec![
                ("F1", fish.iter().map(|one| [one.x, one.y, one.angle, one.beat]).collect()),
                ("F2", fish.iter().map(|one| [(one.bend * 0.5).clamp(-0.75, 0.75), one.size, one.look, one.kind]).collect()),
            ] }
            Kind::Summer(flies) => { fly(flies, time, step, touches.last()); vec![("FF", flies.iter().map(|one| {
                let blink = (time * (0.22 + 0.1 * one.depth) + one.phase).fract() - 0.35;
                [one.x, one.y, one.depth, if one.called > 0.0 { 1.15 } else { 0.12 + 0.95 * (-25.0 * blink * blink).exp() }]
            }).collect())] }
            Kind::Ice(holes) => {
                for touch in touches { let at = now - touch.age; if !holes.iter().any(|hole| hole.x == touch.x && hole.y == touch.y && (hole.at - at).abs() < 0.1) { holes.push(Hole { x: touch.x, y: touch.y, at }); } }
                holes.retain(|hole| (0.0..11.0).contains(&(now - hole.at)));
                if holes.len() > 6 { holes.drain(..holes.len() - 6); }
                let mut values: Vec<[f32; 4]> = holes.iter().map(|hole| { let age = now - hole.at; [hole.x, hole.y, 0.19 * (1.0 - (-age * 3.2).exp()) * ((11.0 - age) / 6.0).clamp(0.0, 1.0).powf(0.7), age] }).collect();
                values.resize(6, [0.0; 4]);
                vec![("ME", values)]
            }
            Kind::Clock { turn, speed, balance } => {
                let push = touches.iter().map(|touch| ((touch.part * 1.15).min(1.0) * PI).sin().max(0.0).powf(0.7)).fold(0.0, f32::max);
                *speed = toward(*speed, 1.0 + 7.0 * push, step * 5.0);
                *turn += step * *speed * 0.075;
                *balance += step * (1.0 + 0.35 * (*speed - 1.0)) * 5.2;
                // Every wheel is turned by the one before it.
                let next = |angle: f32, own: f32, other: f32, place: f32| { let place = place.to_radians(); -(angle - place) * own / other + place + PI + PI / other };
                let first = next(*turn, 80.0, 32.0, 30.0);
                let second = next(first, 72.0, 36.0, -52.0);
                let third = next(second, 72.0, 36.0, 42.0);
                vec![("G0", vec![[*turn, first, second, third]]), ("G1", vec![[next(third, 60.0, 30.0, 62.0), 2.1 * balance.sin(), *speed, -*turn * 0.35]])]
            }
            Kind::Station(sun) => {
                let goal = if touched { 1.0 } else { 0.16 + 0.12 * (time * 0.16).sin() };
                *sun = toward(*sun, goal, step * if goal > *sun { 4.2 } else { 0.55 });
                vec![("SU", vec![[*sun, 0.0, 0.0, 0.0]])]
            }
            Kind::Metro(train) => {
                let goal = if touched { 1.0 } else { 0.22 + 0.12 * (time * 0.23).sin().max(0.0).powi(4) };
                *train = toward(*train, goal, step * if goal > *train { 7.0 } else { 0.8 });
                let flicker = if (time * 0.31).sin() > 0.93 && (time * 41.0).sin() > -0.1 { 0.45 } else { 1.0 };
                vec![("BM", vec![[*train, flicker, 0.0, 0.0]])]
            }
            Kind::Garage { light, hold, since } => {
                if touched { if *hold <= 0.0 { *since = 0.0; } *hold = 2.6; }
                *hold -= step;
                *since += step;
                // The lamps blink once before they stay on.
                let goal = match (*hold > 0.0, *since) { (false, _) => 0.0, (_, since) if since < 0.10 => 0.7, (_, since) if since < 0.18 => 0.1, _ => 1.0 };
                *light = toward(*light, goal, step * if goal > *light { 26.0 } else if *since < 0.3 { 40.0 } else { 2.2 });
                vec![("LP", vec![[*light, 0.0, 0.0, 0.0]])]
            }
        }
    }
}

/// The fish wander, keep off each other and come to a press.
fn swim(fish: &mut [Fish], time: f32, step: f32, touch: Option<&Touch>) {
    if step == 0.0 { return; }
    let places: Vec<(f32, f32)> = fish.iter().map(|one| (one.x, one.y)).collect();
    for (k, one) in fish.iter_mut().enumerate() {
        let turn = k as f32 * 2.4;
        let mut goal = ((time * 0.11 * (1.0 + one.kind) + turn).cos() * 0.66, (time * 0.137 * (1.0 + one.kind * 0.6) + k as f32 * 1.7).sin() * 0.38);
        let mut pace = 0.075 + 0.03 * one.kind;
        // One of them does not care.
        if let Some(touch) = touch.filter(|_| k != 6) { let away = 0.08 + 0.025 * k as f32; one.goal = (touch.x + turn.cos() * away, touch.y + turn.sin() * away); one.called = 2.2; }
        if one.called > 0.0 {
            one.called -= step;
            goal = one.goal;
            pace = 0.06 + ((goal.0 - one.x).hypot(goal.1 - one.y) * 1.1).min(0.42);
        }
        for (_, place) in places.iter().enumerate().filter(|(other, _)| *other != k) {
            let (x, y) = (one.x - place.0, one.y - place.1);
            let far = x.hypot(y).max(1e-4);
            if far < 0.2 { let push = 0.3 * (1.0 - far / 0.2) / far; goal.0 += x * push; goal.1 += y * push; }
        }
        let turn = (goal.1 - one.y).atan2(goal.0 - one.x) - one.angle;
        let turn = turn.sin().atan2(turn.cos()).clamp(-1.0, 1.0) * (1.1 + pace * 7.0);
        one.bend = toward(one.bend, turn, step * 3.2);
        one.angle += one.bend * step;
        one.speed = toward(one.speed, pace, step * 2.4);
        one.x += one.angle.cos() * one.speed * step;
        one.y += one.angle.sin() * one.speed * step;
        one.beat += step * (2.4 + one.speed * 26.0);
    }
}

/// The fireflies drift, and a press calls most of them to circle around it.
fn fly(flies: &mut [Fly], time: f32, step: f32, touch: Option<&Touch>) {
    // Short steps keep the pull from throwing them away.
    let parts = (step / 0.05).ceil();
    let step = if parts > 0.0 { step / parts } else { return };
    for _ in 0..parts as usize { for (k, one) in flies.iter_mut().enumerate() {
        let mut goal = ((time * (0.13 + 0.05 * one.depth) + one.phase).sin() * 0.72, -0.13 + 0.20 * (time * (0.21 + 0.07 * one.depth) + one.phase * 2.3).sin());
        if let Some(touch) = touch.filter(|_| k % 8 != 7) { one.goal = (touch.x, touch.y); one.called = 2.6; }
        let (mut pull, mut brake) = (0.35, 1.1);
        if one.called > 0.0 {
            one.called -= step;
            let angle = k as f32 * 2.4 + time * (1.3 + 0.5 * one.depth) * if k % 2 == 1 { 1.0 } else { -1.0 };
            let away = 0.06 + 0.10 * number(k + 80);
            goal = (one.goal.0 + angle.cos() * away, one.goal.1 + angle.sin() * away);
            (pull, brake) = (7.0, 3.4);
        }
        one.speed.0 += ((goal.0 - one.x) * pull - one.speed.0 * brake + ((time * 2.7 + one.phase * 5.0).sin() + (time * 4.1 + one.phase).sin()) * 0.09) * step;
        one.speed.1 += ((goal.1 - one.y) * pull - one.speed.1 * brake + ((time * 3.1 + one.phase * 4.0).cos() + (time * 4.7 + one.phase).sin()) * 0.09) * step;
        one.x += one.speed.0 * step;
        one.y += one.speed.1 * step;
    } }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOUCH: Touch = Touch { x: 0.3, y: 0.1, part: 0.4, age: 0.5 };

    #[test]
    fn everything_stays_near_the_picture_for_ten_minutes() {
        for scene in ["koi", "summer"] {
            let mut life = Life::new(scene);
            for index in 0..12_000 {
                let touches = if index % 400 < 20 { vec![TOUCH] } else { Vec::new() };
                let values = life.values(index as f32 * 0.1, index as f32 * 0.05, &touches);
                assert!(values[0].1.iter().all(|one| one[0].abs() < 1.4 && one[1].abs() < 1.1), "{scene} {index}: {:?}", values[0].1);
            }
        }
    }

    #[test]
    fn a_press_is_answered_and_forgotten() {
        let light = |scene: &str| {
            let mut life = Life::new(scene);
            let mut at = |from: usize, to: usize, touches: &[Touch]| (from..to).map(|index| life.values(index as f32 * 0.05, index as f32 * 0.05, touches)[0].1[0][0]).last().unwrap();
            (at(0, 100, &[]), at(100, 126, &[TOUCH]), at(126, 400, &[]))
        };
        for scene in ["station", "metro", "garage"] { let (before, during, after) = light(scene); assert!(during > 0.9 && before < 0.4 && after < 0.4, "{scene}: {before} {during} {after}"); }
        let mut ice = Life::new("ice");
        assert_eq!(ice.values(0.0, 5.0, &[TOUCH])[0].1[0][3], 0.5);
        assert!(ice.values(1.0, 6.0, &[Touch { age: 1.5, ..TOUCH }])[0].1[1] == [0.0; 4], "the same press melts one place");
        assert!(ice.values(2.0, 20.0, &[])[0].1[0] == [0.0; 4]);
    }

    #[test]
    fn the_wheels_mesh() {
        let mut life = Life::new("clock");
        let one = life.values(0.0, 0.0, &[])[0].1[0];
        let two = life.values(0.1, 0.1, &[])[0].1[0];
        // 80 teeth against 32, in the opposite direction.
        assert!(((two[1] - one[1]) / (two[0] - one[0]) + 2.5).abs() < 0.01);
    }
}
