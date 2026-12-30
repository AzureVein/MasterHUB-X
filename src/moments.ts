import { t } from './i18n.ts';
import type { MomentStyle } from './momentStyles.ts';
import type { Action } from './types.ts';
import type { Face } from './ScreenFace.tsx';

/** What the dial may show for a while instead of its own screen, and what the modules do on their own. The rules and the times come from HubDeck (see THIRD_PARTY_NOTICES.md). */
export const MOMENTS = {
  call: { name: 'Trwająca rozmowa', detail: 'Czas i stan mikrofonu. Naciśnięcie wycisza mikrofon, obrót zmienia głośność rozmowy. Twój obrazek na Dialu wraca po 8 sekundach.' },
  screenshot: { name: 'Zrzut ekranu', detail: 'Miniatura przez 20 sekund. Naciśnięcie wkleja zrzut.' },
  download: { name: 'Pobrany plik', detail: 'Naciśnięcie otwiera dokument, a przy innych plikach folder.' },
  timer: { name: 'Koniec minutnika', detail: 'Naciśnięcie wyłącza dźwięk, obrót dodaje minutę.' },
  claude: { name: 'Asystent AI czeka na Ciebie', detail: 'Gdy Claude, ChatGPT albo Gemini skończy lub o coś zapyta, a nie patrzysz na jego okno. Naciśnięcie je pokazuje.' },
  song: { name: 'Nowy utwór', detail: 'Tytuł i okładka przez 6 sekund.' },
} satisfies Record<string, { name: string; detail: string }>;
export type MomentKind = keyof typeof MOMENTS;
export const MOMENT_KINDS = Object.keys(MOMENTS) as MomentKind[];

export interface Moment {
  kind: MomentKind;
  id: string;
  title: string;
  detail: string;
  /** Milliseconds, as from `Date.now`. */
  came: number;
  /** Data URL. */
  picture?: string;
  /** It goes away at this time also when it would usually stay. */
  until?: number;
  /** A downloaded file that can be opened. */
  document?: boolean;
}

/** Milliseconds. A call and a timer stay until they end. */
const STAYS: Partial<Record<MomentKind, number>> = { screenshot: 20_000, download: 20_000, claude: 20_000, song: 6000 };
/** A call covers a picture that the user has put on the dial only for this long after the last touch. */
export const BRIEF = 8000;
/** What the user did just after it came was still meant for the usual screen of the dial. */
export const MEANT_BEFORE = 600;
/** Pressing the dial this long puts the moment away. */
export const PUT_AWAY = 600;
const MOST = 6;

/** The first one is the newest, but a call stays in front. */
export interface Moments { list: Moment[]; at: number }
export const NO_MOMENTS: Moments = { list: [], at: 0 };
export const shownMoment = ({ list, at }: Moments): Moment | undefined => list[at];

/** A new moment, or new texts of one that is already there. */
export function happen({ list, at }: Moments, moment: Moment): Moments {
  const known = list.findIndex(({ kind, id }) => kind === moment.kind && id === moment.id);
  if (known >= 0) return { list: list.map((item, index) => index === known ? { ...moment, came: item.came, ...(item.until === undefined ? {} : { until: item.until }) } : item), at };
  // Only the newest screenshot, file and song matter.
  const others = list.filter(({ kind }) => !(STAYS[kind] && kind === moment.kind));
  const call = moment.kind === 'call' ? -1 : others.findIndex(({ kind }) => kind === 'call');
  const next = [...others.slice(0, call + 1), moment, ...others.slice(call + 1)];
  if (next.length > MOST) next.pop();
  return { list: next, at: Math.max(0, call) };
}

/** Takes away everything that does not pass. */
export function keep(moments: Moments, stays: (moment: Moment) => boolean): Moments {
  const list = moments.list.filter(stays);
  if (list.length === moments.list.length) return moments;
  const before = moments.list.slice(0, moments.at).filter(stays).length;
  return { list, at: Math.min(before, Math.max(0, list.length - 1)) };
}

export const expire = (moments: Moments, now: number): Moments => keep(moments, (moment) => now < endOf(moment));
const endOf = ({ kind, came, until }: Moment) => until ?? came + (STAYS[kind] ?? Infinity);
/** The dial was just used, so what it shows for a short time stays a bit longer. */
export const prolong = (moments: Moments, now: number): Moments => ({ ...moments, list: moments.list.map((moment, index) => index === moments.at && moment.until !== undefined ? { ...moment, until: now + BRIEF } : moment) });
/** Turning goes through them when there are several. */
export const nextMoment = ({ list, at }: Moments, steps: number): Moments => ({ list, at: (at + Math.sign(steps) + list.length) % list.length });

/** A song only shows itself, so the dial keeps its own actions. */
export const takesDial = ({ list }: Moments): boolean => list.some(({ kind }) => kind !== 'song');

/** The time that a moment has got, in milliseconds. */
export interface Countdown { came: number; stays: number }
export function countdownOf({ kind, came, until }: Moment): Countdown | undefined {
  if (until !== undefined) return { came: until - BRIEF, stays: BRIEF };
  const stays = STAYS[kind];
  return stays ? { came, stays } : undefined;
}
/** Part of the time that is left. */
export const timeLeft = ({ came, stays }: Countdown, now: number): number => Math.min(1, Math.max(0, 1 - (now - came) / stays));
/** When the next moment ends. */
export const nextEnd = ({ list }: Moments): number => Math.min(...list.map(endOf));

const COLORS: Record<MomentKind, string> = { call: '#37d67a', screenshot: '#4fb4ff', download: '#8ee0d0', timer: '#ffd23d', claude: '#f0a07a', song: '#ff8f3a' };
const MUTED = '#ff6a00';

/** `level` belongs to a fader or a knob that is moved, and `playlist` to choosing one. Both have the icon of their action. A `question` has its text as the detail and one of the answers as the title. */
export interface MomentFace { kind: MomentKind | 'level' | 'playlist' | 'question'; action?: Action; muted?: boolean; title: string; /** A page of a command, instead of the title. */ lines?: string[]; detail: string; /** What a press does. */ press?: string; style: MomentStyle; /** Part of the ring, for a level. */ ring?: number; countdown?: Countdown; color: string; count: number; at: number }

/** `press` is already translated. */
export function momentFace(moments: Moments, style: MomentStyle, muted: boolean, turn: number, press: string | undefined): Face | undefined {
  const moment = shownMoment(moments);
  if (!moment) return undefined;
  const { kind, title, detail, picture } = moment;
  const countdown = countdownOf(moment);
  return {
    screen: 'dial', turn, color: '#ffffff', ...(picture ? { image: picture } : {}),
    moment: { kind, style, title, detail, ...(kind === 'call' && muted ? { muted } : {}), ...(press ? { press } : {}), ...(countdown ? { countdown } : {}), color: kind === 'call' && muted ? MUTED : COLORS[kind], count: moments.list.length, at: moments.at },
  };
}

/** For choosing a look. */
export const DIAL_SAMPLE = (style: MomentStyle, picture?: string): Face => ({
  screen: 'dial', turn: 0, color: '#ffffff', ...(picture ? { image: picture } : {}), moment: { kind: 'song', style, title: t('Tytuł utworu'), detail: t('Wykonawca'), ring: 0.7, color: COLORS.song, count: 1, at: 0 },
});

/** Everything that the modules do on their own. All of it is off until the user turns it on. */
export type Help = Record<MomentKind | 'freeKnob' | 'lend', boolean>;
export const HELP_IDS: (keyof Help)[] = ['freeKnob', 'lend', ...MOMENT_KINDS];
