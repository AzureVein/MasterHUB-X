/** The film at the top of the README: the camera goes over the whole hub and stops at what it does. */
import { keys, on, open, profile } from './play.mjs';

const CSS = `
#show .window { position: absolute; border-radius: 14px; background: #1b1a24; box-shadow: 0 24px 60px #000b, 0 0 0 1px #ffffff1f; overflow: hidden; }
#show .bar { height: 34px; padding: 0 14px; display: flex; align-items: center; gap: 7px; background: #262433; font-size: 14px; color: #c9c5dc; }
#show .bar i { width: 9px; height: 9px; border-radius: 50%; background: #ffffff40; } #show .bar b { flex: 1; font-weight: 600; }
#show .people { padding: 14px; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
#show .people div { height: 108px; display: grid; place-content: center; border-radius: 12px; }
#show .people span { width: 58px; height: 58px; display: grid; place-content: center; border-radius: 50%; background: #0000003d; font-size: 21px; font-weight: 600; }
#show .talks { box-shadow: inset 0 0 0 3px #6ee79a; }
#show .state { position: absolute; left: 50%; bottom: 24px; translate: -50% 0; padding: 7px 16px; border-radius: 18px; background: #0d0c12e0; font-size: 15px; font-weight: 600; white-space: nowrap; }
#show .player { padding: 18px; display: flex; gap: 18px; align-items: center; } #show .player img { width: 128px; border-radius: 10px; }
#show .bars { margin-top: 18px; height: 54px; display: flex; align-items: flex-end; gap: 5px; } #show .bars i { width: 8px; border-radius: 4px; background: #a78bfa; }
#show .code { padding: 16px 20px 20px; font: 16px/1.7 Consolas, monospace; color: #cfcbe2; } #show .code em { color: #e58a5f; font-style: normal; } #show .code u { color: #6ee79a; text-decoration: none; }
#show .brand { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 6px; background: #0d0c12b8; text-align: center; } #show .brand b { font-size: 58px; letter-spacing: -1px; } #show .brand span { font-size: 24px; color: #cbc6de; }
`;
const box = (css, title, inside) => `<div class="window" style="${css}"><div class="bar"><b>${title}</b><i></i><i></i><i></i></div>${inside}</div>`;
const people = box('left:56px;top:120px;width:470px', 'Team meeting', `<div class="people">${[['AK', '#4f63d8'], ['JM', '#b04a78'], ['TS', '#2f8a68'], ['You', '#8a6a2f']].map(([name, color]) => `<div data-who="${name}" style="background:${color}"><span>${name}</span></div>`).join('')}</div><div class="state">Microphone on</div>`);
const appear = "show.querySelector('.window').animate([{opacity:0,transform:'translateY(18px) scale(.97)'},{opacity:1,transform:'none'}],{duration:380,easing:'cubic-bezier(.2,.8,.2,1)'})";
const vanish = "show.querySelector('.window')?.animate([{opacity:1},{opacity:0}],{duration:240,fill:'forwards'})";

const desk = keys(on('keyFolder', 'fol', 'Music'), on('windows'), on('mute'), on('screenshot'), on('weather', 'Oslo\n59.91\n10.75\nC\nnow'),
  on('previous'), on('play'), on('next'), on('clips'), on('pomodoro', '25 5 15 4'),
  on('copy'), on('paste'), on('appVolume', 'music.exe', 'Volume'), on('placeWindow', 'Lewa połowa'), on('page', 'str', 'Work'));
desk['button-13'] = on('muteProgram', 'music.exe', 'Music');
const work = keys(on('page', 'root', 'Home'), on('text', '', 'Reply'), on('web', '', 'Docs'), on('macro', '', 'Report'), on('windowSet', '', 'Desk'), on('undo'), on('redo'), on('cut'), on('copy'), on('paste'), on('scrollUp'), on('scrollDown'), on('zoomIn'), on('zoomOut'), on('lock'));

const page = (id, name, theme) => ({ id, name, theme, bindings: work, looks: {} });
const hub = profile('a', 'Desk', desk, { theme: 'violet', homeTheme: 'violet', looks: { dial: { show: { type: 'clock' } } }, pages: [page('str', 'Work', 'neon'), page('two', 'Two', 'forest'), page('tri', 'Three', 'deep'), page('for', 'Four', 'ember')] });
const computer = (s, more = {}) => s.emit('computer', { microphoneMuted: false, call: null, callName: null, dark: false, unread: null, ...more });

/** Each part starts where the camera of the one before it has stopped, so they can be recorded together. */
const PARTS = [
  ['whole', async (s, { dial, buttons }) => {
    const call = { call: 'teams.exe', callName: 'Teams' };
    await s.show('<div class="brand"><b>MasterHUB X</b><span>Your desk, under your fingers. Free and open source.</span></div>');
    s.start();
    await s.wait(1500);
    await s.change("show.querySelector('.brand').animate([{opacity:1},{opacity:0}],{duration:420,fill:'forwards'})");
    await s.fly(dial, 1100);

    await s.show(people);
    await s.change(appear);
    await s.caption('A call starts: the dial becomes your mute button');
    await computer(s, call);
    await s.wait(1500);
    const muted = (yes) => async () => { await computer(s, { ...call, microphoneMuted: yes }); await s.change(`const e=show.querySelector('.state');e.textContent='${yes ? 'Microphone muted' : 'Microphone on'}';e.style.color='${yes ? '#ff9a5c' : '#fff'}';show.querySelector('[data-who=You]').className='${yes ? '' : 'talks'}'`); };
    await s.press('dial', muted(true));
    await s.wait(1200);
    await s.press('dial', muted(false));
    await s.wait(800);
    await s.change(vanish);
    await computer(s);
    await s.fly(buttons, 1000);
  }],
  ['buttons', async (s, { right }) => {
    await s.page.run("__answers.list_windows=()=>__samples.windows");
    await s.show('');
    await s.caption('Your open windows, live on the keys');
    s.start();
    await s.wait(350);
    await s.press('button-2', async () => { await s.emit('action-sheet', 'windows'); await s.pass(1); await s.page.run("__emit('pictures',__samples.pictures)"); });
    await s.page.run("__emit('pictures',__samples.pictures)");
    await s.wait(1700);
    await s.press('button-2', () => s.emit('action-sheet', null));
    await s.show(`<div class="window" style="left:310px;top:120px;width:500px;height:330px"><img style="width:100%;margin-top:-1px"></div>`);
    await s.change("show.querySelector('img').src=__samples.windows&&__samples.pictures['#1']");
    await s.change(appear);
    await s.caption('Your open windows, live on the keys');
    await s.wait(1200);
    await s.change(vanish);
    await s.fly(right, 900);
  }],
  ['right', async (s, { dial }) => {
    await s.show(box('left:60px;top:46px;width:430px', 'Music', `<div class="player"><img><div><b>Midnight City Lights</b><div class="bars">${'<i></i>'.repeat(15)}</div></div></div>`));
    await s.change(`show.querySelector('img').src=__samples.covers.sunset;[...show.querySelectorAll('.bars i')].forEach((e,i)=>{e.style.height='100%';e.style.transformOrigin='bottom';e.animate([{transform:'scaleY(.25)'},{transform:'scaleY('+(.55+(i*7%5)/11)+')'},{transform:'scaleY(.3)'}],{duration:620+i*53,iterations:Infinity})});${appear}`);
    await s.caption('Hold a key and turn: the volume of that program');
    s.start();
    await s.wait(500);
    await s.down('button-13');
    let volume = 40;
    const level = () => s.emit('control-levels', { 'dial-lent': volume });
    await s.emit('dial-lends', { type: 'appVolume', param: 'music.exe' });
    await level();
    await s.wait(350);
    await s.turn('dial', 12, async () => { volume += 3; await level(); }, 85);
    await s.wait(300);
    await s.turn('dial', -7, async () => { volume -= 3; await level(); }, 85);
    await s.wait(300);
    await s.emit('dial-lends', null);
    await s.up('button-13');
    await s.wait(300);
    await s.change(vanish);
    await s.fly(dial, 800);
  }],
  ['dial', async (s, { whole }) => {
    const question = { id: 7, session: 's1', project: 'web-shop', kind: 'choice', text: 'Which database should the shop use?', options: ['PostgreSQL', 'SQLite', 'MySQL'] };
    const claude = async (state, asked = null) => s.page.run(`__emit('claude-state',{limits:{hours:null,week:null},sessions:[{id:'s1',slot:0,project:'web-shop',state:'${state}',tool:null,since:Date.now(),terminal:true}],front:'s1',question:${asked ? `{...${JSON.stringify(asked)},came:Date.now(),until:Date.now()+60000}` : 'null'}})`);
    await s.show(box('left:56px;top:150px;width:470px', 'Terminal', '<div class="code">&gt; add a shop to the site<br><em>●</em> Reading 12 files…<br><em>●</em> <span data-line>Which database should the shop use?</span></div>'));
    await s.change(appear);
    await s.caption('Claude Code asks, you answer from the desk');
    s.start();
    await claude('asks', question);
    await s.wait(1500);
    await s.turn('dial', 1, () => s.emit('dial-guest', { type: 'turn', steps: 1 }));
    await s.wait(900);
    await s.press('dial', async () => { await claude('working'); await s.change("show.querySelector('.code').insertAdjacentHTML('beforeend','<br><u>✓ SQLite</u><br><em>●</em> Writing the tables…')"); });
    await s.wait(1300);
    await s.change(vanish);
    await s.fly(whole, 1000);
  }],
  ['whole', async (s) => {
    await s.show('');
    await s.caption('Every page with a look and light of its own');
    s.start();
    await s.press('button-15', () => s.emit('action-open-page', 'str'));
    await s.wait(1400);
    for (const id of ['two', 'tri', 'for']) { await s.emit('action-open-page', id); await s.wait(1300); }
    await s.emit('action-open-page', 'root');
    await s.show('');
    await s.wait(900);
  }],
];

export async function film(studio) {
  const done = await Promise.all(PARTS.map(async ([from, play], index) => {
    const s = await open(studio, { size: [1000, 625], wide: 1120, fps: 20, quality: 0.74, css: CSS, start: `2027-03-16T10:09:${10 + index * 6}`, profiles: [hub], settings: { help: { call: true, claude: true } } });
    const places = {
      whole: await s.around('.base-grid', 0.09, [0, 0.02]), dial: await s.around('[data-module=dial]', 0.62, [-0.2, 0.03]),
      buttons: await s.around('[data-module=keys]', 0.12, [0, 0.05]), right: await s.around(['[data-control=button-13]', '[data-module=dial]'], 0.1, [0, -0.02]),
    };
    await s.cut(places[from]);
    await play(s, places);
    return s.finish();
  }));
  return { ...done[0], frames: done.flatMap(({ frames }) => frames) };
}
