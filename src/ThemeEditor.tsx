import { ArrowLeft, Undo2 } from 'lucide-react';
import { FontField } from './Appearance';
import { BackdropFields } from './BackdropFields';
import { t } from './i18n';
import { LightFields, LoweredNote } from './LightFields';
import { SIZE_RANGE } from './looks';
import { KEY_COLORS } from './model';
import type { ModuleLevels } from './moduleLights';
import { turnOf } from './orientation';
import { THEME_PARTS, lightsOfScene, sameTheme, themeName } from './themes';
import type { KeyStyle, Profile, Theme, ThemePart } from './types';
import { ColorSwatches, Segmented, Slider, Switch } from './ui';
import { PANEL } from './wallpaper';

const PARTS: Record<ThemePart, [tab: string, changes: string]> = {
  background: ['Tło', 'Ten motyw zmienia tło'], keys: ['Przyciski', 'Ten motyw zmienia styl przycisków'], dial: ['Dial', 'Ten motyw zmienia Dial'], lights: ['Światło', 'Ten motyw zmienia światło'],
};
function KeyFields({ value, onChange }: { value: KeyStyle; onChange: (value: KeyStyle, group?: string) => void }) {
  const change = (part: Partial<KeyStyle>, group?: string) => onChange(Object.fromEntries(Object.entries({ ...value, ...part }).filter(([, item]) => item !== undefined && item !== false)), group);
  return (
    <>
      <section className="part"><h2>{t('Ikona')}</h2>
        <Segmented label="" value={value.color ? 'one' : 'own'} options={[['own', t('Kolory akcji')], ['one', t('Jeden kolor')]]} onChange={(kind) => change({ color: kind === 'one' ? '#ffffff' : undefined })} />
        {value.color && <div className="field"><span>{t('Kolor ikony')}</span><ColorSwatches label={t('Kolor ikony')} colors={KEY_COLORS} value={value.color} onChange={(color) => change({ color }, 'color')} /></div>}
        <div className="line"><span>{t('Wypełniona ikona')}</span><Switch label={t('Wypełniona ikona')} checked={Boolean(value.filled)} onChange={(filled) => change({ filled })} /></div>
        <div className="field"><span>{t('Rozmiar ikony')}</span><Slider label="" name={t('Rozmiar ikony')} {...SIZE_RANGE} step={5} value={value.mainSize ?? 100} onChange={(size) => change({ mainSize: size === 100 ? undefined : size }, 'mainSize')} /></div></section>
      <section className="part"><h2>{t('Tekst')}</h2>
        <div className="field"><span>{t('Kolor tekstu')}</span><ColorSwatches label={t('Kolor tekstu')} colors={KEY_COLORS} value={value.textColor} onChange={(textColor) => change({ textColor }, 'textColor')} /></div>
        <FontField value={value.font} onChange={(font) => change({ font })} />
        <div className="field"><span>{t('Rozmiar tekstu')}</span><Slider label="" name={t('Rozmiar tekstu')} {...SIZE_RANGE} step={5} value={value.textSize ?? 100} onChange={(size) => change({ textSize: size === 100 ? undefined : size }, 'textSize')} /></div></section>
      <section className="part"><h2>{t('Krawędź')}</h2>
        <div className="line"><span>{t('Zaokrąglone rogi tła')}</span><Switch label={t('Zaokrąglone rogi tła')} checked={Boolean(value.round)} onChange={(round) => change({ round })} /></div>
        <div className="line"><span>{t('Ramka')}</span><Switch label={t('Ramka')} checked={Boolean(value.frame)} onChange={(on) => change({ frame: on ? '#a98bff' : undefined })} /></div>
        {value.frame && <div className="field"><span>{t('Kolor ramki')}</span><ColorSwatches label={t('Kolor ramki')} colors={KEY_COLORS} value={value.frame} onChange={(frame) => change({ frame }, 'frame')} /></div>}</section>
      <p className="hint">{t('Kolor włączonej funkcji i nagrywania zostaje widoczny w każdym motywie.')}</p>
    </>
  );
}

interface ThemeEditorProps {
  theme: Theme;
  /** The theme as it was when the editor was opened. */
  before: Theme;
  /** The ready theme that this one was at first. */
  original?: Theme;
  profile: Profile;
  part: ThemePart;
  onPart: (part: ThemePart) => void;
  /** The clicked key, which may also get a look of its own. */
  oneKey?: { name: string; open: () => void };
  light: string;
  onLight: (target: string) => void;
  onChange: (theme: Theme, options?: { message?: string; group?: string }) => void;
  onClose: () => void;
  /** Tells how the modules are turned. */
  screens: Profile;
  levels: ModuleLevels;
  onLevels: (levels: ModuleLevels) => void;
  notify: (message: string) => void;
}

const sameLights = (one: Theme['lights'], other: Theme['lights']) => JSON.stringify(Object.entries(one).sort()) === JSON.stringify(Object.entries(other).sort());

/** Every change is saved at once and shown on the modules. */
export function ThemeEditor({ theme, before, original, profile, part, onPart, oneKey, light, onLight, onChange, onClose, screens, levels, onLevels, notify }: ThemeEditorProps) {
  const change = (value: Partial<Theme>, group?: string) => onChange({ ...theme, ...value }, group ? { group: `theme:${theme.id}:${group}` } : undefined);
  const isGeneral = profile.theme === theme.id;
  const [tab, changes] = PARTS[part];
  const on = isGeneral || theme.parts[part];
  const { dial } = theme;
  const size: [number, number] = turnOf(screens, 'keys') % 180 ? [PANEL.height, PANEL.width] : [PANEL.width, PANEL.height];
  const name = themeName(theme);
  return (
    <>
      <header className="side-head edit"><button className="icon-button" data-field="close-theme" title={t('Wróć do motywów')} aria-label={t('Wróć do motywów')} onClick={onClose}><ArrowLeft size={18} /></button>
        <input className="input" data-field="theme-name" aria-label={t('Nazwa motywu')} maxLength={60} value={name} onChange={(event) => change({ name: event.target.value }, 'name')} onBlur={() => { if (!theme.name.trim()) change({ name: original?.name ?? t('Nowy motyw') }, 'name'); }} /></header>
      <div className="tabs side-tabs" role="tablist">{THEME_PARTS.map((id) => <button key={id} className="tab" role="tab" data-part={id} aria-selected={part === id} aria-current={part === id || undefined} onClick={() => onPart(id)}>{t(PARTS[id][0])}</button>)}</div>
      <div className="side-scroll" key={part} aria-label={t(tab)}>
        {!isGeneral && <div className="line"><span>{t(changes)}{!on && <small className="hint">{t('Strona weźmie tę część z motywu ogólnego.')}</small>}</span><Switch label={t(changes)} checked={on} onChange={(checked) => change({ parts: { ...theme.parts, [part]: checked } })} /></div>}
        {part === 'keys' && oneKey && <div className="from-theme"><span>{t('Zmieniasz wygląd wszystkich przycisków.')}</span><button className="button small" data-field="one-key" onClick={oneKey.open}>{t('Zmień tylko: {0}', oneKey.name)}</button></div>}
        {on && part === 'background' && <BackdropFields value={theme.background} size={size} onChange={(background, group) => change({ background }, group && `background-${group}`)} lit={(scene) => sameLights(theme.lights, lightsOfScene(scene))} onLights={(scene) => change({ lights: lightsOfScene(scene), parts: { ...theme.parts, lights: true } })} notify={notify} />}
        {on && part === 'keys' && <KeyFields value={theme.keys} onChange={(keys, group) => change({ keys }, group && `keys-${group}`)} />}
        {on && part === 'dial' && <>
          <div className="line"><span>{t('Tak jak przyciski')}</span><Switch label={t('Tak jak przyciski')} checked={dial.same} onChange={(same) => change({ dial: { ...dial, same } })} /></div>
          {!dial.same && <><div className="field"><span>{t('Kolor ikony i tekstu')}</span><ColorSwatches label={t('Kolor ikony i tekstu')} colors={KEY_COLORS} value={dial.color ?? KEY_COLORS[0][0]} onChange={(color) => change({ dial: { ...dial, color } }, 'dial-color')} /></div>
            <h2>{t('Tło')}</h2><BackdropFields dial value={dial.background} size={[240, 240]} onChange={(background, group) => change({ dial: { ...dial, background } }, group && `dial-${group}`)} notify={notify} /></>}
        </>}
        {on && part === 'lights' && <><LoweredNote levels={levels} onLevels={onLevels} /><LightFields lights={theme.lights} onChange={(lights, group) => change({ lights }, group && `light-${group}`)} target={light} onTarget={onLight} profile={profile} /></>}
      </div>
      <footer className="side-foot"><span className="note"><small>{isGeneral ? t('Motyw ogólny') : t('Zmiany zapisują się same')}</small></span>
        <button className="button" data-field="revert-theme" disabled={sameTheme(before, theme) && before.name === theme.name} onClick={() => onChange(before, { message: t('Cofnięto zmiany w motywie: {0}', themeName(before)) })}><Undo2 size={18} />{t('Cofnij zmiany')}</button>
        <button className="button primary" data-field="theme-done" onClick={onClose}>{t('Gotowe')}</button></footer>
    </>
  );
}
