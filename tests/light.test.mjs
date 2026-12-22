import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EFFECT, colorAt } from '../src/light.ts';

const hex = (rgb) => `#${rgb.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
const light = (effect, more = {}) => ({ effect, color: '#0000ff', color2: '#ff0080', reverse: false, brightness: 80, speed: 50, ...more });

test('colors match the lights of the modules', () => {
  // The Rust test `colors_match_the_preview` reads the same file.
  for (const { light: stored, x, seconds, position, rgb } of JSON.parse(readFileSync(new URL('./light-colors.json', import.meta.url)))) {
    assert.deepEqual(colorAt({ ...stored, color: hex(stored.color), color2: hex(stored.color2) }, x, seconds, position), rgb);
  }
});

test('a gradient starts with the left color on the left and flows in the chosen direction', () => {
  assert.deepEqual(colorAt(light(EFFECT.gradient), 0, 0), [0, 0, 255]);
  assert.deepEqual(colorAt(light(EFFECT.gradient), 1, 0), [255, 0, 128]);
  // Moving right, the element in the middle soon looks more like the left one.
  assert.ok(colorAt(light(EFFECT.gradient), 0.5, 1)[0] < colorAt(light(EFFECT.gradient), 0.5, 0)[0]);
  assert.ok(colorAt(light(EFFECT.gradient, { reverse: true }), 0.5, 1)[0] > colorAt(light(EFFECT.gradient), 0.5, 0)[0]);
});

test('a fader has its first color where its first LED turns on, the second at the top and a bright mix between them', () => {
  const at = (position) => colorAt(light(EFFECT.position, { color: '#ff0000', color2: '#00ff00' }), 0, 0, position);
  assert.deepEqual([at(0), at(0.25), at(0.625), at(1)], [[255, 0, 0], [255, 0, 0], [255, 255, 0], [0, 255, 0]]);
});

test('a knob is dark without a volume and mixes its colors with one', () => {
  const at = (level) => colorAt(light(EFFECT.level, { color: '#ff0000', color2: '#00ff00' }), 0, 0, level);
  assert.deepEqual([at(undefined), at(0), at(0.5), at(1)], [[0, 0, 0], [255, 0, 0], [255, 255, 0], [0, 255, 0]]);
});

test('speed changes every moving effect', () => {
  for (const effect of [EFFECT.gradient, EFFECT.rainbow, EFFECT.cycle, EFFECT.breathing, EFFECT.strobe, EFFECT.random]) {
    // How far the color travels in 30 seconds.
    const travel = (speed) => {
      let sum = 0;
      for (let step = 1; step < 600; step += 1) {
        const [now, before] = [step, step - 1].map((at) => colorAt(light(effect, { speed }), 0.3, at / 20));
        sum += now.reduce((total, part, index) => total + Math.abs(part - before[index]), 0);
      }
      return sum;
    };
    assert.ok(travel(100) > 2 * travel(50) && travel(50) > 1.5 * travel(0), `effect ${effect}`);
  }
});
