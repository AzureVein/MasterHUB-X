import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, CircleSlash, Clock, Disc3, Gauge, ImagePlus, RotateCcw, Search, Timer, Trash2, WandSparkles } from 'lucide-react';
import { menuSlots, lookKey, type DialState } from './dialMenu';
import { MOST_LINES } from './caption';
import { readPicture } from './faces';
import { iconFilter } from './iconSearch';
import type { IconEntry } from './iconSet';
import { inDesktopApp, listFonts } from './lib';
import { SIZE_RANGE, changeLook, faceOf, withStyle } from './looks';
import { KEY_COLORS, actionTitle, controlName, defaultCaption, gesturesOf, hasState, isTimer, keyColor, type NameLookup } from './model';
import { DEFAULT_FONT, ScreenFace, captionMiddle } from './ScreenFace';
import { SCREEN_SIZE } from './screenSize';
import { keepAnimation } from './animations';
import type { EditProfile } from './Studio';
import type { Gesture, KeyLook, Profile, Show, Placing } from './types';
import { ColorSwatches, Segmented, Slider, Switch } from './ui';
import type { Displays } from './useDisplays';
import { CLOCK_STYLES, GAUGE_FORMATS, METRICS, type GaugeFormat, type Metric } from './widgets';
import { PlacingField } from './PlacingField';
import { errorText, t } from './i18n';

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
const SECTIONS: [Section, string][] = [['contents', 'Wskaźniki i zegar'], ['icons', 'Ikony'], ['brands', 'Logo programów']];

/** What the chosen screen can show. Takes the place of the action library. */
export function ContentLibrary({ current, onPick }: { current?: Show; onPick: (show: Show | undefined, name: string) => void }) {
  const [section, setSection] = useState<Section>(current?.type === 'icon' ? 'icons' : 'contents');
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
    <section className="drawer" aria-label={t('Zawartość ekranu')}>
      <div className="drawer-head">
        <h2>{t('Co pokazać')}</h2>
        {SECTIONS.map(([id, name]) => <button key={id} className="chip" data-section={id} aria-pressed={section === id} onClick={() => { setSection(id); start(); }}>{t(name)}</button>)}
        <label className="search"><Search size={18} /><input className="input" value={search} onChange={(event) => { setSearch(event.target.value); start(); }} placeholder={section === 'contents' ? t('Szukaj') : t('np. muzyka')} aria-label={t('Szukaj')} /></label>
      </div>
      <div key={section} className={section === 'contents' ? 'tiles' : 'tiles icon-tiles'} onScroll={({ currentTarget: list }) => { if (list.scrollHeight - list.scrollTop - list.clientHeight < 300 && limit < icons.length) setLimit(limit + ICONS_AT_ONCE); }}>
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
    </section>
  );
}

function PictureField({ screen, image, placing = {}, onChange, onPlace, notify }: { screen: 'key' | 'dial'; image?: string; placing?: Placing; onChange: (picture: Pick<KeyLook, 'image' | 'animation' | 'placing'>) => void; onPlace: (placing: Placing, group: string) => void; notify: (message: string) => void }) {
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
    <><div className="field"><span>{t('Obrazek w tle')}</span><div className="field-row">
      {image && <img className={`picture ${screen}`} src={image} alt="" />}
      <button className="button field-button" onClick={() => input.current?.click()}><ImagePlus size={18} />{image ? t('Zmień') : t('Wybierz obrazek')}</button>
      {image && <button className="button field-button" onClick={() => onChange({ image: undefined, placing: undefined, animation: undefined })} aria-label={t('Usuń obrazek')} title={t('Usuń obrazek')}><Trash2 size={18} /></button>}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml" hidden onChange={(event) => { void load(event.target.files?.[0]); event.target.value = ''; }} />
    </div></div>
    {image && <PlacingField image={image} value={placing} width={SCREEN_SIZE[screen]} height={SCREEN_SIZE[screen]} round={screen === 'dial'} onChange={onPlace} />}</>
  );
}

function FontField({ value, onChange }: { value?: string; onChange: (font?: string) => void }) {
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
const FILL_COLORS: [string, string][] = [['#6a3fd8', 'Fioletowy'], ['#2456c4', 'Niebieski'], ['#0f766e', 'Zielony'], ['#b45309', 'Żółty'], ['#b3202c', 'Czerwony'], ['#262230', 'Szary']];
type FillKind = 'none' | 'color' | 'gradient';

/** Background and frame, of the usual look or of the active function. */
function BackgroundFields({ look, frame = { round: true }, onChange }: { look: KeyLook; /** What comes with a new frame. */ frame?: Partial<KeyLook>; onChange: (part: Partial<KeyLook>, group: string) => void }) {
  const kind: FillKind = !look.fill ? 'none' : look.fill2 ? 'gradient' : 'color';
  const choose = (next: FillKind) => onChange({ fill: next === 'none' ? undefined : look.fill ?? FILL_COLORS[0][0], fill2: next === 'gradient' ? '#e0457b' : undefined }, 'fill');
  return <>
    <div className="field"><span>{t('Rodzaj tła')}</span><Segmented label="" value={kind} options={[['none', t('Brak')], ['color', t('Kolor')], ['gradient', t('Przejście')]]} onChange={choose} /></div>
    {look.fill && <div className="field"><span>{look.fill2 ? t('Kolor początkowy') : t('Kolor tła')}</span><ColorSwatches label={t('Kolor tła')} colors={FILL_COLORS} value={look.fill} onChange={(fill) => onChange({ fill }, 'fill')} /></div>}
    {look.fill2 && <div className="field"><span>{t('Kolor końcowy')}</span><ColorSwatches label={t('Kolor końcowy')} colors={FILL_COLORS} value={look.fill2} onChange={(fill2) => onChange({ fill2 }, 'fill')} /></div>}
    <div className="row-switch"><span>{t('Ramka')}</span><Switch label={t('Ramka')} checked={Boolean(look.frame)} onChange={(on) => onChange({ ...(on ? frame : {}), frame: on ? '#a98bff' : undefined }, 'frame')} /></div>
    {look.frame && <div className="field"><span>{t('Kolor ramki')}</span><ColorSwatches label={t('Kolor ramki')} colors={KEY_COLORS} value={look.frame} onChange={(frame) => onChange({ frame }, 'frame')} /></div>}
  </>;
}

const FORMAT_NAMES: [GaugeFormat, string][] = [['percent', 'Procent'], ['value', 'Liczba'], ['both', 'Oba']];

interface AppearanceProps {
  control: string;
  /** Matters only for the dial with several functions, where each has a look of its own. */
  gesture: Gesture;
  onGesture: (gesture: Gesture) => void;
  profile: Profile;
  names: NameLookup;
  displays: Displays;
  state: DialState;
  edit: EditProfile;
  notify: (message: string) => void;
}

/** Everything about the screen of one key or of the dial. The action stays as it is. */
export function Appearance({ control, gesture, onGesture, profile, names, displays, state, edit, notify }: AppearanceProps) {
  const key = lookKey(control, gesture);
  const look = profile.looks[key] ?? {};
  const bindings = profile.bindings[control] ?? {};
  const dial = control === 'dial';
  const isMenu = dial && profile.dialMenu;
  const functions = isMenu ? menuSlots(bindings) : [];
  const action = isMenu ? bindings[gesture] : bindings.press ?? (dial ? bindings.turn : undefined);
  const hasTimer = isMenu ? isTimer(action) : gesturesOf(control).some(([id]) => isTimer(bindings[id]));
  const { show } = look;
  const [editing, setEditing] = useState<'usual' | 'on'>('usual');
  const withOn = hasState(action) && (!show || show.type === 'icon' || show.type === 'none');
  const live = displays.live(control, state);
  const face = faceOf(profile, control, state, names, live);
  const isGauge = show?.type === 'gauge';
  const isSong = show?.type === 'song';
  const isWidget = isSong || isGauge || show?.type === 'clock' || show?.type === 'timer' || action?.type === 'screen' || (!show && isTimer(action));
  const hasOwnIcon = Boolean(displays.pictureOf(action));
  const hasIcon = show?.type === 'icon' || (!show && !isWidget && action && !look.image);

  const change = (part: Partial<KeyLook>, group: string, message?: string) => edit((current) => ({ ...current, looks: { ...current.looks, [key]: changeLook(current.looks[key], part) } }), { group: `${group}:${key}`, message });
  const { on = {} } = look;
  const changeOn = (part: Partial<KeyLook>, group: string, message?: string) => {
    const { on: _, ...next } = changeLook(on, part);
    change({ on: Object.keys(next).length ? next : undefined }, `on-${group}`, message);
  };
  const setImage = ({ image, ...rest }: Pick<KeyLook, 'image' | 'animation' | 'placing'>) => edit((current) => ({ ...current, looks: { ...current.looks, [key]: changeLook(current.looks[key], { image, ...rest }) } }), { message: image ? t('Ustawiono obrazek: {0}', controlName(control)) : t('Usunięto obrazek: {0}', controlName(control)) });
  const reset = () => edit((current) => {
    const { [key]: _, ...looks } = current.looks;
    return { ...current, looks };
  }, { message: t('Przywrócono domyślny wygląd: {0}', controlName(control)) });
  const styleAll = () => edit((current) => ({
    ...current, looks: { ...current.looks, ...Object.fromEntries(Array.from({ length: 15 }, (_, index) => `button-${index + 1}`).map((id) => [id, withStyle(current.looks[id], look)])) },
  }), { message: t('Ustawiono styl wszystkich przycisków na tej stronie') });

  if (isMenu && !action) return <p className="hint">{t('Najpierw dodaj funkcję w zakładce Akcje.')}</p>;
  const caption = isWidget ? t('Domyślny') : !action || look.image || show?.type === 'none' ? t('Bez tekstu') : dial ? actionTitle(action) : defaultCaption(action, names);
  const hasText = look.place !== 'none';
  const side = SCREEN_SIZE[dial ? 'dial' : 'key'];
  const states = withOn && <Segmented label="" value={editing} options={[['usual', t('Zwykły wygląd')], ['on', t('Gdy włączone')]]} onChange={setEditing} />;
  if (withOn && editing === 'on') return (
    <>
      {states}
      <div className="on-preview"><ScreenFace face={faceOf(profile, control, state, names, { ...live, widget: undefined, status: 'on' })} size={74} withImage /><p className="hint">{t('Tak wygląda ekran, gdy funkcja jest włączona. Czego tu nie zmienisz, zostaje ze zwykłego wyglądu.')}</p></div>
      <label className="field"><span>{t('Tekst')}</span><textarea className="input caption-input" data-field="on-label" rows={2} maxLength={160} value={on.label ?? ''} placeholder={look.label ?? caption} onChange={(event) => changeOn({ label: event.target.value || undefined }, 'label')} /></label>
      <BackgroundFields look={on} frame={{}} onChange={changeOn} />
      <div className="field"><span>{t('Kolor ikony')}</span><ColorSwatches label={t('Kolor ikony')} colors={KEY_COLORS} value={on.color ?? keyColor(action, look)} onChange={(color) => changeOn({ color }, 'color')} /></div>
      <div className="field"><span>{t('Kolor tekstu')}</span><ColorSwatches label={t('Kolor tekstu')} colors={KEY_COLORS} value={on.textColor ?? look.textColor} onChange={(textColor) => changeOn({ textColor }, 'textColor')} /></div>
      <PictureField screen={dial ? 'dial' : 'key'} image={on.image} placing={on.placing} onPlace={(placing, group) => changeOn({ placing }, `placing-${group}`)} onChange={(picture) => changeOn(picture, 'image', picture.image ? t('Ustawiono obrazek: {0}', controlName(control)) : t('Usunięto obrazek: {0}', controlName(control)))} notify={notify} />
      {look.on && <div className="look-buttons"><button className="button field-button" data-field="reset-on" onClick={() => change({ on: undefined }, 'on-reset', t('Usunięto wygląd włączonej funkcji: {0}', controlName(control)))}><RotateCcw size={18} />{t('Jak zwykły wygląd')}</button></div>}
    </>
  );
  return (
    <>
      {states}
      {isMenu && <label className="field"><span>{t('Wygląd funkcji')}</span><div className="select"><select className="input" value={gesture} onChange={(event) => onGesture(event.target.value as Gesture)}>
        {functions.map((slot, index) => <option key={slot} value={slot}>{index + 1}. {actionTitle(bindings[slot]!)}</option>)}
      </select><ChevronDown size={18} /></div></label>}

      {isGauge && <label className="field"><span>{t('Wskaźnik')}</span><div className="select"><select className="input" data-field="metric" value={show.metric} onChange={(event) => change({ show: { type: 'gauge', metric: event.target.value as Metric } }, 'show')}>
        {Object.entries(METRICS).map(([id, [name]]) => <option key={id} value={id}>{t(name)}</option>)}
      </select><ChevronDown size={18} /></div></label>}
      {isGauge && GAUGE_FORMATS[show.metric] && <div className="field"><span>{t('Wartość')}</span><Segmented label="" value={show.format ?? GAUGE_FORMATS[show.metric]!} options={FORMAT_NAMES.map(([id, name]) => [id, t(name)])} onChange={(format) => change({ show: { ...show, format } }, 'show')} /></div>}
      {isGauge && displays.isMissing(show.metric) && <p className="problem" role="status">{show.metric === 'cpuTemp'
        ? t('Windows nie udostępnia tej temperatury. Zainstaluj bezpłatny LibreHardwareMonitor i włącz w nim Options > Remote Web Server > Run.')
        : t('Ten komputer nie podaje tej wartości.')}</p>}
      {show?.type === 'clock' && <label className="field"><span>{t('Zegar')}</span><div className="select"><select className="input" data-field="clock" value={show.style ?? CLOCK_STYLES[0]} onChange={(event) => change({ show: { type: 'clock', style: event.target.value } }, 'show')}>
        {CLOCK_STYLES.map((name) => <option key={name} value={name}>{t(name)}</option>)}
      </select><ChevronDown size={18} /></div></label>}
      {show?.type === 'timer' && !hasTimer && <p className="problem" role="status">{t('Przypisz akcję Minutnik albo Stoper w zakładce Akcje, na przykład do dwukliku.')}</p>}

      <h2>{t('Tekst i ikona')}</h2>
      {isSong && <p className="hint">{t('Okładka, tytuł i wykonawca z programu, który teraz odtwarza. Gdy nic nie gra, wraca zwykły wygląd.')}</p>}
      {!isSong && <label className="field"><span>{isWidget ? t('Nazwa') : t('Tekst')}</span><textarea className="input caption-input" data-field="label" rows={2} maxLength={160} value={look.label ?? ''} placeholder={caption} disabled={!hasText} onChange={(event) => change({ label: event.target.value || undefined }, 'label')} />
        {!isWidget && <small className="hint">{t('Enter zaczyna nową linię. Na ekranie mieści się {0} linii razem z zawijaniem.', MOST_LINES)}</small>}</label>}
      <div className="row-switch"><span>{isWidget && !isSong ? t('Pokazuj nazwę') : t('Pokazuj tekst')}</span><Switch label={t('Pokazuj tekst')} checked={hasText} onChange={(on) => change({ place: on ? undefined : 'none' }, 'place')} /></div>
      {hasText && <div className="field"><span>{t('Wysokość tekstu na ekranie')}</span><Slider label="" name={t('Wysokość tekstu na ekranie')} unit=" px" min={0} max={side} step={1} value={Math.min(side, look.textY ?? captionMiddle(face))} onChange={(textY) => change({ textY }, 'textY')} /></div>}
      <FontField value={look.font} onChange={(font) => change({ font }, 'font')} />
      {hasText && <div className="field"><span>{t('Rozmiar tekstu')}</span><Slider label="" name={t('Rozmiar tekstu')} {...SIZE_RANGE} step={5} value={look.textSize ?? 100} onChange={(textSize) => change({ textSize }, 'textSize')} /></div>}
      {(hasIcon || (isWidget && !isSong)) && <div className="field"><span>{isWidget ? t('Rozmiar wartości') : t('Rozmiar ikony')}</span><Slider label="" name={t('Rozmiar ikony lub wartości')} {...SIZE_RANGE} step={5} value={look.mainSize ?? 100} onChange={(mainSize) => change({ mainSize }, 'mainSize')} /></div>}
      {action && !show && !isWidget && !hasOwnIcon && action.type !== 'record' && !look.image && <div className="row-switch"><span>{t('Wypełniona ikona')}</span><Switch label={t('Wypełniona ikona')} checked={Boolean(look.filled)} onChange={(filled) => change({ filled: filled || undefined }, 'filled')} /></div>}
      {hasIcon && (show || !hasOwnIcon) && <div className="field"><span>{t('Kolor ikony')}</span><ColorSwatches label={t('Kolor ikony')} colors={KEY_COLORS} value={keyColor(action, look)} onChange={(color) => change({ color }, 'color')} /></div>}
      {isWidget && (!isSong || dial) && <div className="field"><span>{t('Kolor wskaźnika')}</span><ColorSwatches label={t('Kolor wskaźnika')} colors={KEY_COLORS} value={look.gaugeColor} onChange={(gaugeColor) => change({ gaugeColor }, 'gaugeColor')} /></div>}
      {(hasText || isWidget) && <div className="field"><span>{t('Kolor tekstu')}</span><ColorSwatches label={t('Kolor tekstu')} colors={KEY_COLORS} value={look.textColor} onChange={(textColor) => change({ textColor }, 'textColor')} /></div>}
      <h2>{t('Tło')}</h2>
      <BackgroundFields look={look} onChange={change} />
      <PictureField screen={dial ? 'dial' : 'key'} image={look.image} placing={look.placing} onPlace={(placing, group) => change({ placing }, `placing-${group}`)} onChange={setImage} notify={notify} />
      {!dial && <div className="row-switch"><span>{t('Zaokrąglone rogi tła')}</span><Switch label={t('Zaokrąglone rogi tła')} checked={Boolean(look.round)} onChange={(round) => change({ round: round || undefined }, 'round')} /></div>}
      {look.animation && <><div className="row-switch"><span>{t('Płynniejszy ruch')}</span><Switch label={t('Płynniejszy ruch')} checked={Boolean(look.smooth)} onChange={(smooth) => change({ smooth: smooth || undefined }, 'smooth')} /></div>
        <p className="hint">{t('Dodaje brakujące klatki, zmieszane z sąsiednich. Widać to na module, nie w podglądzie. Szybki ruch może się lekko rozmywać.')}</p></>}
      <div className="look-buttons">
        {!dial && <button className="button field-button" data-field="style-all" onClick={styleAll}>{t('Ten styl na wszystkie przyciski')}</button>}
        {Object.keys(look).length > 0 && <button className="button field-button" data-field="reset" onClick={reset}><RotateCcw size={18} />{t('Domyślny wygląd')}</button>}
      </div>
    </>
  );
}
