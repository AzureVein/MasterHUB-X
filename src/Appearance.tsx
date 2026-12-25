import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, CircleSlash, Clock, Disc3, Gauge, ImagePlus, RotateCcw, Search, Timer, Trash2, WandSparkles } from 'lucide-react';
import { menuSlots, lookKey } from './dialMenu';
import { readPicture } from './faces';
import { iconFilter } from './iconSearch';
import type { IconEntry } from './iconSet';
import { inDesktopApp, listFonts } from './lib';
import { SIZE_RANGE, changeLook, withStyle } from './looks';
import { KEY_COLORS, actionName, controlName, defaultCaption, gesturesOf, isTimer, keyColor, type NameLookup } from './model';
import { DEFAULT_FONT } from './ScreenFace';
import type { EditProfile } from './Studio';
import type { Gesture, KeyLook, Profile, Show, TextPlace } from './types';
import { ColorSwatches, Segmented, Slider } from './ui';
import type { Displays } from './useDisplays';
import { CLOCK_STYLES, GAUGE_FORMATS, METRICS, type GaugeFormat, type Metric } from './widgets';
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

function PictureField({ screen, image, onChange, notify }: { screen: 'key' | 'dial'; image?: string; onChange: (image?: string) => void; notify: (message: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const load = async (file?: File) => {
    if (!file) return;
    try { onChange(await readPicture(file, screen)); } catch (error) { notify(errorText(error)); }
  };
  return (
    <div className="field"><span>{t('Obrazek w tle')}</span><div className="field-row">
      {image && <img className={`picture ${screen}`} src={image} alt="" />}
      <button className="button field-button" onClick={() => input.current?.click()}><ImagePlus size={18} />{image ? t('Zmień') : t('Wybierz obrazek')}</button>
      {image && <button className="button field-button" onClick={() => onChange(undefined)} aria-label={t('Usuń obrazek')} title={t('Usuń obrazek')}><Trash2 size={18} /></button>}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml" hidden onChange={(event) => { void load(event.target.files?.[0]); event.target.value = ''; }} />
    </div></div>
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

const FORMAT_NAMES: [GaugeFormat, string][] = [['percent', 'Procent'], ['value', 'Liczba'], ['both', 'Oba']];

interface AppearanceProps {
  control: string;
  /** Matters only for the dial with several functions, where each has a look of its own. */
  gesture: Gesture;
  onGesture: (gesture: Gesture) => void;
  profile: Profile;
  names: NameLookup;
  displays: Displays;
  edit: EditProfile;
  notify: (message: string) => void;
}

/** Everything about the screen of one key or of the dial. The action stays as it is. */
export function Appearance({ control, gesture, onGesture, profile, names, displays, edit, notify }: AppearanceProps) {
  const key = lookKey(control, gesture);
  const look = profile.looks[key] ?? {};
  const bindings = profile.bindings[control] ?? {};
  const dial = control === 'dial';
  const isMenu = dial && profile.dialMenu;
  const functions = isMenu ? menuSlots(bindings) : [];
  const action = isMenu ? bindings[gesture] : bindings.press ?? (dial ? bindings.turn : undefined);
  const hasTimer = isMenu ? isTimer(action) : gesturesOf(control).some(([id]) => isTimer(bindings[id]));
  const { show } = look;
  const isGauge = show?.type === 'gauge';
  const isSong = show?.type === 'song';
  const isWidget = isSong || isGauge || show?.type === 'clock' || show?.type === 'timer' || action?.type === 'screen' || (!show && isTimer(action));
  const hasOwnIcon = Boolean(displays.pictureOf(action));
  const hasIcon = show?.type === 'icon' || (!show && !isWidget && action && !look.image);

  const change = (part: Partial<KeyLook>, group: string) => edit((current) => ({ ...current, looks: { ...current.looks, [key]: changeLook(current.looks[key], part) } }), { group: `${group}:${key}` });
  const setImage = (image?: string) => edit((current) => ({ ...current, looks: { ...current.looks, [key]: changeLook(current.looks[key], { image }) } }), { message: image ? t('Ustawiono obrazek: {0}', controlName(control)) : t('Usunięto obrazek: {0}', controlName(control)) });
  const reset = () => edit((current) => {
    const { [key]: _, ...looks } = current.looks;
    return { ...current, looks };
  }, { message: t('Przywrócono domyślny wygląd: {0}', controlName(control)) });
  const styleAll = () => edit((current) => ({
    ...current, looks: { ...current.looks, ...Object.fromEntries(Array.from({ length: 15 }, (_, index) => `button-${index + 1}`).map((id) => [id, withStyle(current.looks[id], look)])) },
  }), { message: t('Ustawiono styl wszystkich przycisków na tej stronie') });

  if (isMenu && !action) return <p className="hint">{t('Najpierw dodaj funkcję w zakładce Akcje.')}</p>;
  const places: [TextPlace, string][] = [['top', t('Góra')], ...(isWidget ? [] : [['middle', t('Środek')] as [TextPlace, string]]), ['bottom', t('Dół')], ['none', t('Brak')]];
  const place = look.place === 'middle' && isWidget ? 'top' : look.place ?? (isWidget && !isSong ? 'top' : 'bottom');
  const caption = isWidget ? t('Domyślny') : !action || look.image || show?.type === 'none' ? t('Bez tekstu') : dial ? actionName(action.type) : defaultCaption(action, names);
  const hasText = look.place !== 'none';
  return (
    <>
      {isMenu && <label className="field"><span>{t('Wygląd funkcji')}</span><div className="select"><select className="input" value={gesture} onChange={(event) => onGesture(event.target.value as Gesture)}>
        {functions.map((slot, index) => <option key={slot} value={slot}>{index + 1}. {actionName(bindings[slot]!.type)}</option>)}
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

      {isSong && <p className="hint">{t('Okładka, tytuł i wykonawca z programu, który teraz odtwarza. Gdy nic nie gra, wraca zwykły wygląd.')}</p>}
      {!isSong && <label className="field"><span>{isWidget ? t('Nazwa') : t('Tekst')}</span><input className="input" data-field="label" maxLength={24} value={look.label ?? ''} placeholder={caption} disabled={!hasText} onChange={(event) => change({ label: event.target.value || undefined }, 'label')} /></label>}
      <div className="field"><span>{t('Miejsce tekstu')}</span><Segmented label="" value={place} options={places} onChange={(value) => change({ place: value }, 'place')} /></div>
      <FontField value={look.font} onChange={(font) => change({ font }, 'font')} />
      {hasText && <div className="field"><span>{t('Rozmiar tekstu')}</span><Slider label="" name={t('Rozmiar tekstu')} {...SIZE_RANGE} step={5} value={look.textSize ?? 100} onChange={(textSize) => change({ textSize }, 'textSize')} /></div>}
      {(hasIcon || (isWidget && !isSong)) && <div className="field"><span>{isWidget ? t('Rozmiar wartości') : t('Rozmiar ikony')}</span><Slider label="" name={t('Rozmiar ikony lub wartości')} {...SIZE_RANGE} step={5} value={look.mainSize ?? 100} onChange={(mainSize) => change({ mainSize }, 'mainSize')} /></div>}
      {hasIcon && (show || !hasOwnIcon) && <div className="field"><span>{t('Kolor ikony')}</span><ColorSwatches label={t('Kolor ikony')} colors={KEY_COLORS} value={keyColor(action, look)} onChange={(color) => change({ color }, 'color')} /></div>}
      {isWidget && (!isSong || dial) && <div className="field"><span>{t('Kolor wskaźnika')}</span><ColorSwatches label={t('Kolor wskaźnika')} colors={KEY_COLORS} value={look.gaugeColor} onChange={(gaugeColor) => change({ gaugeColor }, 'gaugeColor')} /></div>}
      {(hasText || isWidget) && <div className="field"><span>{t('Kolor tekstu')}</span><ColorSwatches label={t('Kolor tekstu')} colors={KEY_COLORS} value={look.textColor} onChange={(textColor) => change({ textColor }, 'textColor')} /></div>}
      <PictureField screen={dial ? 'dial' : 'key'} image={look.image} onChange={setImage} notify={notify} />
      <div className="look-buttons">
        {!dial && <button className="button field-button" data-field="style-all" onClick={styleAll}>{t('Ten styl na wszystkie przyciski')}</button>}
        {Object.keys(look).length > 0 && <button className="button field-button" data-field="reset" onClick={reset}><RotateCcw size={18} />{t('Domyślny wygląd')}</button>}
      </div>
    </>
  );
}
