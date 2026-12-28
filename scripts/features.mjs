/**
 * Writes the pages with all functions, docs/features.md and docs/features.pl.md, from the texts of the application.
 *   node scripts/features.mjs
 * `tests/features.test.mjs` fails when a page is out of date or a function has no clip.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ABOUT } from '../src/actionHelp.ts';
import { EN } from '../src/en.ts';
import { INTEGRATIONS } from '../src/integrations.ts';
import { ACTIONS, CATEGORIES } from '../src/model.ts';
import { SCENES } from './clips/scenes.mjs';

export const PAGES = { en: 'docs/features.md', pl: 'docs/features.pl.md' };

/** What the modules do without any function on a control: a clip, and its title and text in both languages. */
const ALONE = [
  ['call', ['A call starts, and the dial becomes the mute button', 'One press turns the microphone off and on. Works with Teams, Zoom, Discord, Google Meet, WhatsApp and other programs that use the microphone.'],
    ['Zaczyna się rozmowa, a Dial wycisza mikrofon', 'Jedno naciśnięcie wyłącza i włącza mikrofon. Działa z Teams, Zoom, Discord, Google Meet, WhatsApp i innymi programami, które używają mikrofonu.']],
  ['dial-screenshot', ['A new screenshot waits on the dial', 'A press pastes it where you are writing.'], ['Nowy zrzut ekranu czeka na Dialu', 'Naciśnięcie wkleja go tam, gdzie piszesz.']],
  ['dial-song', ['The next track introduces itself', 'The dial shows its title and cover for a moment, in one of several styles.'], ['Następny utwór sam się przedstawia', 'Dial pokazuje przez chwilę tytuł i okładkę, w jednym z kilku stylów.']],
  ['hold', ['Hold a key, turn the dial', 'While the key of a program is held, the dial changes the volume of that program. Let go, and the dial is what it was.'], ['Przytrzymaj przycisk i obracaj Dialem', 'Gdy trzymasz przycisk programu, Dial zmienia jego głośność. Po puszczeniu Dial wraca do swojej funkcji.']],
  ['claude-question', ['Claude Code asks on the dial', 'Turn to choose an answer, press to send it.'], ['Claude Code pyta na Dialu', 'Obrót wybiera odpowiedź, a naciśnięcie ją wysyła.']],
];

const WORDS = {
  en: { title: 'All functions', other: '[Wersja polska](features.pl.md)', turned: 'turned', alone: 'On their own', aloneText: 'The modules can do this without any function on a control. Each of these can be turned off in the settings.',
    intro: (n) => `Every function of MasterHUB X, in the same groups as in the application. There are ${n} of them. Most of them are for a press of a key, a knob or the dial. Those marked *turned* are for a knob, a fader, a roller or the dial that is turned or moved.`,
    note: 'The animations are recorded from the interface of the application with sample data. The windows next to the modules are drawings.', integrations: 'They appear after the integration has been connected on the `Integrations` page.' },
  pl: { title: 'Wszystkie funkcje', other: '[English version](features.md)', turned: 'obrót', alone: 'Same z siebie', aloneText: 'Moduły robią to bez żadnej funkcji przypisanej do elementu. Każdą z tych rzeczy można wyłączyć w ustawieniach.',
    intro: (n) => `Każda funkcja MasterHUB X, w tych samych grupach co w programie. Jest ich ${n}. Większość działa po naciśnięciu przycisku, pokrętła albo Diala. Te z dopiskiem *obrót* są dla pokrętła, fadera, rolki albo Diala, gdy się je obraca lub przesuwa.`,
    note: 'Animacje są nagrane z interfejsu programu na przykładowych danych. Okna obok modułów są narysowane.', integrations: 'Pojawiają się po połączeniu integracji w zakładce `Integracje`.' },
};

const groupOf = (type) => ACTIONS[type].integration ?? ACTIONS[type].category;

export function featuresPage(language) {
  const words = WORDS[language];
  const say = (text) => (language === 'en' ? EN[text] ?? text : text);
  const row = (clip, title, text) => `  <tr>\n    <td width="50%" valign="top"><img src="images/clips/${clip}.webp" width="100%" alt="${title}"></td>\n    <td width="50%" valign="top">${text}</td>\n  </tr>`;
  const table = (rows) => `<table>\n${rows.join('\n')}\n</table>`;
  const functions = (group) => table(Object.entries(SCENES).filter(([, { shows }]) => shows.length && groupOf(shows[0]) === group).map(([clip, { shows }]) => row(clip, say(ACTIONS[shows[0]].name),
    shows.map((type) => `<b>${say(ACTIONS[type].name)}</b>${ACTIONS[type].kind === 'turn' ? ` <i>(${words.turned})</i>` : ''}<br>${say(ABOUT[type])}`).join('<br><br>'))));
  const groups = [...CATEGORIES.slice(1).map((name) => [name, say(name)]), ...Object.entries(INTEGRATIONS).filter(([id]) => Object.values(ACTIONS).some(({ integration }) => integration === id)).map(([id, { name }]) => [id, name])];
  const link = (title) => `[${title}](#${title.toLowerCase().replace(/[^\p{L}\d\s-]/gu, '').replaceAll(' ', '-')})`;
  return [
    `# ${words.title}`, words.other, words.intro(Object.keys(ACTIONS).length), [...groups.map(([, title]) => title), words.alone].map(link).join(' · '), words.note,
    ...groups.flatMap(([group, title]) => [`## ${title}`, ...(group in INTEGRATIONS ? [`${say(INTEGRATIONS[group].description)} ${words.integrations}`] : []), functions(group)]),
    `## ${words.alone}`, words.aloneText, table(ALONE.map(([clip, en, pl]) => { const [title, text] = language === 'en' ? en : pl; return row(clip, title, `<b>${title}</b><br>${text}`); })),
  ].join('\n\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) for (const [language, path] of Object.entries(PAGES)) writeFileSync(new URL(`../${path}`, import.meta.url), featuresPage(language));
