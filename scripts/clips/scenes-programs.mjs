/** Functions of other programs, and what the modules do on their own. */
import { KEY, lines, meter, middle, scene, wide, win } from './desk.mjs';
import { on } from './play.mjs';

const [A, B, C, D] = KEY;
const clock = { looks: { dial: { show: { type: 'clock' } } } };
const cover = (s, name) => s.change(`show.querySelector('.cover').src=__samples.covers.${name}`);
const track = (more = '') => middle(`<img class="cover"><b data-title style="font-size:20px">Midnight City Lights</b><span class="soft" data-artist>Night Train</span>${more}`);

// ---------- OBS ----------
const OUTPUT = { active: false, paused: false, since: 0, elapsed: 0 };
const obs = (s, now = {}) => s.page.run(`__emit('obs-state',{...${JSON.stringify({ phase: 'connected', scene: 'Camera', scenes: [{ name: 'Camera', group: false, sources: [{ name: 'Chat', visible: true }] }, { name: 'Screen', group: false, sources: [] }], inputs: [{ name: 'Mic', muted: false, level: 60 }], record: OUTPUT, stream: OUTPUT, virtualCamera: false, replay: true, ...MORE, ...now })}})`);
const MORE = {
  studio: false, preview: null, transition: 'Fade', transitions: ['Cut', 'Fade'], collection: 'Podcast', collections: ['Podcast', 'Gaming'], profile: '1080p', profiles: ['1080p', '4K'],
  filters: [{ source: 'Camera', filters: [{ name: 'Blur', on: false }] }], special: [{ name: 'Intro', kind: 'media', playing: false }, { name: 'Title', kind: 'text', playing: false }, { name: 'Chat', kind: 'browser', playing: false }],
  hotkeys: ['Zoom in'], monitors: ['Monitor 2'], stats: { fps: 600, cpu: 42, free: 512, rendering: 0, encoding: 0 }, network: { dropped: 0, speed: 0 }, losing: false,
};
const running = (s, output) => s.page.run('Date.now()').then((since) => ({ [output]: { active: true, paused: false, since, elapsed: 0 } }));
const stage = `<div style="position:absolute;inset:0;background:#17161f"><div data-camera class="mid" style="inset:20px 20px 74px;background:linear-gradient(150deg,#3b5b8f,#6b4a8f);border-radius:8px;font-size:92px">🧑‍💻</div><div data-screen style="position:absolute;inset:20px 20px 74px;opacity:0">${win('inset:0', 'main.rs', '<code>fn main() {<br>&nbsp;&nbsp;println!("Hello");<br>}</code>', '#33304a', 'dark')}</div><div data-chat style="position:absolute;right:32px;top:34px;width:112px;padding:9px;border-radius:8px;background:#000a;font-size:13px;line-height:1.7">Mia: hi!<br>Leo: nice<br>Ada: 👏👏</div><div class="chip" data-text style="position:absolute;left:20px;bottom:22px">OBS Studio</div></div>`;
const pane = (name, at, more) => `<div data-${name} style="position:absolute;top:70px;width:174px;height:150px;${at};border-radius:8px;overflow:hidden;border:2px solid #45405c">${more}</div>`;
const pictures = (id) => `<div data-${id}-camera class="mid" style="inset:0;background:linear-gradient(150deg,#3b5b8f,#6b4a8f);font-size:58px">🧑‍💻</div><div data-${id}-screen class="mid" style="inset:0;background:#1d2b3f;font-size:58px;opacity:0">📊</div>`;
const studio = `<div style="position:absolute;inset:0;background:#17161f">${pane('left', 'left:14px', pictures('a'))}${pane('right', 'right:14px', pictures('b'))}<div style="position:absolute;left:14px;top:40px;font-size:14px" class="soft">Preview</div><div style="position:absolute;right:14px;top:40px;width:174px;font-size:14px" class="soft">Program</div><div class="chip" data-text style="position:absolute;left:20px;bottom:22px">Studio mode</div></div>`;
const red = '<span style="color:#ff5a63">●</span>';

// ---------- Streamlabs ----------
const OFF = { active: false, since: 0 };
const labs = (s, now = {}) => s.emit('streamlabs-state', { phase: 'connected', scene: 'Camera', scenes: [{ name: 'Camera', sources: [{ name: 'Chat', visible: true }] }, { name: 'Screen', sources: [] }], inputs: [{ name: 'Mic', muted: false, level: 60 }], record: OFF, stream: OFF, replay: false, studio: false, ...now });
const works = (s, output) => s.page.run('Date.now()').then((since) => ({ [output]: { active: true, since } }));

// ---------- Twitch ----------
const MODES = { followers: false, subscribers: false, emotes: false, slow: false, shield: false };
const twitch = async (s, now = {}) => s.emit('twitch-state', { phase: 'connected', name: 'nightowl', known: true, live: { viewers: 128, since: await s.page.run('Date.now()') - 5025000 }, followers: 2410, modes: MODES, title: 'Building a small robot', category: 'Makers & Crafting', ...now });
const talk = (...all) => all.map(([who, words]) => `<div data-line style="margin:9px 0"><b style="color:#b98cff">${who}</b> ${words}</div>`).join('');
const HELLO = [['mila', 'hello from the train!'], ['oskar_dev', 'that arm looks great'], ['June', 'what is it made of?']];
const channel = (more = '') => win('left:18px;top:24px;width:348px;height:330px', 'Twitch', `<div data-title style="font-weight:600">Building a small robot</div><div data-category style="color:#a9a4bd;margin-bottom:10px">Makers &amp; Crafting</div><div data-text>${talk(...HELLO)}</div>${more}`, '#33304a', 'dark');

// ---------- Home Assistant ----------
const home = (s, on_, level = 60) => s.emit('home-state', { phase: 'connected', devices: { 'light.desk': { state: on_ ? 'on' : 'off', name: 'Desk lamp', level: on_ ? level : 0 }, 'sensor.room': { state: '21.4', name: 'Bedroom', unit: '°C', class: 'temperature' }, 'binary_sensor.door': { state: 'off', name: 'Door', class: 'door' }, 'scene.evening': { state: 'on', name: 'Evening' } } });
const room = '<div data-room style="position:absolute;inset:0;background:linear-gradient(#2a2440,#191627);transition:background .2s"><div data-light style="position:absolute;left:50%;top:-20px;width:520px;height:420px;margin-left:-260px;background:radial-gradient(closest-side,#ffd98acc,#ffd98a00);opacity:0;transition:opacity .16s"></div><div class="mid" style="font-size:82px">🛋️</div><div style="position:absolute;left:50%;top:26px;margin-left:-26px;font-size:52px">💡</div></div>';
const light = (s, part) => s.change(`show.querySelector('[data-light]').style.opacity=${part}`);

// ---------- Spotify ----------
const spotify = (s, now = {}) => s.emit('spotify-state', { phase: 'connected', liked: false, device: { id: 'd1', name: 'Desk speakers', volume: 45 }, upcoming: { title: 'Slow Tide', artist: 'Harbour' }, playlist: null, ...now });
const LISTS = [['Night drive', 'sunset'], ['Calm sea', 'waves'], ['Focus', 'rings'], ['Morning', 'leaves']];
const START = "const bytes=(name)=>Uint8Array.from(atob(__samples.covers[name].split(',')[1]),(c)=>c.charCodeAt(0)).buffer;const LISTS=" + JSON.stringify(LISTS) + ";__playlists=LISTS.map(([name],i)=>({id:'list'+i,name,cover:'x'+i}));__answers.get_spotify_cover=({id})=>bytes(LISTS[Number(id.slice(4))][1]);";
const plays = async (s) => { await cover(s, 'sunset'); await spotify(s); await s.song({}); };

// ---------- Claude Code ----------
const claude = (s, states, more = {}) => s.page.run(`__emit('claude-state',{limits:{hours:{used:42,resets:Date.now()+7200000},week:{used:63,resets:Date.now()+2e8}},codex:{hours:null,week:null},sessions:${JSON.stringify(states)}.map(([project,state,tool],slot)=>({id:'s'+slot,slot,provider:'claude',project,state,tool:tool??null,since:Date.now()-42000,terminal:true})),front:'s0',question:${more.question ? `{...${JSON.stringify(more.question)},came:Date.now(),until:Date.now()+60000}` : 'null'}})`);
const terminal = (text) => win('left:18px;top:50px;width:348px;height:280px', 'Terminal', `<code data-text>${text}</code>`, '#33304a', 'dark');
const dot = '<span style="color:#e58a5f">●</span>';

// ---------- WhatsApp ----------
const chat = win('left:24px;top:30px;width:334px;height:320px', 'WhatsApp', '<div data-name style="font-weight:600;margin-bottom:12px">Chats</div><div data-text>' + [['Ada', 'Are we still on for six?'], ['Family', 'Photos from Sunday'], ['Leo', 'Thanks!']].map(([who, words]) => `<div style="padding:10px 0;border-top:1px solid #dcdee6"><b>${who}</b><br><span style="color:#777b88">${words}</span></div>`).join('') + '</div>', '#1f9d6b');
const bubble = (words, mine) => `<div style="margin:8px 0;text-align:${mine ? 'right' : 'left'}"><span style="display:inline-block;padding:7px 13px;border-radius:12px;background:${mine ? '#cdeedd' : '#e3e5ec'}">${words}</span></div>`;

export const programs = {
  'obs-record': scene(['record', 'recordPause', 'stream'], { actions: [on('record'), on('recordPause'), on('stream')], screen: stage },
    async (s) => {
      await s.press(A, async () => { await obs(s, await running(s, 'record')); await s.html('[data-text]', `${red} Recording`); }); await s.seconds(3);
      await s.press(B, async () => { await obs(s, { record: { active: true, paused: true, since: 0, elapsed: 3000 } }); await s.text('[data-text]', 'Paused'); }); await s.wait(900);
      await s.press(C, async () => { await obs(s, { record: { active: true, paused: true, since: 0, elapsed: 3000 }, ...await running(s, 'stream') }); await s.html('[data-text]', `${red} Live`); }); await s.seconds(1);
    }, { before: obs }),
  'obs-scene': scene(['scene', 'sourceVisibility'], { actions: [on('scene', 'Camera', 'Camera'), on('scene', 'Screen', 'Screen'), on('sourceVisibility', 'Camera\nChat', 'Chat')], screen: stage },
    async (s) => {
      await s.press(B, async () => { await obs(s, { scene: 'Screen' }); await s.into('[data-screen]', 'none'); await s.out('[data-chat]'); }); await s.wait(900);
      await s.press(A, async () => { await obs(s); await s.out('[data-screen]'); await s.into('[data-chat]', 'none'); }); await s.wait(800);
      await s.press(C, async () => { await obs(s, { scenes: [{ name: 'Camera', group: false, sources: [{ name: 'Chat', visible: false }] }, { name: 'Screen', group: false, sources: [] }] }); await s.out('[data-chat]'); }); await s.wait(700);
    }, { before: obs }),
  'obs-replay': scene(['replayBuffer', 'replaySave', 'virtualCamera'], { actions: [on('replayBuffer'), on('replaySave'), on('virtualCamera')], screen: stage },
    async (s) => {
      await s.press(A, async () => { await obs(s, { replay: true }); await s.text('[data-text]', 'Replay buffer on'); }); await s.wait(900);
      await s.press(B, () => s.html('[data-text]', '<span class="ok">✓ Last 30 seconds saved</span>')); await s.wait(1000);
      await s.press(C, async () => { await obs(s, { replay: true, virtualCamera: true }); await s.text('[data-text]', 'Virtual camera on'); }); await s.wait(700);
    }, { before: (s) => obs(s, { replay: false }) }),
  'obs-studio': scene(['obsStudio', 'obsPreview', 'obsTransition'], { actions: [on('obsStudio'), on('obsPreview', 'Screen', 'Screen'), on('obsTransition', 'Fade', 'Fade')], screen: studio },
    async (s) => {
      await s.press(A, async () => { await obs(s, { studio: true, preview: 'Camera' }); await s.text('[data-text]', 'Studio mode on'); }); await s.wait(800);
      await s.press(B, async () => { await obs(s, { studio: true, preview: 'Screen' }); await s.into('[data-a-screen]', 'none'); await s.text('[data-text]', 'Next: Screen'); }); await s.wait(900);
      await s.press(C, async () => { await obs(s, { studio: true, preview: 'Camera', scene: 'Screen' }); await s.into('[data-b-screen]', 'none'); await s.out('[data-a-screen]'); await s.html('[data-text]', `${red} Screen is on air`); }); await s.wait(1000);
    }, { before: obs }),
  'obs-scenes': scene(['obsScenes'], { knob: { turn: { type: 'obsScenes', param: 'Na wizji' } }, more: clock, screen: stage },
    async (s) => {
      await s.turn('knob-1', 2, async () => { await obs(s, { scene: 'Screen' }); }); await s.into('[data-screen]', 'none'); await s.out('[data-chat]'); await s.text('[data-text]', 'Scene: Screen'); await s.wait(1000);
      await s.turn('knob-1', -2, async () => { await obs(s); }); await s.out('[data-screen]'); await s.into('[data-chat]', 'none'); await s.text('[data-text]', 'Scene: Camera'); await s.wait(900);
    }, { before: obs }),
  'obs-filter': scene(['obsFilter', 'obsText', 'obsMedia'], { actions: [on('obsFilter', 'Camera\nBlur', 'Blur'), on('obsText', 'Title\nBack in 5 min', 'Break'), on('obsMedia', 'Intro', 'Intro')], screen: stage },
    async (s) => {
      await s.press(A, async () => { await obs(s, { filters: [{ source: 'Camera', filters: [{ name: 'Blur', on: true }] }] }); await s.change("show.querySelector('[data-camera]').style.filter='blur(7px)'"); }); await s.wait(1000);
      await s.press(B, () => s.html('[data-text]', '<b>Back in 5 min</b>')); await s.wait(1000);
      await s.press(C, async () => { await obs(s, { filters: [{ source: 'Camera', filters: [{ name: 'Blur', on: true }] }], special: [{ name: 'Intro', kind: 'media', playing: true }, { name: 'Title', kind: 'text', playing: false }] }); await s.html('[data-text]', '▶ Intro.mp4'); }); await s.wait(900);
    }, { before: obs }),
  'obs-save': scene(['obsScreenshot', 'obsSplit', 'obsChapter'], { actions: [on('obsScreenshot'), on('obsSplit'), on('obsChapter')], screen: stage },
    async (s) => {
      await s.press(A, () => s.html('[data-text]', '<span class="ok">✓ Picture saved</span>')); await s.wait(1000);
      await s.press(B, () => s.html('[data-text]', `${red} Recording: part 2`)); await s.wait(1000);
      await s.press(C, () => s.html('[data-text]', '🔖 Chapter added')); await s.wait(1000);
    }, { before: async (s) => obs(s, await running(s, 'record')) }),
  'obs-sets': scene(['obsCollection', 'obsProfile', 'obsHotkey'], { actions: [on('obsCollection', 'Gaming', 'Gaming'), on('obsProfile', '4K', '4K'), on('obsHotkey', 'Zoom in', 'Zoom in')], screen: stage },
    async (s) => {
      await s.press(A, async () => { await obs(s, { collection: 'Gaming' }); await s.html('[data-camera]', '🎮'); await s.text('[data-text]', 'Scenes: Gaming'); }); await s.wait(900);
      await s.press(B, async () => { await obs(s, { collection: 'Gaming', profile: '4K' }); await s.text('[data-text]', 'Profile: 4K'); }); await s.wait(900);
      await s.press(C, async () => { await s.change("show.querySelector('[data-camera]').style.fontSize='170px'"); await s.text('[data-text]', 'Hotkey: Zoom in'); }); await s.wait(900);
    }, { before: obs }),
  'obs-stats': scene(['obsStats', 'obsRefresh', 'obsProjector'], { actions: [on('obsStats', 'Zgubione klatki'), on('obsRefresh', 'Chat', 'Chat'), on('obsProjector', 'Program\nMonitor 2', 'Monitor 2')], screen: stage },
    async (s) => {
      const live = await running(s, 'stream');
      for (const dropped of [4, 11, 19]) { await obs(s, { ...live, losing: true, network: { dropped, speed: 5800 } }); await s.html('[data-text]', `${red} Live, frames are lost`); await s.wait(420); }
      await s.press(B, async () => { await obs(s, { ...live, network: { dropped: 19, speed: 5800 } }); await s.out('[data-chat]'); await s.into('[data-chat]', 'none'); await s.text('[data-text]', 'Chat loaded again'); }); await s.wait(900);
      await s.press(C, () => s.text('[data-text]', 'Full screen on monitor 2')); await s.wait(1000);
    }, { before: async (s) => obs(s, await running(s, 'stream')) }),
  'obs-sound': scene(['obsMute', 'obsVolume'], { knob: { turn: { type: 'obsVolume', param: 'Mic' }, press: { type: 'obsMute', param: 'Mic' } }, more: clock, screen: middle(meter('Mic', 0.6) + meter('Music', 0.35) + '<span class="chip" data-text>OBS mixer</span>') },
    async (s) => {
      const to = async (level, muted = false) => { await obs(s, { inputs: [{ name: 'Mic', muted, level }] }); await s.levels({ 'knob-1': level }); await s.level('Mic', muted ? 0 : level / 100); };
      await s.turn('knob-1', 9, (i) => to(60 + i * 3)); await s.wait(400); await s.turn('knob-1', -7, (i) => to(87 + i * 3)); await s.wait(300);
      await s.press('knob-1', () => to(66, true)); await s.wait(900); await s.press('knob-1', () => to(66)); await s.wait(300);
    }, { before: async (s) => { await obs(s); await s.levels({ 'knob-1': 60 }); } }),

  'twitch-live': scene(['twitchViewers', 'twitchTitle'], { actions: [on('twitchViewers', 'Widzowie'), on('twitchViewers', 'Czas transmisji'), on('twitchViewers', 'Obserwujący'), on('twitchTitle', 'Questions and answers\nJust Chatting', 'Q&A')], screen: channel() },
    async (s) => {
      for (const viewers of [131, 140, 152]) { await twitch(s, { live: { viewers, since: await s.page.run('Date.now()') - 5027000 } }); await s.wait(500); }
      await s.press(D, async () => { await twitch(s, { live: { viewers: 157, since: await s.page.run('Date.now()') - 5030000 }, title: 'Questions and answers', category: 'Just Chatting' }); await s.text('[data-title]', 'Questions and answers'); await s.text('[data-category]', 'Just Chatting'); }); await s.wait(1400);
    }, { before: twitch }),
  'twitch-chat': scene(['twitchChat', 'twitchMode', 'twitchClear'], { actions: [on('twitchChat', 'Back in a moment!', 'Break'), on('twitchMode', 'Tylko emotki', 'Emotes'), on('twitchMode', 'Tarcza', 'Shield'), on('twitchClear')], screen: channel() },
    async (s) => {
      await s.press(A, () => s.html('[data-text]', talk(...HELLO.slice(1), ['nightowl', 'Back in a moment!']))); await s.wait(1000);
      await s.press(B, async () => { await twitch(s, { modes: { ...MODES, emotes: true } }); await s.html('[data-text]', talk(...HELLO.slice(2), ['nightowl', 'Back in a moment!'], ['mila', '👋 👋 👋'])); }); await s.wait(1000);
      await s.press(D, () => s.html('[data-text]', '<div style="margin:60px 0;text-align:center;color:#a9a4bd">The chat is clear</div>')); await s.wait(900);
    }, { before: twitch }),
  'twitch-moment': scene(['twitchMarker', 'twitchClip', 'twitchAd'], { actions: [on('twitchMarker', 'Good play', 'Marker'), on('twitchClip', 'Wyślij link na czat', 'Clip'), on('twitchAd', '60 s')], screen: channel('<div style="position:absolute;left:14px;right:14px;bottom:20px;height:6px;border-radius:3px;background:#45405c"><i data-bar style="position:absolute;inset:0 30% 0 0;border-radius:3px;background:#a970ff"></i><i data-mark style="position:absolute;left:69%;top:-7px;width:4px;height:20px;background:#ffd166;opacity:0"></i></div>') },
    async (s) => {
      await s.press(A, () => s.into('[data-mark]', 'none')); await s.wait(1000);
      await s.press(B, () => s.html('[data-text]', talk(...HELLO.slice(1), ['nightowl', '🎬 New clip: twitch.tv/clip/…']))); await s.wait(1100);
      await s.press(C, () => s.html('[data-text]', '<div style="margin:44px 0;text-align:center;font-size:20px">Ad · 60 s</div>')); await s.wait(900);
    }, { before: twitch }),

  'labs-stream': scene(['streamlabsStream', 'streamlabsRecord', 'streamlabsReplay', 'streamlabsReplaySave'], { actions: [on('streamlabsStream'), on('streamlabsRecord'), on('streamlabsReplay'), on('streamlabsReplaySave')], screen: stage },
    async (s) => {
      const live = await works(s, 'stream');
      await s.press(A, async () => { await labs(s, live); await s.html('[data-text]', `${red} Live`); }); await s.seconds(2);
      const both = { ...live, ...await works(s, 'record') };
      await s.press(B, async () => { await labs(s, both); await s.html('[data-text]', `${red} Live and recording`); }); await s.seconds(1);
      await s.press(C, async () => { await labs(s, { ...both, replay: true }); await s.text('[data-text]', 'Replay buffer on'); }); await s.wait(700);
      await s.press(D, () => s.html('[data-text]', '<span class="ok">✓ Replay saved</span>')); await s.wait(800);
    }, { before: labs }),
  'labs-scene': scene(['streamlabsScene', 'streamlabsSource', 'streamlabsStudio', 'streamlabsTransition'], { actions: [on('streamlabsScene', 'Camera', 'Camera'), on('streamlabsScene', 'Screen', 'Screen'), on('streamlabsSource', 'Camera\nChat', 'Chat'), on('streamlabsStudio'), on('streamlabsTransition')], screen: stage },
    async (s) => {
      await s.press(B, async () => { await labs(s, { scene: 'Screen' }); await s.into('[data-screen]', 'none'); await s.out('[data-chat]'); }); await s.wait(800);
      await s.press(A, async () => { await labs(s); await s.out('[data-screen]'); await s.into('[data-chat]', 'none'); }); await s.wait(700);
      await s.press(C, async () => { await labs(s, { scenes: [{ name: 'Camera', sources: [{ name: 'Chat', visible: false }] }, { name: 'Screen', sources: [] }] }); await s.out('[data-chat]'); }); await s.wait(700);
      await s.press(D, async () => { await labs(s, { studio: true }); await s.text('[data-text]', 'Studio mode on'); }); await s.wait(800);
    }, { before: labs }),
  'labs-sound': scene(['streamlabsMute', 'streamlabsVolume'], { knob: { turn: { type: 'streamlabsVolume', param: 'Mic' }, press: { type: 'streamlabsMute', param: 'Mic' } }, more: clock, screen: middle(meter('Mic', 0.6) + meter('Music', 0.35) + '<span class="chip" data-text>Streamlabs mixer</span>') },
    async (s) => {
      const to = async (level, muted = false) => { await labs(s, { inputs: [{ name: 'Mic', muted, level }] }); await s.levels({ 'knob-1': level }); await s.level('Mic', muted ? 0 : level / 100); };
      await s.turn('knob-1', 9, (i) => to(60 + i * 3)); await s.wait(400); await s.turn('knob-1', -7, (i) => to(87 + i * 3)); await s.wait(300);
      await s.press('knob-1', () => to(66, true)); await s.wait(900); await s.press('knob-1', () => to(66)); await s.wait(300);
    }, { before: async (s) => { await labs(s); await s.levels({ 'knob-1': 60 }); } }),

  'home-switch': scene(['haSwitch', 'haRun', 'haShow', 'haService'], { actions: [on('haSwitch', 'light.desk\nPrzełącz', 'Lamp'), on('haRun', 'scene.evening', 'Evening'), on('haShow', 'sensor.room', 'Bedroom'), on('haShow', 'binary_sensor.door', 'Door')], screen: room },
    async (s) => {
      await s.press(A, async () => { await home(s, true); await light(s, 1); }); await s.wait(1000); await s.press(A, async () => { await home(s, false); await light(s, 0); }); await s.wait(700);
      await s.press(B, async () => { await home(s, true, 30); await light(s, 0.5); await s.change("show.querySelector('[data-room]').style.background='linear-gradient(#5a2c4a,#241a35)'"); }); await s.wait(900);
    }, { before: (s) => home(s, false) }),
  'home-level': scene(['haLevel'], { dial: { turn: { type: 'haLevel', param: 'light.desk' } }, screen: room },
    async (s) => { const to = async (level) => { await home(s, true, level); await s.levels({ dial: level }); await light(s, level / 100); }; await s.turn('dial', 14, (i) => to(30 + i * 5)); await s.wait(300); await s.turn('dial', -11, (i) => to(100 + i * 5)); await s.wait(300); },
    { before: async (s) => { await home(s, true, 30); await s.levels({ dial: 30 }); await light(s, 0.3); } }),

  'spotify-like': scene(['spotifyLike', 'spotifyAdd', 'spotifyRemove', 'spotifyQueue'], { actions: [on('spotifyLike'), on('spotifyQueue'), on('spotifyAdd', 'list0\nNight drive', 'Add'), on('spotifyRemove')], prepare: START, screen: track('<span class="chip" data-text>♡</span>') },
    async (s) => {
      await s.press(A, async () => { await spotify(s, { liked: true }); await s.html('[data-text]', '<span style="color:#ff5d8f">♥ Liked</span>'); }); await s.wait(900);
      await s.press(C, () => s.html('[data-text]', '<span class="ok">✓ Added to Night drive</span>')); await s.wait(900);
      await s.press(B, async () => { await s.song({ title: 'Slow Tide', artist: 'Harbour', time: [0, 201] }); await spotify(s, { upcoming: { title: 'Golden Hour', artist: 'Paper Lanterns' } }); await s.text('[data-title]', 'Slow Tide'); await s.text('[data-artist]', 'Harbour'); await s.text('[data-text]', '♡'); await cover(s, 'waves'); }); await s.wait(900);
    }, { before: plays }),
  'spotify-playlist': scene(['spotifyPlay', 'spotifyDevice'], { actions: [0, 1, 2, 3].map((i) => on('spotifyPlay', `list${i}`, LISTS[i][0])).concat(on('spotifyDevice', '', 'Device')), prepare: START, screen: track('<span class="chip" data-text>Night drive</span>') },
    async (s) => {
      const start = (i, title, artist) => async () => { await spotify(s, { playlist: `list${i}` }); await s.text('[data-title]', title); await s.text('[data-artist]', artist); await s.text('[data-text]', LISTS[i][0]); await cover(s, LISTS[i][1]); await s.into('.cover', 'scale(.92)'); };
      await s.press(B, start(1, 'Slow Tide', 'Harbour')); await s.wait(1000); await s.press(D, start(3, 'First Leaves', 'Oak & Ash')); await s.wait(1000);
    }, { before: async (s) => { await plays(s); await spotify(s, { playlist: 'list0' }); await s.pass(500); await s.pass(500); } }),
  'spotify-pick': scene(['spotifyPick', 'spotifyBrowse', 'spotifyVolume'], { dial: { press: { type: 'spotifyPick' }, turn: { type: 'spotifyBrowse' } }, more: { looks: { dial: { show: { type: 'song' } } } }, prepare: START, screen: track('<span class="chip" data-text>Night drive</span>') },
    async (s) => {
      await s.press('dial', () => s.emit('action-playlists', { by: null, to: null })); await s.wait(1000);
      for (let i = 0; i < 2; i++) { await s.turn('dial', 1, () => s.emit('dial-guest', { type: 'turn', steps: 1 })); await s.wait(900); }
      await s.press('dial', async () => { await s.emit('dial-guest', { type: 'down' }); await s.emit('dial-guest', { type: 'up' }); await spotify(s, { playlist: 'list2' }); await s.page.run("__cover=__answers.get_spotify_cover({id:'list2'})"); await s.song({ title: 'Golden Hour', artist: 'Paper Lanterns', cover: 90, time: [0, 190] }); await s.text('[data-title]', 'Golden Hour'); await s.text('[data-artist]', 'Paper Lanterns'); await s.text('[data-text]', 'Focus'); await cover(s, 'rings'); }); await s.wait(1100);
    }, { before: async (s) => { await plays(s); await spotify(s, { playlist: 'list0' }); } }),

  'claude-sessions': scene(['claudeSession', 'claudeBrowse', 'claudeLimit'], { actions: [on('claudeSession', 'Pierwsza'), on('claudeSession', 'Druga'), on('claudeSession', 'Trzecia'), on('claudeLimit', 'Pięć godzin'), null, on('claudeLimit', 'Tydzień')], screen: terminal(`&gt; add a dark theme<br>${dot} Reading 12 files…`) },
    async (s) => {
      await claude(s, [['web-shop', 'working', 'Edit'], ['blog', 'asks', 'Bash'], ['notes', 'ready']]); await s.wait(1000);
      await s.press(B, () => s.html('[data-text]', `&gt; publish the post<br>${dot} May I run <u>npm test</u>?`)); await s.wait(1200);
      await claude(s, [['web-shop', 'done'], ['blog', 'working', 'Bash'], ['notes', 'ready']]); await s.wait(1000);
    }, { before: (s) => claude(s, [['web-shop', 'working', 'Read'], ['blog', 'working', 'Bash'], ['notes', 'ready']]) }),
  'claude-answer': scene(['claudeAnswer'], { actions: [on('claudeAnswer', 'Pierwsza'), on('claudeAnswer', 'Druga'), on('claudeAnswer', 'Trzecia'), on('claudeAnswer', 'W oknie Claude')], screen: terminal(`&gt; add a shop to the site<br>${dot} Which database should<br>&nbsp;&nbsp;the shop use?`) },
    async (s) => { await s.press(B, async () => { await claude(s, [['web-shop', 'working', 'Write']]); await s.html('[data-text]', `&gt; add a shop to the site<br>${dot} Which database should<br>&nbsp;&nbsp;the shop use?<br><span class="ok">✓ SQLite</span><br>${dot} Writing the tables…`); }); await s.wait(1400); },
    { first: 1500, before: (s) => claude(s, [['web-shop', 'asks']], { question: { id: 7, session: 's0', project: 'web-shop', kind: 'choice', text: 'Which database should the shop use?', options: ['PostgreSQL', 'SQLite', 'MySQL'] } }) }),
  'claude-prompt': scene(['claudePrompt', 'claudePick', 'claudeStop', 'claudeNew'], { actions: [on('claudePrompt', 'Pierwsza\nRun the tests and fix what fails', 'Tests'), on('claudePrompt', 'Pierwsza\nWrite the changelog', 'Changelog'), on('claudeStop', 'Pracująca'), on('claudeNew', 'D:\\Projects\\blog', 'New')], screen: terminal('&gt; <span data-typed></span><div data-more></div>') },
    async (s) => {
      await s.press(A, () => claude(s, [['web-shop', 'working', 'Bash']])); await s.write('[data-typed]', 'Run the tests and fix what fails', 40); await s.html('[data-more]', `${dot} Running npm test…`); await s.wait(1100);
      await s.press(C, async () => { await claude(s, [['web-shop', 'ready']]); await s.html('[data-more]', `${dot} Running npm test…<br>&nbsp;&nbsp;Interrupted`); }); await s.wait(700);
    }, { before: (s) => claude(s, [['web-shop', 'ready']]) }),

  assistant: scene(['assistant', 'assistantPick'], { actions: [on('assistant'), on('assistant', 'Claude'), on('assistant', 'ChatGPT'), on('assistant', 'Gemini')], dial: { turn: { type: 'assistantPick' } }, screen: win('left:18px;top:50px;width:348px;height:280px', 'MasterHUB X', '<b data-name>Claude</b><div class="soft" data-text>What should the modules do?</div>') },
    async (s) => {
      for (const name of ['ChatGPT', 'Gemini']) { await s.turn('dial', 1, async () => { await s.emit('action-assistant', { provider: null, by: 1, to: null }); await s.text('[data-name]', name); }); await s.wait(900); }
      await s.press(A, async () => { await s.html('[data-text]', '<span data-typed></span>'); }); await s.write('[data-typed]', 'Put music on the free keys', 40); await s.wait(1000);
    }),

  whatsapp: scene(['whatsappUnread', 'whatsappChat', 'whatsappKeys'], { actions: [on('whatsappUnread'), on('whatsappChat', '48000000000', 'Ada'), on('whatsappKeys', 'Szukaj'), on('whatsappKeys', 'Wycisz czat')], screen: chat },
    async (s) => { await s.computer({ unread: 3 }); await s.wait(900); await s.press(B, async () => { await s.computer({ unread: 0 }); await s.text('[data-name]', 'Ada'); await s.html('[data-text]', bubble('Are we still on for six?')); await s.into('[data-text]'); }); await s.wait(500); await s.html('[data-text]', bubble('Are we still on for six?') + bubble('Yes, see you there!', true)); await s.wait(1000); },
    { before: (s) => s.computer({ unread: 2 }) }),

  // ---------- on their own ----------
  call: scene([], { dial: { turn: { type: 'volume' } }, more: clock, settings: { help: { call: true } }, screen: `<div style="position:absolute;inset:18px;display:grid;grid-template-columns:1fr 1fr;gap:10px;opacity:0" data-in>${[['AK', '#4f63d8'], ['JM', '#b04a78'], ['TS', '#2f8a68'], ['You', '#8a6a2f']].map(([name, color]) => `<div style="background:${color};border-radius:12px;display:grid;place-content:center;font-size:24px;font-weight:600">${name}</div>`).join('')}</div><div class="chip" data-text style="position:absolute;left:0;right:0;margin:auto;width:max-content;bottom:32px;background:#000b;opacity:0" data-in>Microphone on</div>` },
    async (s) => {
      const call = { call: 'teams.exe', callName: 'Teams' };
      await s.into('[data-in]', 'scale(.94)'); await s.computer(call); await s.wait(1200);
      for (const off of [true, false]) { await s.press('dial', async () => { await s.computer({ ...call, microphoneMuted: off }); await s.text('[data-text]', off ? 'Microphone muted' : 'Microphone on'); }); await s.wait(950); }
      await s.out('[data-in]'); await s.computer(); await s.wait(300);
    }, { before: (s) => s.computer() }),
  'dial-screenshot': scene([], { dial: { turn: { type: 'volume' } }, more: clock, settings: { help: { screenshot: true } }, prepare: '__answers.take_screenshot=()=>__cover', screen: win('left:24px;top:36px;width:334px;height:310px', 'Chat', bubble('Can you show me?') + '<div style="text-align:right"><img data-in style="width:170px;border-radius:10px"></div>', '#7a55e8') },
    async (s) => { await s.emit('screenshot', true); await s.wait(1500); await s.press('dial', async () => { await s.emit('dial-guest', { type: 'down' }); await s.emit('dial-guest', { type: 'up' }); await s.into('[data-in]', 'scale(.8)'); }); await s.wait(900); },
    { before: (s) => s.change("show.querySelector('[data-in]').src=__samples.covers.sunset") }),
  'dial-song': scene([], { dial: { turn: { type: 'volume' } }, more: clock, settings: { help: { song: true } }, prepare: "__cover=Uint8Array.from(atob(__samples.covers.waves.split(',')[1]),(c)=>c.charCodeAt(0)).buffer", screen: track() },
    async (s) => { await s.song({ title: 'Slow Tide', artist: 'Harbour', cover: 80, time: [0, 201] }); await s.text('[data-title]', 'Slow Tide'); await s.text('[data-artist]', 'Harbour'); await cover(s, 'waves'); await s.into('.cover', 'scale(.92)'); await s.wait(3200); },
    { before: (s) => cover(s, 'sunset') }),
  hold: wide([], { actions: { 'button-5': on('muteProgram', 'music.exe', 'Music'), 'button-4': on('muteProgram', 'game.exe', 'Game'), 'button-1': on('copy'), 'button-2': on('paste'), 'button-3': on('play'), dial: { turn: { type: 'volume' } } } },
    async (s) => {
      let level = 40;
      const by = (step) => async () => { level += step; await s.levels({ 'dial-lent': level }); };
      await s.down('button-5'); await s.emit('dial-lends', { type: 'appVolume', param: 'music.exe' }); await by(0)(); await s.wait(500);
      await s.turn('dial', 13, by(3)); await s.wait(300); await s.turn('dial', -6, by(-3)); await s.wait(400);
      await s.emit('dial-lends', null); await s.up('button-5'); await s.wait(300);
    }),
  'claude-question': scene([], { dial: { turn: { type: 'volume' } }, more: clock, settings: { help: { claude: true } }, screen: terminal(`&gt; add a shop to the site<br>${dot} Reading 12 files…`) },
    async (s) => {
      await claude(s, [['web-shop', 'asks']], { question: { id: 7, session: 's0', project: 'web-shop', kind: 'choice', text: 'Which database should the shop use?', options: ['PostgreSQL', 'SQLite', 'MySQL'] } });
      await s.html('[data-text]', `&gt; add a shop to the site<br>${dot} Which database should<br>&nbsp;&nbsp;the shop use?`); await s.wait(1300);
      await s.turn('dial', 1, () => s.emit('dial-guest', { type: 'turn', steps: 1 })); await s.wait(900);
      await s.press('dial', async () => { await claude(s, [['web-shop', 'working', 'Write']]); await s.html('[data-text]', `&gt; add a shop to the site<br>${dot} Which database should<br>&nbsp;&nbsp;the shop use?<br><span class="ok">✓ SQLite</span><br>${dot} Writing the tables…`); }); await s.wait(1000);
    }, { before: (s) => claude(s, [['web-shop', 'working', 'Read']]) }),
};
