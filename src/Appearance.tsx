import { isDial } from './units';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, CircleSlash, Clock, CopyCheck, Disc3, Gauge, ImagePlus, Palette, Plus, RotateCcw, Search, Timer, Trash2, WandSparkles, SquareStack } from 'lucide-react';
import { keepAnimation } from './animations';
import { MOST_LINES } from './caption';
import { hasMenu, lookKey, type DialState } from './dialMenu';
import { AvatarButton } from './AvatarButton';
import { readPicture } from './faces';
import { errorText, t } from './i18n';
import { iconFilter } from './iconSearch';
import { ActionIcon } from './icons';
import type { IconEntry } from './iconSet';
import { inDesktopApp, listFonts } from './lib';
import { INFO_MIN, SEEN, SEEN_UNDER_ICON, SIZE_RANGE, changeLook, faceOf, themeStyle } from './looks';
import { ACTIONS, KEY_COLORS, actionTitle, controlName, defaultCaption, gesturesOf, hasState, isTimer, keyColor, type NameLookup } from './model';
import { PlacingField } from './PlacingField';
import { DEFAULT_FONT, ScreenFace, captionMiddle } from './ScreenFace';
import { SCREEN_SIZE } from './screenSize';
import { NO_BACKDROP, backToTheme, changedStyle, themeName, type StyleName } from './themes';
import type { Action, EditProfile, Gesture, KeyLook, OtherLook, Placing, Profile, Show, SongDetail, Theme } from './types';
import { ColorSwatches, Fold, Segmented, Slider, Switch, useMenu } from './ui';
import { SONG_DETAILS, hiddenDetails, sizedShow, tileOf } from './songTile';
import { SongTilePicker } from './SongTilePicker';
import type { Displays } from './useDisplays';
import { isFeed } from './feeds';
import { ConditionFields } from './ConditionFields';
import { LOOK_RULES, conditionText, newCondition } from './whenLook';
import { ZoneField } from './FeedFields';
import { LIVE_NAMES } from './liveText';
import { CLOCK_STYLES, GAUGE_FORMATS, GAUGE_SET, METRICS, type GaugeFormat, type Metric } from './widgets';

/** Used until the list of installed fonts arrives. */
const COMMON_FONTS = ['Arial', 'Calibri', 'Consolas', 'Georgia', 'Impact', 'Segoe UI', 'Verdana'];
/** More icons appear while scrolling. */
const ICONS_AT_ONCE = 240;

const sameShow = (a?: Show, b?: Show) => a?.type === b?.type && (a?.type !== 'gauge' || a.metric === (b as typeof a).metric) && (a?.type !== 'icon' || a.name === (b as typeof a).name);

const CONTENTS: { show?: Show; name: string; Icon: typeof Gauge }[] = [
  { name: 'Ikona akcji', Icon: WandSparkles },
  { show: { type: 'none' }, name: 'Bez ikony', Icon: CircleSlash },
  { show: { type: 'clock' }, name: 'Zegar', Icon: Clock },
  { show: { type: 'timer' }, name: 'Minutnik lub stoper', Icon: Timer },
  { show: { type: 'song' }, name: 'Odtwarzany utwór', Icon: Disc3 },
  ...(Object.keys(METRICS) as Metric[]).map((metric) => ({ show: { type: 'gauge', metric } as const, name: METRICS[metric][0], Icon: Gauge })),
];

type Section = 'contents' | 'icons' | 'brands';
const SECTIONS: [Section, string][] = [['contents', 'Wskaźniki'], ['icons', 'Ikony'], ['brands', 'Logo programów']];

/** What the chosen screen can show. */
function ContentList({ current, onlyIcons, onPick }: { current?: Show; onlyIcons?: boolean; onPick: (show: Show | undefined, name: string) => void }) {
  const [section, setSection] = useState<Section>(onlyIcons || current?.type === 'icon' ? 'icons' : 'contents');
  const [search, setSearch] = useState('');
  const [sets, setSets] = useState<Record<'icons' | 'brands', IconEntry[]> | null>(null);
  const [limit, setLimit] = useState(ICONS_AT_ONCE);
  useEffect(() => { if (section !== 'contents' && !sets) void import('./iconSet').then(({ ICON_SETS }) => setSets(ICON_SETS)); }, [section, sets]);
  const icons = useMemo(() => {
    const fits = iconFilter(search);
    return section === 'contents' ? [] : sets?.[section].filter(({ words }) => fits(words)) ?? [];
  }, [section, sets, search]);
  const contents = CONTENTS.filter(({ name }) => t(name).toLowerCase().includes(search.trim().toLowerCase()));
  const empty = section === 'contents' ? !contents.length : sets && !icons.length;
  const start = () => setLimit(ICONS_AT_ONCE);
  return (
    <div className="content-list" role="dialog" aria-label={t('Zawartość ekranu')}>
      <label className="search"><Search size={18} /><input className="input" autoFocus value={search} onChange={(event) => { setSearch(event.target.value); start(); }} placeholder={section === 'contents' ? t('Szukaj') : t('np. muzyka')} aria-label={t('Szukaj')} /></label>
      <div className="list-tools chips">
        {SECTIONS.slice(onlyIcons ? 1 : 0).map(([id, name]) => <button key={id} className="chip" data-section={id} aria-pressed={section === id} onClick={() => { setSection(id); start(); }}>{t(name)}</button>)}
      </div>
      <div key={section} className={section === 'contents' ? 'actions' : 'icon-tiles'} onScroll={({ currentTarget: list }) => { if (list.scrollHeight - list.scrollTop - list.clientHeight < 300 && limit < icons.length) setLimit(limit + ICONS_AT_ONCE); }}>
        {section === 'contents' && contents.map(({ show, name, Icon }) => (
          <button key={name} data-show={show?.type === 'gauge' ? show.metric : show?.type ?? 'auto'} aria-pressed={sameShow(show, current)} onClick={() => onPick(show, t(name))}><Icon size={20} /><span>{t(name)}</span></button>
        ))}
        {icons.slice(0, limit).map(({ words: _, ...shape }) => (
          <button key={shape.name} data-icon={shape.name} title={shape.name} aria-label={shape.name} aria-pressed={current?.type === 'icon' && current.name === shape.name} onClick={() => onPick({ type: 'icon', ...shape }, t('Ikona {0}', shape.name))}>
            <svg viewBox={`0 0 ${shape.width} ${shape.height}`} width="22" height="22" aria-hidden><path d={shape.path} fill="currentColor" /></svg>
          </button>
        ))}
        {empty && <p className="hint">{t('Nic nie znaleziono. Spróbuj innego słowa, także po angielsku.')}</p>}
      </div>
    </div>
  );
}

export function PictureField({ label, screen, image, placing = {}, onChange, onPlace, notify }: { label?: string; screen: 'key' | 'dial'; image?: string; placing?: Placing; onChange: (picture: Pick<KeyLook, 'image' | 'animation' | 'placing'>) => void; onPlace: (placing: Placing, group: string) => void; notify: (message: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const load = async (file?: File) => {
    if (!file) return;
    try {
      const { image, ratio } = await readPicture(file, screen);
      // A file that is too large for an animation is still a good picture.
      onChange({ image, placing: { ratio }, animation: await keepAnimation(file).catch((error) => { notify(errorText(error)); return undefined; }) });
    } catch (error) { notify(errorText(error)); }
  };
  return (
    <><div className="field"><span>{label ?? t('Obrazek')}</span><div className="field-row">
      {image && <img className={`picture ${screen}`} src={image} alt="" />}
      <button className="button field-button" onClick={() => input.current?.click()}><ImagePlus size={18} />{image ? t('Zmień') : t('Wybierz obrazek')}</button>
      {screen === 'dial' && <AvatarButton onFile={load} notify={notify} />}
      {image && <button className="button field-button" onClick={() => onChange({ image: undefined, placing: undefined, animation: undefined })} aria-label={t('Usuń obrazek')} title={t('Usuń obrazek')}><Trash2 size={18} /></button>}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml" hidden onChange={(event) => { void load(event.target.files?.[0]); event.target.value = ''; }} />
    </div></div>
    {image && <PlacingField image={image} value={placing} width={SCREEN_SIZE[screen]} height={SCREEN_SIZE[screen]} round={screen === 'dial'} onChange={onPlace} />}</>
  );
}

export function FontField({ value, onChange }: { value?: string; onChange: (font?: string) => void }) {
  const [installed, setInstalled] = useState(COMMON_FONTS);
  useEffect(() => { if (inDesktopApp()) listFonts().then(setInstalled, () => {}); }, []);
  const fonts = value && !installed.includes(value) ? [value, ...installed] : installed;
  return (
    <label className="field"><span>{t('Czcionka')}</span><div className="select">
      <select className="input" data-field="font" style={{ fontFamily: value }} value={value ?? ''} onChange={(event) => onChange(event.target.value || undefined)}>
        <option value="">{t('Domyślna ({0})', DEFAULT_FONT)}</option>
        {fonts.map((font) => <option key={font} value={font} style={{ fontFamily: `'${font}'` }}>{font}</option>)}
      </select><ChevronDown size={18} />
    </div></label>
  );
}

/** Dark enough for white icons. */
export const FILL_COLORS: [string, string][] = [['#2a2150', 'Fioletowy'], ['#22408f', 'Niebieski'], ['#0c1330', 'Granatowy'], ['#1c7a63', 'Zielony'], ['#6a3fd8', 'Jasnofioletowy'], ['#e0457b', 'Różowy'], ['#a83206', 'Pomarańczowy'], ['#0d0b18', 'Czarny']];

/** Degrees, clockwise from the bottom to the top. */
export function AngleField({ value, colors: [from, to], onChange }: { value: number; colors: [string, string]; onChange: (angle: number) => void }) {
  return <div className="field"><span>{t('Kąt')}</span><div className="angle"><i style={{ background: `linear-gradient(${value}deg, ${from}, ${to})` }}><b style={{ transform: `rotate(${value}deg)` }} /></i><Slider label="" name={t('Kąt')} unit="°" max={359} value={value} onChange={onChange} /></div></div>;
}

type Own = 'theme' | 'none' | 'color' | 'gradient';
type Change = (part: Partial<KeyLook>, group: string) => void;
/** The background of one screen, instead of the one from the theme. */
function BackgroundFields({ look, base, onChange }: { look: KeyLook; /** What stays when nothing is chosen here. */ base: string; onChange: Change }) {
  const kind: Own = !look.fill ? 'theme' : look.fill === 'none' ? 'none' : look.fill2 ? 'gradient' : 'color';
  const color = look.fill && look.fill !== 'none' ? look.fill : FILL_COLORS[0][0];
  const choose = (next: Own) => onChange({ fill: next === 'theme' ? undefined : next === 'none' ? 'none' : color, fill2: next === 'gradient' ? '#e0457b' : undefined, angle: undefined }, 'fill');
  return <>
    <div className="field"><span>{t('Tło')}</span><Segmented label="" value={kind} options={[['theme', base], ['none', t('Brak')], ['color', t('Kolor')], ['gradient', t('Gradient')]]} onChange={choose} /></div>
    {(kind === 'color' || kind === 'gradient') && <div className="field"><span>{look.fill2 ? t('Kolor początkowy') : t('Kolor tła')}</span><ColorSwatches label={t('Kolor tła')} colors={FILL_COLORS} value={color} onChange={(fill) => onChange({ fill }, 'fill')} /></div>}
    {look.fill2 && <div className="field"><span>{t('Kolor końcowy')}</span><ColorSwatches label={t('Kolor końcowy')} colors={FILL_COLORS} value={look.fill2} onChange={(fill2) => onChange({ fill2 }, 'fill')} /></div>}
    {look.fill2 && <AngleField value={look.angle ?? NO_BACKDROP.angle} colors={[color, look.fill2]} onChange={(angle) => onChange({ angle }, 'angle')} />}
  </>;
}

const DEFAULT_FRAME = '#a98bff';
const FORMAT_NAMES: [GaugeFormat, string][] = [['percent', 'Procent'], ['value', 'Liczba'], ['both', 'Oba']];
/** Names of what lies over the theme, in the order of the form. */
const CHANGED: Record<StyleName | 'image', string> = {
  color: 'kolor ikony', gaugeColor: 'kolor wskaźnika', textColor: 'kolor tekstu', filled: 'wypełniona ikona', mainSize: 'rozmiar ikony', font: 'czcionka', textSize: 'rozmiar tekstu', fill: 'tło', fill2: '', angle: '', frame: 'ramka', image: 'obrazek', round: 'zaokrąglone rogi',
};

/** The look of several keys changes together, or can begin to. */
export type SeveralKeys = { count: number; all: () => void; end: () => void } | { start: () => void };

interface AppearanceProps {
  control: string;
  /** Matters only for the dial with several functions, where each has a look of its own. */
  gesture: Gesture;
  profile: Profile;
  names: NameLookup;
  displays: Displays;
  state: DialState;
  /** One look for all actions of the control. */
  shared: boolean;
  edit: EditProfile;
  theme: Theme;
  onTheme: () => void;
  onNewTheme: (look: KeyLook) => void;
  /** Opens the choice of the keys that take over this look. */
  onCopyLook: (control: string) => void;
  several?: SeveralKeys;
  notify: (message: string) => void;
}

/** Everything about the screen of one key or of the dial. What is not changed here comes from the theme. */
export function Appearance({ control, gesture, profile, names, displays, state, shared, edit, theme, onTheme, onNewTheme, onCopyLook, several, notify }: AppearanceProps) {
  const key = lookKey(control, gesture);
  const look = profile.looks[key] ?? {};
  const style = themeStyle(profile, control);
  const bindings = profile.bindings[control] ?? {};
  const dial = isDial(control);
  const isMenu = hasMenu(profile, control);
  const action = isMenu ? bindings[gesture] : bindings.press ?? (dial ? bindings.turn : undefined);
  const hasTimer = isMenu ? isTimer(action) : gesturesOf(control).some(([id]) => isTimer(bindings[id]));
  /** An action that shows the song needs no choice of its own. */
  const show: Show | undefined = look.show ?? (action?.type === 'song' ? { type: 'song' } : undefined);
  const tile = dial ? undefined : tileOf(profile, control);
  const covering = tile && tile.anchor !== control ? tile.anchor : undefined;
  const [wantedFace, setEditing] = useState<'usual' | 'on' | number>('usual');
  const menu = useMenu();
  const withOn = hasState(action) && (!show || show.type === 'icon' || show.type === 'none');
  const rules = look.when ?? [];
  const editing = typeof wantedFace === 'number' ? rules[wantedFace] ? wantedFace : 'usual' : withOn ? wantedFace : 'usual';
  const live = displays.live(control, state);
  const face = faceOf(profile, control, state, names, live);
  const isGauge = show?.type === 'gauge';
  const isSong = show?.type === 'song';
  const tiled = isSong && !dial && !covering && Boolean(tile);
  const isWidget = isSong || isGauge || show?.type === 'clock' || show?.type === 'timer' || action?.type === 'screen' || (!show && (action?.type === 'gauges' || isTimer(action) || isFeed(action)));
  const hasOwnIcon = Boolean(displays.pictureOf(action));
  const hasIcon = show?.type === 'icon' || (!show && !isWidget && action && !look.image);

  const change = (part: Partial<KeyLook>, group: string, message?: string) => edit((current) => ({ ...current, looks: { ...current.looks, [key]: changeLook(current.looks[key], part) } }), { group: `${group}:${key}`, message });
  /** The look that is edited, when it is not the usual one. */
  const other: OtherLook = typeof editing === 'number' ? rules[editing].look : look.on ?? {};
  const changeRules = (next: typeof rules, group: string, message?: string) => change({ when: next.length ? next : undefined }, group, message);
  const changeOther = (part: Partial<KeyLook>, group: string, message?: string) => {
    const { on: _, when: __, ...next } = changeLook(other, part);
    if (typeof editing === 'number') changeRules(rules.map((item, index) => index === editing ? { ...item, look: next } : item), `when-${editing}-${group}`, message);
    else change({ on: Object.keys(next).length ? next : undefined }, `on-${group}`, message);
  };
  const addRule = () => {
    changeRules([...rules, { if: newCondition('running'), look: { frame: DEFAULT_FRAME } }], 'when-add', t('Dodano wygląd zależny od warunku: {0}', controlName(control)));
    setEditing(rules.length);
  };
  const pictureMessage = ({ image }: Pick<KeyLook, 'image'>) => image ? t('Ustawiono obrazek: {0}', controlName(control)) : t('Usunięto obrazek: {0}', controlName(control));
  const setImage = ({ image, ...rest }: Pick<KeyLook, 'image' | 'animation' | 'placing'>) => edit((current) => ({ ...current, looks: { ...current.looks, [key]: changeLook(current.looks[key], { image, ...rest, smooth: undefined }) } }), { message: pictureMessage({ image }) });
  const setIdle = ({ image, placing, animation }: Pick<KeyLook, 'image' | 'animation' | 'placing'>) => change({ idle: image ? { image, ...(placing ? { placing } : {}), ...(animation ? { animation } : {}) } : undefined }, 'idle', image ? t('Ustawiono obrazek, gdy nic nie gra') : t('Usunięto obrazek, gdy nic nie gra'));
  const pickContent = (next: Show | undefined, name: string) => {
    menu.setOpen(false);
    edit((current) => {
      const looks = { ...current.looks, [key]: changeLook(current.looks[key], { show: next }) };
      const own = current.bindings[control] ?? {};
      // A timer needs something that starts it.
      const adds = next?.type === 'timer' && !isMenu && !own.press && !Object.values(own).some(isTimer);
      return { ...current, looks, ...(adds ? { bindings: { ...current.bindings, [control]: { ...own, press: { type: 'timer', param: ACTIONS.timer.param!.initial } } } } : {}) };
    }, { message: `${name}: ${controlName(control)}` });
  };

  const labelField = useRef<HTMLTextAreaElement>(null);
  /** Where the cursor was in the text, because the menu has taken it. */
  const insertLive = (id: string) => {
    const text = look.label ?? '';
    const at = labelField.current?.selectionStart ?? text.length;
    change({ label: `${text.slice(0, at)}{${id}}${text.slice(at)}` }, 'live-name');
  };
  /** A gauge that a press moves is another function, so what was on this press goes away with it. */
  const pressGauge = (next: Action, message: string) => edit((current) => ({ ...current, bindings: { ...current.bindings, [control]: { ...current.bindings[control], [isMenu ? gesture : 'press']: next } }, ...(next.type === 'gauges' ? { looks: { ...current.looks, [key]: changeLook(current.looks[key], { show: undefined }) } } : {}) }), { message });

  const caption = isWidget ? t('Domyślny') : !action || look.image || show?.type === 'none' ? t('Bez tekstu') : dial ? actionTitle(action) : defaultCaption(action, names);
  const dialSong = isSong && dial;
  const hidden = hiddenDetails(look);
  const hasText = dialSong ? !hidden.includes('title') || !hidden.includes('artist') : look.place !== 'none';
  const showDetail = (id: SongDetail, on: boolean) => change({ song: { ...look.song, hide: on ? hidden.filter((item) => item !== id) : [...hidden, id] }, ...(look.place === 'none' ? { place: undefined } : {}) }, `song-${id}`);
  const side = SCREEN_SIZE[dial ? 'dial' : 'key'];
  const changed = changedStyle(look).map((name) => CHANGED[name]).filter(Boolean).map((name) => t(name));
  const onSwitch = (name: 'filled' | 'round', value: boolean) => change({ [name]: value === Boolean(style[name]) ? undefined : value }, name);
  const { Icon: ContentIcon, name: contentName } = CONTENTS.find((item) => sameShow(item.show, show)) ?? CONTENTS[0];
  const frame = look.frame ?? style.frame;
  const hasFrame = frame !== undefined && frame !== 'none';
  const faces = (withOn || rules.length > 0) && <div className="faces" role="group" aria-label={t('Stan funkcji')}>
    {([['usual', t('Zwykły'), 'off'], ...(withOn ? [['on', t('Włączone'), 'on']] as const : [])] as const).map(([id, name, status]) => <button key={id} data-face={id} aria-pressed={editing === id} onClick={() => setEditing(id)}><ScreenFace face={faceOf(profile, control, state, names, { ...live, met: undefined, ...(withOn ? { widget: undefined, status } : {}) })} size={48} withImage /><span>{name}</span></button>)}
    {rules.map((rule, index) => <button key={index} data-face={`when-${index}`} title={conditionText(rule.if)} aria-pressed={editing === index} onClick={() => setEditing(index)}><ScreenFace face={faceOf(profile, control, state, names, { ...live, met: index })} size={48} withImage /><span>{conditionText(rule.if)}</span></button>)}
  </div>;
  const together = several && 'count' in several && <div className="several" data-field="several" role="status"><b>{t('Zmieniasz przyciski: {0}', several.count)}</b><small>{t('Klikaj przyciski na module, żeby je dodać albo odjąć.')}</small>
    <div className="field-row"><button className="button small" data-field="several-all" onClick={several.all}>{t('Wszystkie')}</button><button className="button small" data-field="several-end" onClick={several.end}>{t('Zakończ')}</button></div></div>;
  if (editing !== 'usual') return (
    <section className="part"><h2>{t('Wygląd')}</h2>{together}
      {faces}
      {typeof editing === 'number' && <ConditionFields condition={rules[editing].if} isMissing={displays.isMissing} onChange={(condition) => changeRules(rules.map((item, index) => index === editing ? { ...item, if: condition } : item), `when-${editing}-if`)} notify={notify} />}
      <p className="hint">{t('Czego tu nie zmienisz, zostaje ze zwykłego wyglądu.')}{editing !== 'on' && rules.length > 1 && ` ${t('Gdy spełnionych jest kilka warunków, liczy się pierwszy.')}`}</p>
      <label className="field"><span>{t('Tekst')}</span><textarea className="input caption-input" data-field="on-label" rows={2} maxLength={160} value={other.label ?? ''} placeholder={look.label ?? caption} onChange={(event) => changeOther({ label: event.target.value || undefined }, 'label')} /></label>
      {isWidget ? <div className="field"><span>{t('Kolor wskaźnika')}</span><ColorSwatches label={t('Kolor wskaźnika')} colors={KEY_COLORS} value={other.gaugeColor ?? look.gaugeColor ?? style.color} onChange={(gaugeColor) => changeOther({ gaugeColor }, 'gaugeColor')} /></div> : <>
        <div className="field"><span>{t('Ikona')}</span><div className="field-row"><div className="menu-anchor content-picker" ref={menu.ref}>
          <button className="input content-button" data-field="other-icon" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
            {other.show?.type === 'icon' ? <svg viewBox={`0 0 ${other.show.width} ${other.show.height}`} width="20" height="20" aria-hidden><path d={other.show.path} fill="currentColor" /></svg> : action ? <ActionIcon action={action} /> : <ContentIcon size={20} />}
            <span>{other.show?.type === 'icon' ? t('Ikona {0}', other.show.name) : t('Bez zmian')}</span><ChevronDown size={18} /></button>
          {menu.open && <div className="menu"><ContentList onlyIcons current={other.show} onPick={(next, name) => { menu.setOpen(false); changeOther({ show: next }, 'show', `${name}: ${controlName(control)}`); }} /></div>}
        </div>{other.show && <button className="button field-button" data-field="other-icon-reset" aria-label={t('Bez zmian')} title={t('Bez zmian')} onClick={() => changeOther({ show: undefined }, 'show')}><RotateCcw size={18} /></button>}</div></div>
        <div className="field"><span>{t('Kolor ikony')}</span><ColorSwatches label={t('Kolor ikony')} colors={KEY_COLORS} value={other.color ?? keyColor(action, { ...style, ...look })} onChange={(color) => changeOther({ color }, 'color')} /></div>
      </>}
      <div className="field"><span>{t('Kolor tekstu')}</span><ColorSwatches label={t('Kolor tekstu')} colors={KEY_COLORS} value={other.textColor ?? look.textColor ?? style.textColor} onChange={(textColor) => changeOther({ textColor }, 'textColor')} /></div>
      <BackgroundFields look={other} base={t('Zwykłe')} onChange={changeOther} />
      <div className="line"><span>{t('Ramka')}</span><Switch label={t('Ramka')} checked={Boolean(other.frame)} onChange={(wanted) => changeOther({ frame: wanted ? DEFAULT_FRAME : undefined }, 'frame')} /></div>
      {other.frame && <div className="field"><span>{t('Kolor ramki')}</span><ColorSwatches label={t('Kolor ramki')} colors={KEY_COLORS} value={other.frame} onChange={(frame) => changeOther({ frame }, 'frame')} /></div>}
      <PictureField screen={dial ? 'dial' : 'key'} image={other.image} placing={other.placing} onPlace={(placing, group) => changeOther({ placing }, `placing-${group}`)} onChange={(picture) => changeOther(picture, 'image', pictureMessage(picture))} notify={notify} />
      {typeof editing === 'number' && <button className="button" data-field="remove-when" onClick={() => { changeRules(rules.filter((_, index) => index !== editing), 'when-remove', t('Usunięto wygląd zależny od warunku: {0}', controlName(control))); setEditing('usual'); }}><Trash2 size={18} />{t('Usuń ten wygląd')}</button>}
      {editing === 'on' && look.on && <button className="button" data-field="reset-on" onClick={() => change({ on: undefined }, 'on-reset', t('Usunięto wygląd włączonej funkcji: {0}', controlName(control)))}><RotateCcw size={18} />{t('Jak zwykły wygląd')}</button>}
    </section>
  );
  return (
    <section className="part">
      {together}
      <div className="part-head"><h2>{t('Wygląd')}</h2>{shared && Object.keys(bindings).length > 1 && <small>{t('wspólny dla wszystkich akcji')}</small>}</div>
      {faces}
      <div className="from-theme"><span>{t('Motyw')}: <b>{themeName(theme)}</b><small>{changed.length ? t('Zmienione tutaj: {0}', changed.join(', ')) : t('Bez zmian na tym ekranie')}</small></span>
        {changed.length > 0 ? <button className="button small" data-field="back-to-theme" onClick={() => edit((current) => ({ ...current, looks: { ...current.looks, [key]: backToTheme(current.looks[key] ?? {}) } }), { message: t('Przywrócono wygląd z motywu: {0}', controlName(control)) })}><RotateCcw size={16} />{t('Wróć do motywu')}</button>
          : <button className="button small" data-field="theme" onClick={onTheme}>{t('Otwórz')}</button>}</div>

      {!isSong && <label className="field"><span>{isWidget ? t('Nazwa') : t('Tekst')}</span><textarea className="input caption-input" data-field="label" rows={2} maxLength={160} value={look.label ?? ''} ref={labelField} placeholder={caption} disabled={!hasText} title={isWidget ? undefined : t('Enter zaczyna nową linię. Na ekranie mieści się {0} linii razem z zawijaniem.', MOST_LINES)} onChange={(event) => change({ label: event.target.value || undefined }, 'label')} /></label>}
      {!isSong && hasText && <div className="select live-names"><select className="input" data-field="live-name" aria-label={t('Wstaw wartość, która zmienia się na żywo')} value="" onChange={(event) => insertLive(event.target.value)}>
        <option value="">{t('+ Wartość na żywo')}</option>
        {LIVE_NAMES.map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}
      </select><ChevronDown size={18} /></div>}
      <div className="field"><span>{t('Ikona lub wskaźnik')}</span><div className="menu-anchor content-picker" ref={menu.ref}>
        <button className="input content-button" data-field="content" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
          {show?.type === 'icon' ? <svg viewBox={`0 0 ${show.width} ${show.height}`} width="20" height="20" aria-hidden><path d={show.path} fill="currentColor" /></svg> : !show && action ? <ActionIcon action={action} /> : <ContentIcon size={20} />}
          <span>{show?.type === 'icon' ? t('Ikona {0}', show.name) : t(contentName)}</span><ChevronDown size={18} /></button>
        {menu.open && <div className="menu"><ContentList current={show} onPick={pickContent} /></div>}
      </div></div>
      {isGauge && GAUGE_FORMATS[show.metric] && <div className="field"><span>{t('Wartość')}</span><Segmented label="" value={show.format ?? GAUGE_FORMATS[show.metric]!} options={FORMAT_NAMES.map(([id, name]) => [id, t(name)])} onChange={(format) => change({ show: { ...show, format } }, 'show')} /></div>}
      {isGauge && !(isMenu ? action !== undefined && action.type !== 'screen' : Boolean(bindings.press)) && <div className="field"><span>{t('Co zrobi naciśnięcie')}</span><div className="field-row">
        <button className="button field-button" data-field="gauge-manager" onClick={() => pressGauge({ type: 'app', param: 'taskmgr.exe', name: t('Menedżer zadań') }, t('Naciśnięcie otwiera Menedżer zadań'))}>{t('Menedżer zadań')}</button>
        <button className="button field-button" data-field="gauge-next" onClick={() => pressGauge({ type: 'gauges', param: [...new Set([show.metric, ...GAUGE_SET])].join(' ') }, t('Naciśnięcie pokazuje następny wskaźnik'))}>{t('Następny wskaźnik')}</button></div></div>}
      {isGauge && displays.isMissing(show.metric) && <p className="problem" role="status">{show.metric === 'cpuTemp'
        ? t('Windows nie udostępnia tej temperatury. Zainstaluj bezpłatny LibreHardwareMonitor i włącz w nim Options > Remote Web Server > Run.')
        : t('Ten komputer nie podaje tej wartości.')}</p>}
      {show?.type === 'clock' && <label className="field"><span>{t('Zegar')}</span><div className="select"><select className="input" data-field="clock" value={show.style ?? CLOCK_STYLES[0]} onChange={(event) => change({ show: { ...show, style: event.target.value } }, 'show')}>
        {CLOCK_STYLES.map((name) => <option key={name} value={name}>{t(name)}</option>)}
      </select><ChevronDown size={18} /></div></label>}
      {show?.type === 'clock' && <ZoneField value={show.zone} onChange={(zone) => change({ show: { type: 'clock', ...(show.style ? { style: show.style } : {}), ...(zone ? { zone } : {}), ...(show.zone2 ? { zone2: show.zone2 } : {}) } }, 'show')} />}
      {show?.type === 'clock' && <ZoneField label="Drugie miejsce" empty="Bez drugiego miejsca" value={show.zone2} onChange={(zone2) => { const { zone2: _, ...rest } = show; change({ show: zone2 ? { ...rest, zone2 } : rest }, 'show'); }} />}
      {show?.type === 'timer' && !hasTimer && <p className="problem" role="status">{t('Przypisz akcję Minutnik, Stoper albo Pomodoro, na przykład do dwukliku.')}</p>}
      {covering && <p className="hint">{t('Gdy gra muzyka, ten ekran jest częścią utworu z elementu: {0}. Akcja przycisku działa dalej.', controlName(covering))}</p>}
      {isSong && !dial && !covering && <SongTilePicker profile={profile} control={control} names={names} song={displays.song} onPick={(cols, rows) => change({ show: sizedShow(cols, rows) }, 'show')} />}
      {dialSong && <div className="song-view" data-field="song-view">
        <div className="field"><span>{look.image ? t('Widoczność obrazka w tle') : t('Widoczność okładki')}</span><Slider label="" name={t('Widoczność okładki')} step={5} value={look.seen ?? SEEN} onChange={(seen) => change({ seen }, 'seen')} /></div>
        <div className="field"><span>{t('Widoczność informacji')}</span><Slider label="" name={t('Widoczność informacji')} min={INFO_MIN} step={5} value={look.song?.info ?? 100} onChange={(info) => change({ song: { ...look.song, info } }, 'song-info')} /></div>
        <div className="field"><span>{t('Pokazuj na ekranie')}</span><div className="group-chips" role="group" aria-label={t('Pokazuj na ekranie')}>{SONG_DETAILS.map(([id, name]) => <button key={id} className="chip" data-detail={id} aria-pressed={!hidden.includes(id)} onClick={() => showDetail(id, hidden.includes(id))}>{t(name)}</button>)}</div></div>
        <div className="idle-picture" data-field="idle">
          <PictureField label={t('Obrazek, gdy nic nie gra')} screen="dial" image={look.idle?.image} placing={look.idle?.placing} onPlace={(placing, group) => change({ idle: { ...look.idle, placing } }, `idle-${group}`)} onChange={setIdle} notify={notify} />
          {look.idle?.animation && <div className="line" title={t('Dodaje brakujące klatki, zmieszane z sąsiednich. Widać to na module, nie w podglądzie. Szybki ruch może się lekko rozmywać.')}><span>{t('Płynniejszy ruch')}</span><Switch label={t('Płynniejszy ruch')} checked={Boolean(look.idle.smooth)} onChange={(smooth) => change({ idle: { ...look.idle, smooth: smooth || undefined } }, 'idle-smooth')} /></div>}
        </div>
      </div>}
      {isSong && <p className="hint">{t(dial && look.idle ? 'Okładka, tytuł i wykonawca z programu, który teraz odtwarza. Gdy nic nie gra, widać wybrany obrazek.' : 'Okładka, tytuł i wykonawca z programu, który teraz odtwarza. Gdy nic nie gra, wraca zwykły wygląd.')}</p>}
      {hasIcon && (show || !hasOwnIcon) && <div className="field"><span>{t('Kolor ikony')}</span><ColorSwatches label={t('Kolor ikony')} colors={KEY_COLORS} value={keyColor(action, { ...style, ...look })} onChange={(color) => change({ color }, 'color')} /></div>}
      {isWidget && <div className="field"><span>{t('Kolor wskaźnika')}</span><ColorSwatches label={t('Kolor wskaźnika')} colors={KEY_COLORS} value={look.gaugeColor ?? style.color} onChange={(gaugeColor) => change({ gaugeColor }, 'gaugeColor')} /></div>}

      {tiled ? <Fold title={t('Czcionka i rozmiary')}>
        <div className="field"><span>{t('Kolor tekstu')}</span><ColorSwatches label={t('Kolor tekstu')} colors={KEY_COLORS} value={look.textColor ?? style.textColor} onChange={(textColor) => change({ textColor }, 'textColor')} /></div>
        <div className="field"><span>{t('Rozmiar tekstu')}</span><Slider label="" name={t('Rozmiar tekstu')} min={SIZE_RANGE.min} max={130} step={5} value={Math.min(130, look.textSize ?? 100)} onChange={(textSize) => change({ textSize }, 'textSize')} /></div>
        <FontField value={look.font ?? style.font} onChange={(font) => change({ font }, 'font')} />
        <div className="line"><span>{t('Zaokrąglone rogi tła')}</span><Switch label={t('Zaokrąglone rogi tła')} checked={Boolean(look.round ?? style.round)} onChange={(round) => onSwitch('round', round)} /></div>
      </Fold> : <Fold title={t('Tło, ramka, czcionka i rozmiary')}>
        <BackgroundFields look={look} base={t('Z motywu')} onChange={change} />
        <PictureField label={dialSong ? t('Obrazek zamiast okładki') : undefined} screen={dial ? 'dial' : 'key'} image={look.image} placing={look.placing} onPlace={(placing, group) => change({ placing }, `placing-${group}`)} onChange={setImage} notify={notify} />
        {look.image && !dialSong && (show?.type === 'icon' || (isWidget && !isSong)) && <div className="field"><span>{t('Widoczność obrazka w tle')}</span><Slider label="" name={t('Widoczność obrazka w tle')} step={5} value={look.seen ?? SEEN_UNDER_ICON} onChange={(seen) => change({ seen }, 'seen')} /></div>}
        {look.animation && <div className="line" title={t('Dodaje brakujące klatki, zmieszane z sąsiednich. Widać to na module, nie w podglądzie. Szybki ruch może się lekko rozmywać.')}><span>{t('Płynniejszy ruch')}</span><Switch label={t('Płynniejszy ruch')} checked={Boolean(look.smooth)} onChange={(smooth) => change({ smooth: smooth || undefined }, 'smooth')} /></div>}
        <div className="line"><span>{t('Ramka')}</span><Switch label={t('Ramka')} checked={hasFrame} onChange={(wanted) => change({ frame: wanted ? (style.frame ? undefined : DEFAULT_FRAME) : style.frame ? 'none' : undefined }, 'frame')} /></div>
        {hasFrame && <div className="field"><span>{t('Kolor ramki')}</span><ColorSwatches label={t('Kolor ramki')} colors={KEY_COLORS} value={frame} onChange={(frame) => change({ frame }, 'frame')} /></div>}
        {!dial && <div className="line"><span>{t('Zaokrąglone rogi tła')}</span><Switch label={t('Zaokrąglone rogi tła')} checked={Boolean(look.round ?? style.round)} onChange={(round) => onSwitch('round', round)} /></div>}
        <hr />
        {!dialSong && <div className="line"><span>{isWidget && !isSong ? t('Pokazuj nazwę') : t('Pokazuj tekst')}</span><Switch label={t('Pokazuj tekst')} checked={hasText} onChange={(wanted) => change({ place: wanted ? undefined : 'none' }, 'place')} /></div>}
        {(hasText || isWidget) && <div className="field"><span>{t('Kolor tekstu')}</span><ColorSwatches label={t('Kolor tekstu')} colors={KEY_COLORS} value={look.textColor ?? style.textColor} onChange={(textColor) => change({ textColor }, 'textColor')} /></div>}
        {hasText && <div className="field"><span>{t('Wysokość tekstu na ekranie')}</span><Slider label="" name={t('Wysokość tekstu na ekranie')} unit=" px" min={0} max={side} step={1} value={Math.min(side, look.textY ?? captionMiddle(face))} onChange={(textY) => change({ textY }, 'textY')} /></div>}
        {hasText && <div className="field"><span>{t('Rozmiar tekstu')}</span><Slider label="" name={t('Rozmiar tekstu')} {...SIZE_RANGE} step={5} value={look.textSize ?? style.textSize ?? 100} onChange={(textSize) => change({ textSize }, 'textSize')} /></div>}
        <FontField value={look.font ?? style.font} onChange={(font) => change({ font }, 'font')} />
        {(hasIcon || (isWidget && !isSong)) && <div className="field"><span>{isWidget ? t('Rozmiar wartości') : t('Rozmiar ikony')}</span><Slider label="" name={t('Rozmiar ikony lub wartości')} {...SIZE_RANGE} step={5} value={look.mainSize ?? style.mainSize ?? 100} onChange={(mainSize) => change({ mainSize }, 'mainSize')} /></div>}
        {action && !show && !isWidget && !hasOwnIcon && action.type !== 'record' && !look.image && <div className="line"><span>{t('Wypełniona ikona')}</span><Switch label={t('Wypełniona ikona')} checked={Boolean(look.filled ?? style.filled)} onChange={(filled) => onSwitch('filled', filled)} /></div>}
        {!dial && changed.length > 0 && <button className="button" data-field="new-theme" onClick={() => onNewTheme(look)}><Palette size={18} />{t('Zrób z tego motyw')}</button>}
      </Fold>}
      {!isSong && rules.length < LOOK_RULES && <button className="button quiet" data-field="add-when" onClick={addRule}><Plus size={18} />{t('Inny wygląd, gdy…')}</button>}
      {several && 'start' in several && <button className="button quiet" data-field="several-start" title={t('To samo zrobi kliknięcie przycisku z klawiszem Ctrl.')} onClick={several.start}><SquareStack size={18} />{t('Zmień kilka przycisków naraz')}</button>}
      {!dial && Object.keys(look).length > 0 && <button className="button quiet" data-field="copy-look" onClick={() => onCopyLook(control)}><CopyCheck size={18} />{t('Skopiuj wygląd na inne')}</button>}
    </section>
  );
}
