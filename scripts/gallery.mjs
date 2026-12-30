// Writes the files of the gallery from the lists below. Run it after changing them: node scripts/gallery.mjs
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { LIGHT_SWITCH } from '../src/moduleLights.ts';
import { SCENE_PLACES } from '../src/obs.ts';
import { CALL } from '../src/programProfiles.ts';
import { exportProfile, exportTheme, newProfile } from '../src/storage.ts';
import { READY_THEMES } from '../src/themes.ts';
import { setLanguage } from '../src/i18n.ts';

setLanguage('en');
const keys = (list) => Object.fromEntries(list.map((action, index) => [`button-${index + 1}`, action && { press: action }]).filter(([, action]) => action));
const SOUND = {
  dial: { turn: { type: 'volume', param: 'Cały system' }, press: { type: 'song' } },
  'knob-1': { turn: { type: 'volume', param: 'Aktywny program' } }, 'knob-2': { turn: { type: 'microphone' }, press: { type: 'mute', param: 'Przełącz' } }, 'knob-3': { turn: { type: 'brightness', param: 'Wszystkie ekrany' } },
  'fader-1': { turn: { type: 'volume', param: 'Cały system' } }, 'fader-2': { turn: { type: 'volume', param: 'Aktywny program' } }, 'fader-3': { turn: { type: 'otherVolume' } }, 'fader-4': { turn: { type: 'microphone' } }, 'fader-5': { turn: { type: 'brightness', param: 'Wszystkie ekrany' } },
  'roller-1': { turn: { type: 'scroll', param: 'W pionie' } }, 'roller-2': { turn: { type: 'turnDesktop' } },
};
const gauge = (metric) => ({ show: { type: 'gauge', metric } });

/** Nothing here has a caption of its own, so every name is in the language of the program that opens the file. */
const PROFILES = [
  { id: 'calls', theme: 'deep', name: { pl: 'Rozmowy', en: 'Calls' }, about: { pl: 'Mikrofon, mówienie po naciśnięciu, przerwa i okna. Włącza się, gdy zacznie się rozmowa.', en: 'Microphone, push to talk, a break and windows. Turns on when a call starts.' }, programs: [CALL],
    bindings: { ...SOUND, ...keys([{ type: 'mute', param: 'Przełącz' }, { type: 'mute', param: 'Mów, gdy trzymasz' }, { type: 'away' }, { type: 'screenshot', param: 'Wybrany fragment' }, { type: 'clips' }, { type: 'windows' }, { type: 'desktop', param: 'Pokaż pulpit' }, { type: 'play' }, { type: 'stopSounds' }, { type: 'timer', param: '30' }, { type: 'stopwatch' }, { type: 'moduleLight', param: LIGHT_SWITCH }, { type: 'autoProfiles', param: 'Przełącz' }, { type: 'nightMode', param: 'Przełącz' }, { type: 'lock' }]) } },
  { id: 'music', theme: 'neon', name: { pl: 'Muzyka', en: 'Music' }, about: { pl: 'Odtwarzanie, przewijanie utworu i głośność. Okładka jest na Dialu.', en: 'Playback, seeking and volume. The cover is on the dial.' },
    bindings: { ...SOUND, dial: { turn: { type: 'seek', param: '10 s' }, press: { type: 'song' } }, ...keys([{ type: 'previous' }, { type: 'play' }, { type: 'next' }, { type: 'shuffle' }, { type: 'repeat' }, { type: 'song' }, { type: 'stop' }, { type: 'stopSounds' }, { type: 'timer', param: '45' }]) } },
  { id: 'office', theme: 'forest', name: { pl: 'Praca biurowa', en: 'Office work' }, about: { pl: 'Kopiowanie, cofanie, schowek, okna i skupienie z Pomodoro.', en: 'Copying, undo, the clipboard, windows and focus with Pomodoro.' },
    bindings: { ...SOUND, 'knob-3': { turn: { type: 'zoom' } }, ...keys([{ type: 'copy' }, { type: 'paste' }, { type: 'clips' }, { type: 'undo' }, { type: 'redo', param: 'Ctrl + Y' }, { type: 'windows' }, { type: 'tabs' }, { type: 'desktop', param: 'Następny' }, { type: 'desktop', param: 'Pokaż pulpit' }, { type: 'screenshot', param: 'Wybrany fragment' }, { type: 'pomodoro', param: '25 5 15 4' }, { type: 'mute', param: 'Przełącz' }, { type: 'away' }, { type: 'play' }, { type: 'lock' }]) } },
  { id: 'obs', theme: 'ember', name: { pl: 'OBS Studio', en: 'OBS Studio' }, about: { pl: 'Nagrywanie, transmisja, powtórki i sceny. Wymaga integracji z OBS.', en: 'Recording, streaming, replays and scenes. Needs the OBS integration.' }, programs: ['obs64.exe'],
    bindings: { ...SOUND, dial: { turn: { type: 'obsScenes', param: SCENE_PLACES[0] }, press: { type: 'obsStats', param: 'Zgubione klatki' } }, ...keys([{ type: 'record', param: 'Przełącz' }, { type: 'recordPause' }, { type: 'stream', param: 'Przełącz' }, { type: 'replayBuffer', param: 'Przełącz' }, { type: 'replaySave' }, { type: 'virtualCamera', param: 'Przełącz' }, { type: 'obsStudio', param: 'Przełącz' }, { type: 'obsSplit' }, { type: 'obsChapter' }, { type: 'mute', param: 'Przełącz' }, { type: 'stopSounds' }, { type: 'play' }, { type: 'stopwatch' }, { type: 'windows' }, { type: 'away' }]) } },
  { id: 'learning', theme: 'gold', name: { pl: 'Nauka', en: 'Learning' }, about: { pl: 'Pomodoro, minutniki, notatki ze schowka i cisza.', en: 'Pomodoro, timers, notes from the clipboard and silence.' },
    bindings: { ...SOUND, ...keys([{ type: 'pomodoro', param: '25 5 15 4' }, { type: 'timer', param: '10' }, { type: 'stopwatch' }, { type: 'play' }, { type: 'next' }, { type: 'copy' }, { type: 'paste' }, { type: 'clips' }, { type: 'screenshot', param: 'Wybrany fragment' }, { type: 'tabs' }, { type: 'windows' }, { type: 'scrollUp' }, { type: 'scrollDown' }, { type: 'nightMode', param: 'Przełącz' }, { type: 'lock' }]) } },
  { id: 'monitor', theme: 'night', name: { pl: 'Stan komputera', en: 'Computer monitor' }, about: { pl: 'Procesor, karta graficzna, pamięć, dysk i sieć na przyciskach.', en: 'Processor, graphics card, memory, disk and network on the keys.' },
    bindings: { ...SOUND, ...keys([null, null, null, null, null, null, null, null, null, null, { type: 'windows' }, { type: 'desktop', param: 'Pokaż pulpit' }, { type: 'screenshot', param: 'Wybrany fragment' }, { type: 'nightMode', param: 'Przełącz' }, { type: 'lock' }]) },
    looks: Object.fromEntries(['cpu', 'gpu', 'ram', 'disk', 'cpuTemp', 'gpuTemp', 'download', 'upload'].map((metric, index) => [`button-${index + 1}`, gauge(metric)])) },
];

const flow = (color, color2) => Object.fromEntries(Object.entries(READY_THEMES.find(({ id }) => id === 'ember').lights).map(([id, light]) => [id, { ...light, color, color2 }]));
const themed = (id, name, keys, color, color2, light = [color, color2]) => {
  const base = READY_THEMES.find((theme) => theme.id === 'ember');
  return { id, theme: { ...base, id: `gallery-${id}`, name: name.en, keys: { round: true, ...keys }, background: { ...base.background, kind: 'gradient', color, color2 }, lights: flow(...light) }, name };
};
const THEMES = [
  { ...themed('mint', { pl: 'Mięta', en: 'Mint' }, { color: '#eafff6', textColor: '#eafff6' }, '#0d9488', '#0b2a2a', ['#00ffa0', '#0060ff']), about: { pl: 'Chłodna zieleń, jasne ikony.', en: 'Cool green with bright icons.' } },
  { ...themed('plum', { pl: 'Śliwka', en: 'Plum' }, { filled: true, color: '#ffe4f3', textColor: '#ffe4f3' }, '#86198f', '#1e1033', ['#ff00c0', '#6000ff']), about: { pl: 'Ciemny fiolet z różowym światłem.', en: 'Dark purple with a pink light.' } },
  { ...themed('graphite', { pl: 'Grafit', en: 'Graphite' }, { color: '#e5e7eb', textColor: '#9ca3af' }, '#1f2937', '#0b0d12', ['#ffffff', '#3060ff']), about: { pl: 'Spokojna szarość do pracy.', en: 'Calm grey for work.' } },
];

for (const folder of ['profiles', 'themes']) { rmSync(`gallery/${folder}`, { recursive: true, force: true }); mkdirSync(`gallery/${folder}`, { recursive: true }); }
const items = [];
for (const { id, name, about, theme, bindings, looks = {}, programs = [] } of PROFILES) {
  const profile = { ...newProfile(`gallery-${id}`, name.en), theme, bindings, looks, programs, createdAt: 0 };
  writeFileSync(`gallery/profiles/${id}.json`, `${exportProfile(profile, [], READY_THEMES)}\n`);
  items.push({ file: `profiles/${id}.json`, name, about });
}
for (const { id, name, about, theme } of THEMES) {
  writeFileSync(`gallery/themes/${id}.json`, `${exportTheme(theme)}\n`);
  items.push({ file: `themes/${id}.json`, name, about });
}
writeFileSync('gallery/index.json', `${JSON.stringify({ version: 1, items }, null, 2)}\n`);
console.log(`${items.length} entries`);
