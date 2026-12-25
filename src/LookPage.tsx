import { useRef, useState, type ReactNode } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import type { DialState } from './dialMenu';
import { readWallpaper } from './faces';
import { ROOT_PAGE, pageName } from './keyPages';
import { faceOf, styleKeys, styleProfile } from './looks';
import type { NameLookup } from './model';
import { DEFAULT_SCREEN } from './moduleLights';
import { turnOf } from './orientation';
import { ScreenFace, type Face } from './ScreenFace';
import type { EditProfile } from './Studio';
import { STYLE_SETS } from './styleSets';
import type { Profile, ScreenDevice, Wallpaper } from './types';
import { Segmented, Slider, Switch } from './ui';
import type { Displays } from './useDisplays';
import { errorText, t } from './i18n';

const KEYS = Array.from({ length: 15 }, (_, index) => `button-${index + 1}`);
const DEFAULT_SHADE = 35;

/** Icons for the preview of a style. */
const SAMPLES = (['play', 'mute', 'screenshot'] as const).map((type) => ({ type }));

export type LookTab = 'screens' | 'light';

interface LookPageProps {
  turnPages: boolean;
  onTurnPages: (on: boolean) => void;
  tab: LookTab;
  onTab: (tab: LookTab) => void;
  /** The modules with the settings of their lights. */
  lighting: ReactNode;
  /** What the screens show now. */
  screens: Profile;
  profile: Profile;
  pageId: string;
  names: NameLookup;
  dialState: DialState;
  displays: Displays;
  editView: EditProfile;
  editProfile: EditProfile;
  notify: (message: string) => void;
}

/** The look of all screens at once. A single key is changed in the Studio. */
export function LookPage({ tab, onTab, lighting, ...screens }: LookPageProps) {
  return (
    <div className="look-page">
      <header><h1>{t('Wygląd i oświetlenie')}</h1><Segmented label="" value={tab} options={[['screens', t('Ekrany')], ['light', t('Podświetlenie')]]} onChange={onTab} /></header>
      <div className="look-content">{tab === 'light' ? lighting : <Screens {...screens} />}</div>
    </div>
  );
}

function Screens({ turnPages, onTurnPages, screens, profile, pageId, names, dialState, displays, editView, editProfile, notify }: Omit<LookPageProps, 'tab' | 'onTab' | 'lighting'>) {
  const [scope, setScope] = useState<'page' | 'profile'>('page');
  const input = useRef<HTMLInputElement>(null);
  const page = pageId === ROOT_PAGE ? profile : profile.pages.find(({ id }) => id === pageId) ?? profile;
  const { wallpaper } = screens;
  const inherited = !page.wallpaper && Boolean(wallpaper);

  const applyStyle = ({ name, style }: typeof STYLE_SETS[number]) => {
    const options = { message: t('Styl: {0}', t(name)), trial: true };
    if (scope === 'page') editView((view) => ({ ...view, looks: styleKeys(view.looks, style) }), options);
    else editProfile((current) => styleProfile(current, style), options);
  };
  const setWallpaper = (next: Wallpaper | undefined, options: Parameters<EditProfile>[1]) => editProfile((current) => {
    const everywhere = scope === 'profile';
    const value = next && { image: next.image, shade: next.shade, ...(everywhere ? { everywhere } : {}) };
    // One picture for the whole profile takes the place of those on single pages.
    if (everywhere) return { ...current, wallpaper: value, pages: current.pages.map(({ wallpaper: _, ...item }) => item) };
    return pageId === ROOT_PAGE ? { ...current, wallpaper: value } : { ...current, pages: current.pages.map((item) => item.id === pageId ? { ...item, wallpaper: value } : item) };
  }, options);
  const load = async (file?: File) => {
    if (!file) return;
    try { setWallpaper({ image: await readWallpaper(file), shade: wallpaper?.shade ?? DEFAULT_SHADE }, { message: t('Ustawiono obraz na wszystkich przyciskach'), trial: true }); } catch (error) { notify(errorText(error)); }
  };

  const setScreen = (device: ScreenDevice, percent: number) => editProfile((current) => ({ ...current, screens: { ...current.screens, [device]: percent } }), { group: `screen:${device}` });

  const turn = turnOf(screens, 'keys');
  const upright = turn % 180 === 0;
  const sample = (style: typeof STYLE_SETS[number]['style'], action: typeof SAMPLES[number]): Face => ({ ...faceOf({ ...profile, dialMenu: false, wallpaper: undefined, turns: {}, orientation: 'landscape', bindings: { 'button-1': { press: action } }, looks: { 'button-1': style } }, 'button-1', dialState, names) });
  return (
    <div className="page">
      <div className="look-columns">
        <div className="look-preview" aria-label={t('Podgląd')}>
          <div className="look-keys" style={{ gridTemplateColumns: `repeat(${upright ? 5 : 3}, 1fr)` }}>
            {KEYS.map((_, place) => {
              const id = KEYS[keyAt(place, turn)];
              return <div key={id} className="look-key"><ScreenFace face={faceOf(screens, id, dialState, names, displays.live(id))} size={72} withImage /></div>;
            })}
          </div>
          <div className="look-dial"><ScreenFace face={faceOf(screens, 'dial', dialState, names, displays.live('dial'))} size={132} withImage /></div>
          <div className="look-brightness">
            <Slider label={t('Jasność przycisków')} value={profile.screens.keys ?? DEFAULT_SCREEN} min={5} onChange={(percent) => setScreen('keys', percent)} />
            <Slider label={t('Jasność Dialu')} value={profile.screens.dial ?? DEFAULT_SCREEN} min={5} onChange={(percent) => setScreen('dial', percent)} />
          </div>
        </div>
        <div className="look-settings">
          <Segmented label={t('Zmień')} value={scope} options={[['page', t('Tę stronę: {0}', pageName(profile, pageId) || 'Folder')], ['profile', t('Cały profil z Dialem')]]} onChange={setScope} />
          <h2>{t('Gotowe style')}</h2>
          <p className="hint">{t('Styl zmienia kolory, ramki i czcionkę. Teksty, obrazki i działanie zostają. Zmianę od razu widać na modułach.')}</p>
          <div className="style-tiles">
            {STYLE_SETS.map((set) => <button key={set.id} data-style={set.id} onClick={() => applyStyle(set)}>
              <span>{SAMPLES.map((action) => <ScreenFace key={action.type} face={sample(set.style, action)} size={44} withImage />)}</span>{t(set.name)}</button>)}
          </div>
          <h2>{t('Jeden obraz na wszystkich przyciskach')}</h2>
          <p className="hint">{t('Obraz rozkłada się na 15 przycisków. Ikony i teksty zostają na wierzchu, a tło stylu się chowa.')}</p>
          <div className="field-row">
            {wallpaper && <img className="wallpaper" src={wallpaper.image} alt="" />}
            <button className="button field-button" data-field="wallpaper" onClick={() => input.current?.click()}><ImagePlus size={18} />{wallpaper ? t('Zmień') : t('Wybierz obrazek')}</button>
            {wallpaper && <button className="button field-button" data-field="no-wallpaper" onClick={() => setWallpaper(undefined, { message: t('Usunięto obraz z przycisków') })} disabled={inherited && scope === 'page'} title={inherited && scope === 'page' ? t('Ten obraz jest wspólny dla całego profilu.') : undefined}><Trash2 size={18} />{t('Usuń')}</button>}
            <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml" hidden onChange={(event) => { void load(event.target.files?.[0]); event.target.value = ''; }} />
          </div>
          {wallpaper && <div className="field"><Slider label={t('Przyciemnienie')} max={90} value={wallpaper.shade} disabled={inherited && scope === 'page'} onChange={(shade) => setWallpaper({ ...wallpaper, shade }, { group: `shade:${scope}:${pageId}` })} /></div>}
          <h2>{t('Ruch')}</h2>
          <div className="group"><div className="row"><span>{t('Animuj zmianę strony i utworu')}<small>{t('Ekrany obracają się jak karty. Działa na modułach w każdym profilu.')}</small></span>
            <Switch label={t('Animuj zmianę strony i utworu')} checked={turnPages} onChange={onTurnPages} /></div></div>
        </div>
      </div>
    </div>
  );
}

/** Which key lies at this place of the picture, counted in rows as the user sees them. */
function keyAt(place: number, turn: number): number {
  if (turn === 180) return 14 - place;
  if (turn === 90) return (2 - place % 3) * 5 + Math.floor(place / 3);
  if (turn === 270) return (place % 3) * 5 + 4 - Math.floor(place / 3);
  return place;
}
