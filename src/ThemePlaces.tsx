import { useState } from 'react';
import { ArrowLeft, Check, ChevronDown, FileStack, Folder } from 'lucide-react';
import { t } from './i18n';
import { pageKeys, pageName } from './keyPages';
import type { ThemeProps } from './LookPage';
import { handMade, ownTheme, pageTree, setGeneralTheme, setPageTheme, themeBy, themeId, themeName } from './themes';
import type { Profile, Theme } from './types';
import { Segmented, Switch } from './ui';

const nameOf = (profile: Profile, id: string) => pageName(profile, id) || t('Folder');
const changeProfile = (profiles: Profile[], next: Profile) => profiles.map((item) => item.id === next.id ? next : item);

/** Asks where the theme goes: everywhere, or only on some pages. */
export function UsePanel({ theme, themes, profile, profiles, pageId, onThemes, onClose, onUsed }: ThemeProps & { theme: Theme; onClose: () => void; onUsed: () => void }) {
  const tree = pageTree(profile);
  const [scope, setScope] = useState<'all' | 'some'>('all');
  const others = tree.filter(({ id }) => ownTheme(profile, id) !== undefined && ownTheme(profile, id) !== theme.id);
  const [everywhere, setEverywhere] = useState(false);
  const [checked, setChecked] = useState(() => new Set([pageId, ...tree.map(({ id }) => id).filter((id) => ownTheme(profile, id) === theme.id)]));
  const name = themeName(theme);
  const toggle = (id: string) => setChecked((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
  const accept = () => {
    const next = scope === 'all' ? setGeneralTheme(profile, theme.id, everywhere)
      : tree.reduce((current, { id }) => checked.has(id) ? setPageTheme(current, id, theme.id) : ownTheme(current, id) === theme.id ? setPageTheme(current, id, undefined) : current, profile);
    onThemes({ profiles: changeProfile(profiles, next) }, { message: t('Motyw: {0}', name), trial: true });
    onUsed();
    onClose();
  };
  return (
    <>
      <div className="side-scroll">
        <div className="choose"><button className="icon-button" data-field="close-use" title={t('Wróć')} aria-label={t('Wróć')} onClick={onClose}><ArrowLeft size={18} /></button><h2>{t('Gdzie użyć: {0}', name)}</h2></div>
        <Segmented label="" value={scope} options={[['all', t('Wszystkie strony')], ['some', t('Wybrane')]]} onChange={setScope} />
        {scope === 'all' ? <>
          <p className="hint">{t('Zostanie motywem ogólnym profilu {0}. Będą go mieć także nowe strony.', profile.name)}</p>
          {others.length > 0 && <div className="line"><span>{t('Zmień też strony z własnym motywem')}<small className="hint">{others.map(({ id }) => `${nameOf(profile, id)} (${themeName(themeBy(themes, ownTheme(profile, id)))})`).join(', ')}</small></span><Switch label={t('Zmień też strony z własnym motywem')} checked={everywhere} onChange={setEverywhere} /></div>}
        </> : <>
          <div className="tree" role="group" aria-label={t('Strony')}>
            {tree.map(({ id, page, depth }) => <button key={id} role="checkbox" data-page={id} aria-checked={checked.has(id)} style={{ paddingLeft: 12 + depth * 24 }} onClick={() => toggle(id)}><i className="box">{checked.has(id) && <Check size={14} />}</i>{page?.parent ? <Folder size={18} /> : <FileStack size={18} />}<span className="clip">{nameOf(profile, id)}</span></button>)}
          </div>
          <p className="hint">{t('Folder bierze motyw strony, w której leży. Zaznacz go, aby miał własny.')}</p>
        </>}
      </div>
      <footer className="side-foot"><span className="spacer" /><button className="button" onClick={onClose}>{t('Anuluj')}</button><button className="button primary" data-field="accept-use" disabled={scope === 'some' && !checked.size} onClick={accept}>{t('Użyj motywu')}</button></footer>
    </>
  );
}

/** Which page has which theme. */
export function PagesPanel({ themes, profile, profiles, pageId, onThemes, onPage }: ThemeProps & { onPage: (id: string) => void }) {
  const change = (next: Profile, theme: string) => onThemes({ profiles: changeProfile(profiles, next) }, { message: t('Motyw: {0}', theme) });
  const options = themes.map((theme) => <option key={theme.id} value={theme.id}>{themeName(theme)}</option>);
  const nameBy = (id: string | undefined) => themeName(themeBy(themes, id));
  return (
    <div className="side-scroll">
      <label className="field"><span>{t('Motyw ogólny')}</span><div className="select"><select className="input" data-field="general-theme" value={themeBy(themes, profile.theme).id} onChange={({ target: { value } }) => change(setGeneralTheme(profile, value, false), nameBy(value))}>{options}</select><ChevronDown size={18} /></div>
        <small className="hint">{t('Mają go strony bez własnego motywu.')}</small></label>
      <div className="places">
        {pageTree(profile).map(({ id, page, depth }) => {
          const name = nameOf(profile, id);
          const manual = handMade(pageKeys(profile, id).looks);
          return <div key={id} className="place" data-page={id} aria-current={id === pageId || undefined} style={{ paddingLeft: depth * 20 }}>
            <button onClick={() => onPage(id)}>{page?.parent ? <Folder size={18} /> : <FileStack size={18} />}<span className="clip"><b>{name}</b>{manual > 0 && <small>{t('ręcznie: {0}', manual)}</small>}</span></button>
            <div className="select"><select className="input" aria-label={`${t('Motyw')}: ${name}`} value={ownTheme(profile, id) ?? ''} onChange={({ target: { value } }) => { const next = setPageTheme(profile, id, value || undefined); change(next, nameBy(themeId(next, id))); }}>
              <option value="">{page?.parent ? t('Jak {0}', nameOf(profile, page.parent)) : t('Ogólny')}</option>{options}
            </select><ChevronDown size={18} /></div>
          </div>;
        })}
      </div>
      <p className="hint">{t('Światło modułów zmienia się razem ze stroną.')}</p>
    </div>
  );
}
