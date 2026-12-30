/**
 * Runs in the page before the application. It stands in for the native part, so nothing from this computer can get into a recording,
 * and for the clock, so every picture is taken at an exact moment.
 */
(() => {
  // ---------- clock ----------
  const RealDate = Date;
  const channel = new MessageChannel();
  const waiting = [];
  channel.port1.onmessage = () => waiting.shift()?.();
  const turn = () => new Promise((resolve) => { waiting.push(resolve); channel.port2.postMessage(0); });
  const started = new RealDate(window.__start ?? '2027-03-16T10:09:00').getTime();
  let now = 0;
  let count = 0;
  const timers = new Map();
  let frames = new Map();
  window.Date = class extends RealDate {
    constructor(...args) { if (args.length) super(...args); else super(started + now); }
    static now() { return started + now; }
  };
  performance.now = () => now;
  const add = (every) => (run, wait = 0, ...args) => { const id = ++count; timers.set(id, { at: now + Math.max(0, wait), every: every ? Math.max(1, wait) : 0, run: () => (typeof run === 'function' ? run(...args) : undefined) }); return id; };
  window.setTimeout = add(false);
  window.setInterval = add(true);
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (run) => { const id = ++count; frames.set(id, run); return id; };
  window.cancelAnimationFrame = (id) => { frames.delete(id); };
  const moving = new WeakSet();
  const animate = (by) => {
    for (const animation of document.getAnimations()) {
      if (!moving.has(animation)) { moving.add(animation); animation.pause(); animation.currentTime = 0; continue; }
      const end = animation.effect?.getComputedTiming().endTime ?? Infinity;
      const next = Number(animation.currentTime) + by * (animation.playbackRate || 1);
      if (next >= end) animation.finish(); else animation.currentTime = next;
    }
  };
  window.__step = async (by) => {
    const to = now + by;
    for (;;) {
      const [id, timer] = [...timers].filter(([, item]) => item.at <= to).sort((a, b) => a[1].at - b[1].at)[0] ?? [];
      if (!timer) break;
      now = Math.max(now, timer.at);
      if (timer.every) timer.at = now + timer.every; else timers.delete(id);
      timer.run();
      await turn();
    }
    now = to;
    const due = frames;
    frames = new Map();
    for (const run of due.values()) run(now);
    await turn(); await turn();
    animate(by);
    await turn();
  };

  /** Scenes are recorded in several tabs of one address, and each needs settings of its own. */
  const kept = new Map();
  Object.defineProperty(window, 'localStorage', { value: {
    getItem: (key) => kept.get(String(key)) ?? null, setItem: (key, value) => { kept.set(String(key), String(value)); }, removeItem: (key) => { kept.delete(String(key)); },
    clear: () => kept.clear(), key: (index) => [...kept.keys()][index] ?? null, get length() { return kept.size; },
  } });

  // ---------- native part ----------
  const callbacks = new Map();
  const listeners = new Map();
  // These events also tell which control has asked. The scenes give only the first part.
  const FROM_WINDOW = ['action-sheet', 'action-open-page', 'action-switch-profile'];
  window.__emit = (event, given) => {
    const payload = event === 'dial-guest' ? ['dial', given] : FROM_WINDOW.includes(event) ? [given, null] : given;
    for (const [id, item] of listeners) if (item.event === event) callbacks.get(item.handler)?.({ event, id, payload });
  };
  /** Answers of a scene by the name of the command: a value or a function of its arguments. */
  window.__answers = {};
  const MODULES = [['base', 'Base 4×6', 1, 1, 6, 4], ['roller', 'Dual Roller', 1, 1, 4, 1], ['keys', '15 IPS Buttons', 1, 2, 4, 3], ['knobs', '3 Knobs', 5, 1, 2, 2], ['dial', 'IPS Dial', 5, 3, 2, 2], ['faders', '5 Faders']];
  const statuses = () => MODULES.filter(([id]) => !(window.__without ?? ['faders']).includes(id)).map(([id, label, column, row, width, height]) => ({
    id, label, productId: 1, connected: true, supported: true, state: 'ready', detail: '', place: column && id !== 'base' ? { column, row, width, height, turn: 0 } : null,
  }));
  const NOTHING = { phase: 'off' };
  const ANSWERS = {
    load_data: () => ({ files: {}, broken: [] }), start_hardware_monitor: statuses, get_hardware_status: statuses,
    can_update: false, check_update: null, previous_version: null, windows_version: '10.0.26100', is_away: false, get_control_levels: {},
    get_obs_state: { phase: 'off', scene: null, scenes: [], inputs: [], record: null, stream: null, virtualCamera: null, replay: null, studio: null, preview: null, transition: null, transitions: [], collection: null, collections: [], profile: null, profiles: [], filters: [], special: [], hotkeys: [], monitors: [], stats: null, network: { dropped: 0, speed: 0 }, losing: false },
    get_home_state: { ...NOTHING, devices: {}, entities: [] }, get_home_entities: [],
    get_twitch_state: { phase: 'off', name: null, known: false, live: null, followers: null, modes: { followers: null, subscribers: null, emotes: null, slow: null, shield: null }, title: null, category: null },
    get_streamlabs_state: { phase: 'off', scene: null, scenes: [], inputs: [], record: null, stream: null, replay: null, studio: null }, list_cameras: ['Webcam'],
    get_spotify_state: { ...NOTHING, liked: null, device: null, upcoming: null },
    get_claude_state: { heard: {}, limits: { hours: null, week: null }, sessions: [], front: null, question: null },
    get_claude_setup: { found: true, on: true, answers: true, elsewhere: false, limits: true, otherLine: false, tools: false },
    get_other_setups: ['codex', 'gemini'].map((provider) => ({ provider, installed: true, onlyApplication: false, on: true, answers: true, elsewhere: false, signedIn: true })),
    get_startup: { background: false, autostart: false }, list_backups: [], create_backup: [], list_windows: [], list_tabs: () => window.__tabs, read_problems: { lines: [], crashed: false }, note_window_error: null, set_fader_threshold: null, list_games: () => window.__games(), get_game_cover: (asked) => window.__game_cover(asked), list_fonts: [], list_audio_programs: [], list_open_programs: [], list_installed_programs: [],
    has_obs_password: true, has_home_token: true, is_whatsapp_installed: true, count_screens: 1, list_sound_devices: { output: [], input: [] },
    get_song_cover: () => window.__cover, spotify_playlists: () => window.__playlists ?? [], get_spotify_cover: () => window.__cover, answer_claude: true, play_animation: true, claude_question_read: null,
    get_program_icon: () => new ArrayBuffer(0), get_site_icon: () => new ArrayBuffer(0), get_still: () => new ArrayBuffer(0), read_animation: () => new ArrayBuffer(0),
    read_feed: ({ address }) => window.__feeds(address),
    data_folder: '', log_folder: '', spotify_redirect: '',
  };
  window.isTauri = true;
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: (_event, id) => listeners.delete(id) };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: (run) => { const id = ++count; callbacks.set(id, run); return id; },
    unregisterCallback: (id) => callbacks.delete(id),
    invoke: async (command, args) => {
      if (command === 'plugin:event|listen') { const id = ++count; listeners.set(id, { event: args.event, handler: args.handler }); return id; }
      if (command === 'plugin:event|unlisten') { listeners.delete(args.eventId); return null; }
      const answer = command in window.__answers ? window.__answers[command] : ANSWERS[command];
      const value = typeof answer === 'function' ? await answer(args) : answer ?? null;
      return value && typeof value === 'object' && !(value instanceof ArrayBuffer) && !ArrayBuffer.isView(value) ? structuredClone(value) : value;
    },
  };
})();
