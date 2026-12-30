import { useRef, useState } from 'react';
import { Copy, Download, Ellipsis, Images, Pencil, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { animationsOf, exportTheme, importTheme } from './storage';
import { takeAnimations, withAnimations } from './animations';
import { errorText, t } from './i18n';
import { inDesktopApp, openProfilesFile, saveProfilesFile } from './lib';
import { EFFECT } from './light';
import { faceOf } from './looks';
import type { ThemeProps } from './LookPage';
import type { NameLookup } from './model';
import { freeName } from './names';
import { ScreenFace } from './ScreenFace';
import { BASIC, allBackToTheme, dropTheme, handMade, newTheme, ownTheme, pageTree, readyTheme, sameTheme, skinOf, themeBy, themeGroups, themeId, themeName, themesOf } from './themes';
import { seasonOf } from './seasons';
import type { EditProfile, KeyLook, Light, Profile, Theme } from './types';
import { useMenu } from './ui';

/** Keys from the middle of the module, so that a picture shows its middle too. */
const SAMPLES = [['button-7', 'play'], ['button-8', 'mute'], ['button-9', 'screenshot']] as const;

/** The light of the modules as one strip. */
export function lightStrip(light?: Light): string {
  if (!light || light.effect === EFFECT.off) return 'var(--edge-strong)';
  if (([EFFECT.rainbow, EFFECT.cycle, EFFECT.random, EFFECT.shimmer] as number[]).includes(light.effect)) return 'linear-gradient(90deg, #f33, #fb0, #3d6, #3bf, #84f, #f4a)';
  return ([EFFECT.gradient, EFFECT.position, EFFECT.level, EFFECT.music] as number[]).includes(light.effect) ? `linear-gradient(90deg, ${light.color}, ${light.color2})` : light.color;
}

/** Three keys and the light of a theme. */
export function ThemeSample({ theme, general, profile, names, size = 44 }: { theme: Theme; general: Theme; profile: Profile; names: NameLookup; size?: number }) {
  const { skin, lights } = skinOf(theme, general);
  const sample: Profile = { ...profile, skin, dialMenu: false, turns: {}, orientation: 'landscape', looks: {}, bindings: Object.fromEntries(SAMPLES.map(([id, type]) => [id, { press: { type } }])) };
  return <><span className="samples">{SAMPLES.map(([id]) => <ScreenFace key={id} face={faceOf(sample, id, { index: 0, active: false }, names)} size={size} withImage />)}</span><i className="lamp" style={{ background: lightStrip(lights.base ?? Object.values(lights)[0]) }} /></>;
}

interface ThemeListProps extends ThemeProps {
  /** Name of the open page. */
  page: string;
  looks: Record<string, KeyLook>;
  editView: EditProfile;
  /** The theme that the modules show. */
  chosen: Theme;
  /** Id of the theme of the open page. */
  used: string;
  onChoose: (id: string) => void;
  onGallery: () => void;
  onEdit: (theme: Theme) => void;
  onUse: () => void;
}

export function ThemeList({ themes, profile, profiles, pageId, names, onThemes, notify, page, looks, editView, chosen, used, onChoose, onEdit, onUse, onGallery }: ThemeListProps) {
  const menu = useMenu();
  const general = themeBy(themes, profile.theme);
  const manual = handMade(looks);
  const pages = pageTree(profile).map(({ id }) => id);
  const noteOf = ({ id }: Theme) => {
    const count = pages.filter((item) => ownTheme(profile, item) === id).length;
    if (id === general.id) return t('Motyw ogólny');
    return count ? t('Własny motyw stron: {0}', count) : profiles.some((item) => themesOf(item).includes(id)) ? t('W innym profilu') : '';
  };
  const add = (theme: Theme, message?: string) => { onThemes({ themes: [...themes, theme] }, { message }); return theme; };
  const nameFor = (name: string) => freeName(name, themes.map((theme) => themeName(theme)));
  const id = () => `theme-${Date.now()}`;
  const original = readyTheme(chosen.id);
  const run = (action: () => void) => () => { menu.setOpen(false); action(); };
  const save = () => { withAnimations(exportTheme(chosen), animationsOf([], [chosen])).then((text) => saveProfilesFile(text, themeName(chosen))).then((path) => { if (path) notify(t('Zapisano motyw: {0}', path)); }).catch((error) => notify(errorText(error))); };
  const latest = useRef(themes);
  latest.current = themes;
  const [loading, setLoading] = useState(false);
  const load = async () => {
    setLoading(true);
    try {
      const text = await openProfilesFile();
      if (text) {
        const added = importTheme(await takeAnimations(text), latest.current);
        const all = [...latest.current, ...added.themes];
        onThemes({ themes: all }, { message: added.themes.length ? t('Wczytano motyw: {0}', added.themes[0].name) : t('Ten motyw już tu jest.') });
        onChoose(added.id);
      }
    } catch (error) { notify(errorText(error)); }
    setLoading(false);
  };
  const remove = () => {
    onChoose(used === chosen.id ? general.id : used);
    onThemes({ themes: themes.filter((theme) => theme.id !== chosen.id), profiles: profiles.map((item) => dropTheme(item, chosen.id)) }, { message: t('Usunięto motyw: {0}', themeName(chosen)) });
  };
  const isUsed = chosen.id === used;
  return (
    <>
      <div className="side-scroll">
        <div className="line"><span className="clip">{page}<small className="hint">{t('Motyw')}: {themeName(themeBy(themes, themeId(profile, pageId)))}</small></span>
          <button className="button small" data-field="add-theme" onClick={() => onEdit(add(newTheme(id(), nameFor(t('Nowy motyw')), { lights: general.lights })))}><Plus size={16} />{t('Nowy motyw')}</button></div>
        {manual > 0 && <div className="from-theme"><span>{t('Ręcznie zmienione przyciski: {0}', manual)}<small>{t('Motyw nie zmienia tego, co ustawiono ręcznie.')}</small></span>
          <button className="button small" data-field="all-back" onClick={() => editView((view) => ({ ...view, looks: allBackToTheme(view.looks) }), { message: t('Przyciski mają znów wygląd z motywu') })}>{t('Wróć do motywu')}</button></div>}
        {themeGroups(themes, seasonOf(new Date())).map(([group, list]) => <section key={group} className="scene-group">{group && <h3>{t(group)}</h3>}<div className="themes">
          {list.map((theme) => <button key={theme.id} className="theme" data-theme={theme.id} aria-pressed={theme.id === chosen.id} onClick={() => onChoose(theme.id)} onDoubleClick={() => onEdit(theme)}>
            <ThemeSample {...{ theme, general, profile, names }} /><b className="clip">{themeName(theme)}</b><small>{noteOf(theme)}</small></button>)}
        </div></section>)}
      </div>
      <footer className="side-foot">
        <span className="clip"><b>{themeName(chosen)}</b><small>{isUsed ? t('Na tej stronie') : t('Podgląd')}</small></span>
        <div className="menu-anchor right up" ref={menu.ref}>
          <button className="icon-button" data-field="theme-menu" title={t('Opcje motywu')} aria-label={t('Opcje motywu')} aria-expanded={menu.open} disabled={loading} onClick={() => menu.setOpen(!menu.open)}><Ellipsis size={18} /></button>
          {menu.open && <div className="menu">
            <button onClick={run(() => onEdit(add({ ...chosen, id: id(), name: nameFor(t('{0} kopia', themeName(chosen))) })))}><Copy size={18} /><span>{t('Powiel')}</span></button>
            {inDesktopApp() && <button data-field="theme-gallery" onClick={run(onGallery)}><Images size={18} /><span>{t('Z galerii')}</span></button>}
            {inDesktopApp() && <button onClick={run(save)}><Download size={18} /><span>{t('Zapisz do pliku')}</span></button>}
            {inDesktopApp() && <button onClick={run(() => void load())}><Upload size={18} /><span>{t('Wczytaj z pliku')}</span></button>}
            {original && !sameTheme(original, chosen) && <button onClick={run(() => onThemes({ themes: themes.map((theme) => theme.id === chosen.id ? original : theme) }, { message: t('Przywrócono motyw: {0}', t(original.name)) }))}><RotateCcw size={18} /><span>{t('Przywróć pierwotny')}</span></button>}
            {chosen.id !== BASIC && <><hr /><button className="danger" data-field="delete-theme" disabled={chosen.id === general.id} title={chosen.id === general.id ? t('To motyw ogólny. Najpierw wybierz inny ogólny.') : undefined} onClick={run(remove)}><Trash2 size={18} /><span>{t('Usuń motyw')}</span></button></>}
          </div>}
        </div>
        <button className="button" data-field="edit-theme" onClick={() => onEdit(chosen)}><Pencil size={18} />{t('Zmień')}</button>
        <button className="button primary" data-field="use-theme" onClick={onUse}>{t('Użyj')}</button>
      </footer>
    </>
  );
}
