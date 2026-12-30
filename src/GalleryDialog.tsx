import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { takeAnimations } from './animations';
import { readGalleryList, type GalleryItem } from './gallery';
import { errorText, t } from './i18n';
import { readGallery, tryAction } from './lib';
import { faceOf } from './looks';
import type { NameLookup } from './model';
import { ScreenFace } from './ScreenFace';
import { importProfiles, importTheme, readBundle } from './storage';
import { withTheme } from './themes';
import { ROOT_PAGE } from './keyPages';
import type { Imported } from './storage';
import type { Macro, Profile, Theme } from './types';

const PAGE = 'https://github.com/AzureVein/MasterHUB-X/tree/main/gallery';
const KEYS = Array.from({ length: 15 }, (_, index) => `button-${index + 1}`);

/** The keys of a profile as they will look, before anything is added. */
function KeysPreview({ profile, themes }: { profile: Profile; themes: Theme[] }) {
  const view = useMemo(() => withTheme(profile, ROOT_PAGE, themes), [profile, themes]);
  const names: NameLookup = () => undefined;
  return <svg className="gallery-keys" viewBox="0 0 400 236" role="img" aria-label={t('Podgląd przycisków')}>
    {KEYS.map((control, index) => <svg key={control} x={(index % 5) * 81} y={Math.floor(index / 5) * 81} width="74" height="74" viewBox="0 0 72 72"><ScreenFace face={faceOf(view, control, { index: 0, active: false }, names)} size={72} withImage /></svg>)}
  </svg>;
}

interface GalleryDialogProps {
  kind: GalleryItem['kind'];
  profiles: Profile[];
  macros: Macro[];
  themes: Theme[];
  onProfiles?: (added: Omit<Imported, 'original'>) => void;
  onTheme?: (added: { id: string; themes: Theme[] }) => void;
  onClose: () => void;
  notify: (message: string) => void;
}

/** Ready profiles or themes from the repository of the program. */
export function GalleryDialog({ kind, profiles, macros, themes, onProfiles, onTheme, onClose, notify }: GalleryDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<GalleryItem[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ item: GalleryItem; text?: string } | null>(null);
  useEffect(() => {
    ref.current?.showModal();
    readGallery('index.json').then((text) => setItems(readGalleryList(text).filter((item) => item.kind === kind)), (problem) => { setItems([]); setError(errorText(problem)); });
  }, []);
  const show = (item: GalleryItem) => {
    setOpen({ item });
    setError('');
    readGallery(item.file).then((text) => setOpen((old) => old?.item === item ? { item, text } : old), (problem) => setError(errorText(problem)));
  };
  const bundle = useMemo(() => kind === 'profile' && open?.text ? readBundle(open.text) : null, [kind, open]);
  const sample = useMemo((): { profile: Profile; themes: Theme[] } | null => {
    if (bundle) return { profile: bundle.profile, themes: bundle.themes.length ? bundle.themes : themes };
    if (kind !== 'theme' || !open?.text) return null;
    try {
      const { id, themes: added } = importTheme(open.text, []);
      // The theme is seen on the keys that the user has now.
      return { profile: { ...profiles[0], theme: id, homeTheme: undefined, looks: {} }, themes: added };
    } catch { return null; }
  }, [bundle, kind, open, profiles, themes]);
  const add = async () => {
    try {
      const { item, text } = open!;
      const ready = await takeAnimations(text!);
      if (kind === 'theme') onTheme?.(importTheme(ready, themes));
      else {
        const file = JSON.parse(ready);
        onProfiles?.(importProfiles(JSON.stringify({ ...file, profiles: file.profiles.map((profile: Profile) => ({ ...profile, name: item.name })) }), profiles, macros, themes));
      }
      onClose();
    } catch (problem) { notify(errorText(problem)); }
  };
  return (
    <dialog className="dialog program-dialog gallery" ref={ref} onClose={onClose} aria-labelledby="gallery-title">
      <div className="program-head"><h2 id="gallery-title">{kind === 'profile' ? t('Galeria profili') : t('Galeria motywów')}</h2></div>
      {open && <div className="gallery-sample">{sample ? <KeysPreview {...sample} /> : <p className="hint">{error || t('Wczytuję…')}</p>}</div>}
      <div className="program-list">
        {items?.map((item) => <button key={item.file} data-gallery={item.file} aria-pressed={open?.item === item} onClick={() => show(item)}><span>{item.name}<small>{item.about}</small></span></button>)}
        {!items ? <p className="hint">{t('Wczytuję…')}</p> : !items.length && <p className="hint">{error || t('Galeria jest jeszcze pusta.')}</p>}
      </div>
      <div className="dialog-buttons">
        <button className="button quiet" title={t('Zapisz swój profil lub motyw do pliku i zgłoś go na stronie projektu.')} onClick={() => { tryAction({ type: 'web', param: PAGE }).catch((problem) => notify(errorText(problem))); }}><ExternalLink size={16} />{t('Podziel się swoim')}</button>
        <span className="spacer" />
        <button className="button field-button" onClick={onClose}>{t('Anuluj')}</button>
        <button className="button primary" data-field="add-gallery" disabled={!sample} onClick={() => void add()}>{t('Dodaj')}</button></div>
    </dialog>
  );
}
