/** Drawn things for the recordings: windows of programs that do not exist, a cover and playlists. Runs in the page after `fake.js`. */
(() => {
  const draw = (width, height, paint) => { const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; paint(canvas.getContext('2d')); return canvas.toDataURL('image/jpeg', 0.92); };
  const bytes = (address) => Uint8Array.from(atob(address.split(',')[1]), (letter) => letter.charCodeAt(0)).buffer;
  const shade = (g, width, height, ...colors) => { const made = g.createLinearGradient(0, 0, width, height); colors.forEach((color, index) => made.addColorStop(index / (colors.length - 1), color)); return made; };
  const frame = (bar, paper, paint) => draw(288, 288, (g) => {
    g.fillStyle = paper; g.fillRect(0, 0, 288, 288); paint(g);
    g.fillStyle = bar; g.fillRect(0, 0, 288, 34);
    g.fillStyle = '#ffffffcc'; for (const x of [226, 248, 270]) { g.beginPath(); g.arc(x, 17, 6, 0, 7); g.fill(); }
  });
  const lines = (g, x, y, n, width, color) => { g.fillStyle = color; for (let i = 0; i < n; i++) g.fillRect(x, y + i * 24, width - (i % 3) * 34, 9); };
  const dot = (g, x, y, r, color) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const cover = (paint) => draw(400, 400, paint);
  const windows = [
    ['1', 'browser.exe', 'Trip ideas', frame('#4f7cff', '#f4f5f8', (g) => { g.fillStyle = shade(g, 0, 170, '#7cc7ff', '#dff3ff'); g.fillRect(16, 48, 256, 110); g.fillStyle = '#3f9d6a'; g.beginPath(); g.moveTo(16, 158); g.lineTo(96, 84); g.lineTo(160, 140); g.lineTo(206, 100); g.lineTo(272, 158); g.fill(); lines(g, 16, 176, 4, 250, '#b9bfcc'); })],
    ['2', 'mail.exe', 'Inbox', frame('#e0634a', '#f4f5f8', (g) => ['#ffb24d', '#69c08a', '#6d8dff', '#d46bd0', '#5cc3d6'].forEach((color, i) => { dot(g, 38, 66 + i * 46, 14, color); g.fillStyle = '#8d94a3'; g.fillRect(64, 56 + i * 46, 150, 8); g.fillStyle = '#c7ccd6'; g.fillRect(64, 72 + i * 46, 200, 7); }))],
    ['3', 'chat.exe', 'Team', frame('#7a55e8', '#ffffff', (g) => [['#e7e9f0', 18, 54, 150], ['#7a55e8', 110, 104, 160], ['#e7e9f0', 18, 154, 190], ['#7a55e8', 150, 204, 120]].forEach(([color, x, y, width]) => { g.fillStyle = color; g.beginPath(); g.roundRect(x, y, width, 36, 14); g.fill(); }))],
    ['4', 'sheets.exe', 'Budget', frame('#1f9d6b', '#eef0f3', (g) => { for (let r = 0; r < 9; r++) for (let k = 0; k < 5; k++) { g.fillStyle = (r + k) % 4 ? '#fff' : '#d8f1e5'; g.fillRect(12 + k * 54, 46 + r * 26, 52, 24); } g.fillStyle = '#1f9d6b'; [90, 60, 120, 150].forEach((h, i) => g.fillRect(150 + i * 30, 270 - h * 0.8, 20, h * 0.8)); })],
    ['5', 'editor.exe', 'main.rs', frame('#22242e', '#14161d', (g) => { for (let i = 0; i < 10; i++) { g.fillStyle = ['#c792ea', '#82aaff', '#c3e88d', '#f78c6c'][i % 4]; g.fillRect(20 + (i % 3) * 18, 52 + i * 22, 60 + (i * 37) % 90, 8); g.fillStyle = '#5b6273'; g.fillRect(100 + (i % 3) * 18 + (i * 37) % 90, 52 + i * 22, 50, 8); } })],
    ['6', 'notes.exe', 'Notes', frame('#f0b429', '#fff8dc', (g) => lines(g, 24, 60, 9, 230, '#d9c27a'))],
  ];
  const sunset = cover((g) => { g.fillStyle = shade(g, 400, 400, '#ff8a3d', '#d6336c', '#3b1d8f'); g.fillRect(0, 0, 400, 400); dot(g, 200, 190, 90, '#ffe9c9'); g.fillStyle = '#1b1035'; g.fillRect(0, 270, 400, 130); });
  const covers = {
    sunset,
    waves: cover((g) => { g.fillStyle = shade(g, 0, 400, '#0b3b5c', '#0fa3a3'); g.fillRect(0, 0, 400, 400); for (let i = 0; i < 6; i++) { g.strokeStyle = `rgba(255,255,255,${0.75 - i * 0.1})`; g.lineWidth = 12; g.beginPath(); for (let x = 0; x <= 400; x += 8) g.lineTo(x, 120 + i * 40 + Math.sin(x / 46 + i) * 22); g.stroke(); } }),
    rings: cover((g) => { g.fillStyle = '#17131f'; g.fillRect(0, 0, 400, 400); ['#ffd166', '#ef7b45', '#e4456b', '#8b5cf6', '#3bb2e6'].forEach((color, i) => { g.strokeStyle = color; g.lineWidth = 20; g.beginPath(); g.arc(200, 200, 160 - i * 30, 0, 7); g.stroke(); }); }),
    leaves: cover((g) => { g.fillStyle = shade(g, 400, 400, '#143d2a', '#6bbf59'); g.fillRect(0, 0, 400, 400); for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? '#e8f5c8cc' : '#2f7d4fcc'; g.beginPath(); g.ellipse(60 + (i % 3) * 140, 70 + Math.floor(i / 3) * 130, 58, 24, i, 0, 7); g.fill(); } }),
  };
  /** Covers of games that do not exist. */
  const title = (g, text) => { g.fillStyle = '#fff'; g.font = '700 58px Segoe UI'; g.textAlign = 'center'; g.fillText(text, 200, 350); };
  const hills = (g, y, color, step) => { g.fillStyle = color; g.beginPath(); g.moveTo(0, 400); for (let x = 0; x <= 400; x += 8) g.lineTo(x, y + Math.sin(x / step) * 26 + Math.sin(x / 19) * 7); g.lineTo(400, 400); g.fill(); };
  const games = [
    ['Star Farm', '#1c1450', '#7a3fd1', '#ffd166', '#123b3a'], ['Red Rally', '#5b1020', '#ff7a45', '#ffe9c9', '#2a0b12'], ['Deep Blue', '#04283f', '#1597b8', '#c9f4ff', '#02141f'],
    ['Frost Keep', '#26406b', '#a9d4ff', '#ffffff', '#16243d'], ['Moss Tale', '#0f3a2a', '#7cc46a', '#f6ffd9', '#0a2119'], ['Neon Run', '#150a2e', '#e4358f', '#5cf2ff', '#0b0518'], ['Sand King', '#6b3410', '#ffb24d', '#fff1cf', '#33180a'],
  ].map(([name, top, low, sun, land], id) => ({ name, start: `steam://rungameid/${id + 1}`, store: 'Steam', program: `game${id + 1}.exe`, played: 9 - id, picture: cover((g) => { g.fillStyle = shade(g, 0, 400, top, low); g.fillRect(0, 0, 400, 400); dot(g, 110 + id * 30, 130, 52, sun); hills(g, 210, `${land}99`, 47); hills(g, 262, land, 71); title(g, name); }) }));
  const day = Math.floor(Date.now() / 86_400_000) * 86_400;
  const hour = Math.floor(Date.now() / 3_600_000) * 3600;
  /** Texts that come from the internet: the weather, a calendar and a value. */
  window.__feeds = (address) => {
    if (address.includes('open-meteo')) return JSON.stringify({
      current: { temperature_2m: 12.4, apparent_temperature: 10.8, weather_code: 2, is_day: 1 },
      hourly: { time: Array.from({ length: 72 }, (_, i) => hour + i * 3600), precipitation_probability: Array.from({ length: 72 }, (_, i) => (i === 5 ? 70 : i % 7 * 6)) },
      daily: { time: [0, 1, 2].map((i) => day + i * 86_400), weather_code: [2, 0, 61], temperature_2m_max: [14, 17, 11], temperature_2m_min: [6, 8, 7] },
    });
    if (address.includes('calendar')) return ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:1', 'SUMMARY:Design review', 'DTSTART:20270316T113000', 'DTEND:20270316T121500', 'LOCATION:https://meet.google.com/abc-defg-hij', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    return JSON.stringify({ bitcoin: { usd: 98240 }, visitors: 1284, power: 3.4 });
  };
  window.__cover = bytes(sunset);
  window.__samples = { windows: windows.map(([id, program, title]) => ({ id, program, title })), pictures: Object.fromEntries(windows.flatMap(([id, program, , picture]) => [[`#${id}`, picture], [`#${id}\n${program}`, picture], [program, picture]])), covers, games };
  window.__games = () => games.map(({ picture: _picture, ...game }) => game);
  window.__game_cover = ({ start }) => bytes(games.find((game) => game.start === start).picture);
})();
