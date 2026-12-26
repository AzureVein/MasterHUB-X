import { useEffect, useRef, useState } from 'react';
import type { LookPlace } from './find';
import { t } from './i18n';
import { ROOT_PAGE, pageName } from './keyPages';
import { LIGHTS } from './light';
import { MorePanel } from './MorePanel';
import { PagesPanel, UsePanel } from './ThemePlaces';
import { Stage, type StageProps } from './Stage';
import type { Settings } from './storage';
import { ThemeEditor } from './ThemeEditor';
import { ThemeList } from './ThemeList';
import { readyTheme, themeBy, themeId } from './themes';
import type { EditProfile, Profile, Theme, ThemePart } from './types';

/** Themes belong to all profiles, so a change may touch any of them. */
export type EditThemes = (change: { themes?: Theme[]; profiles?: Profile[] }, options?: { message?: string; group?: string; trial?: boolean }) => void;

export interface ThemeProps {
  themes: Theme[];
  /** The active profile as it is stored. */
  profile: Profile;
  profiles: Profile[];
  pageId: string;
  names: StageProps['names'];
  onThemes: EditThemes;
  notify: (message: string) => void;
}

interface LookPageProps extends ThemeProps {
  /** Where the search or the Studio has led. */
  start?: LookPlace;
  stage: StageProps;
  onPage: (id: string) => void;
  /** Shows a theme on the modules without using it. */
  onTry: (id: string | undefined) => void;
  /** Changes the keys of the open page. */
  editView: EditProfile;
  editProfile: EditProfile;
  settings: Settings;
  onSettings: (settings: Settings) => void;
}

const TABS = [['themes', 'Motywy'], ['pages', 'Strony'], ['more', 'Ruch i jasność']] as const;
type View = { name: 'list' | 'use' } | { name: 'edit'; /** The theme from before the changes. */ before: Theme };

/** The look of all screens and lights at once. A single key is changed in the Studio. */
export function LookPage({ start, stage, onPage, onTry, editView, editProfile, settings, onSettings, ...props }: LookPageProps) {
  const { themes, profile, pageId, onThemes } = props;
  const place = `${profile.id}/${pageId}`;
  const used = themeBy(themes, themeId(profile, pageId)).id;
  const [tab, setTab] = useState<typeof TABS[number][0]>(start?.tab ?? 'themes');
  /** Without a choice the open page shows its own theme. */
  const [choice, setChoice] = useState<string | undefined>(start?.theme);
  const [view, setView] = useState<View>(() => start?.edit ? { name: 'edit', before: themeBy(themes, start.theme ?? used) } : { name: 'list' });
  const [part, setPart] = useState<ThemePart>(start?.edit ?? 'background');
  const [light, setLight] = useState(start?.light ?? 'all');
  const chosen = themeBy(themes, choice ?? used);
  const shown = tab === 'themes' && chosen.id !== used ? chosen.id : undefined;
  useEffect(() => { onTry(shown); }, [shown]);
  useEffect(() => () => onTry(undefined), []);
  // Another page has its own theme, but a theme that is being changed stays open.
  const seen = useRef(place);
  useEffect(() => {
    if (seen.current !== place && view.name === 'list') setChoice(undefined);
    seen.current = place;
  }, [place, view.name]);

  const edit = (theme: Theme) => { setChoice(theme.id); setPart('background'); setView({ name: 'edit', before: theme }); };
  const change = (next: Theme, options?: Parameters<EditThemes>[1]) => onThemes({ themes: themes.map((theme) => theme.id === next.id ? next : theme) }, options);
  const lighting = tab === 'themes' && view.name === 'edit' && part === 'lights';
  return (
    <div className="split">
      <Stage {...stage} selected={lighting ? light : null} onSelect={(control) => { if (lighting && control in LIGHTS) setLight(control); }} />
      <aside className="side" aria-label={t('Wygląd i oświetlenie')}>
        {!(tab === 'themes' && view.name === 'edit') && <div className="tabs side-tabs" role="tablist">
          {TABS.map(([id, name]) => <button key={id} className="tab" role="tab" data-tab={id} aria-selected={tab === id} aria-current={tab === id || undefined} onClick={() => { setTab(id); setView({ name: 'list' }); }}>{t(name)}</button>)}
        </div>}
        {tab === 'pages' ? <PagesPanel {...props} onPage={onPage} /> : tab === 'more' ? <MorePanel profile={profile} editProfile={editProfile} settings={settings} onSettings={onSettings} />
          : view.name === 'edit' ? <ThemeEditor key={chosen.id} theme={chosen} original={readyTheme(chosen.id)} before={view.before} profile={profile} part={part} onPart={setPart} light={light} onLight={setLight} onChange={change} onClose={() => setView({ name: 'list' })} screens={stage.screens} levels={settings.modules} onLevels={(modules) => onSettings({ ...settings, modules })} notify={props.notify} />
            : view.name === 'use' ? <UsePanel {...props} theme={chosen} onClose={() => setView({ name: 'list' })} onUsed={() => setChoice(undefined)} />
              : <ThemeList {...props} page={pageId === ROOT_PAGE ? t('Główna') : pageName(profile, pageId) || t('Folder')} looks={stage.profile.looks} editView={editView} chosen={chosen} used={used} onChoose={setChoice} onEdit={edit} onUse={() => setView({ name: 'use' })} />}
      </aside>
    </div>
  );
}
