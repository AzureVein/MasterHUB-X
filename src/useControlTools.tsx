import { isDial } from './units';
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ClipboardPaste, Copy, CopyCheck, Paintbrush, Trash2 } from 'lucide-react';
import { canSwap, clearControl, isEmptyControl, pasteControl, pasteLook, swapControls, type Clip } from './controls';
import { copyLook } from './copyLook';
import { CopyLookDialog } from './CopyLookDialog';
import { turnOf } from './orientation';
import { lookKey, menuSlots } from './dialMenu';
import { t } from './i18n';
import { controlName, hasScreen } from './model';
import type { EditProfile, Gesture, Profile } from './types';

/** Shorter movements are clicks. */
const DRAG_START = 6;

/** Stays when the user goes to another profile or page. */
let clip: Clip | null = null;

const controlAt = (target: EventTarget | null) => (target as Element | null)?.closest?.('[data-control]')?.getAttribute('data-control') ?? null;
let count = 0;
const newId = () => `page-${Date.now()}-${++count}`;

interface ControlToolsOptions {
  /** The open page. */
  profile: Profile;
  pageId: string;
  enabled: boolean;
  selected: string;
  gesture: Gesture;
  /** The key that leads out of a folder. It cannot change. */
  back: string | null;
  /** Modules with keys. */
  modules: string[];
  onSelect: (control: string) => void;
  edit: EditProfile;
  notify: (message: string) => void;
  /** Drawn under the pointer while a control is dragged. */
  drawing: (control: string) => ReactNode;
}

/** Copying, pasting, clearing and dragging of controls on the drawing of the modules. */
export function useControlTools({ profile, pageId, enabled, selected, gesture, back, modules, onSelect, edit, notify, drawing }: ControlToolsOptions) {
  const [menu, setMenu] = useState<{ control: string; x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{ from: string; over: string | null; x: number; y: number } | null>(null);
  /** The key whose look goes to others. */
  const [copying, setCopying] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const locked = (control: string) => {
    if (control === back) notify(t('W folderze ten przycisk zawsze wraca o poziom wyżej.'));
    return control === back;
  };
  const copy = (control: string) => {
    if (locked(control)) return;
    clip = { source: profile, control };
    notify(t('Skopiowano: {0}', controlName(control)));
  };
  const paste = (control: string, look: boolean) => {
    if (!clip || locked(control)) return;
    const from = clip;
    const chosen = control === selected ? gesture : menuSlots(profile.bindings[control])[0] ?? 'press';
    const change = (current: Profile) => look ? pasteLook(current, lookKey(control, chosen), from) : pasteControl(current, control, from, pageId, newId);
    // Checked first, so that the attempt does not land in the history. The change has to be the same one, with the same pages.
    const next = change(profile);
    if (!next) { notify(look ? t('Wygląd mają tylko przyciski i Dial.') : t('Ta funkcja nie działa na tym elemencie: {0}', controlName(control))); return; }
    edit(() => next, { message: look ? t('Wklejono wygląd: {0}', controlName(control)) : t('Wklejono: {0}', controlName(control)) });
    onSelect(control);
  };
  const clear = (control: string) => {
    if (locked(control) || isEmptyControl(profile, control)) return;
    edit((current) => clearControl(current, control), { message: t('Wyczyszczono: {0}', controlName(control)) });
  };

  const tools = useRef({ copy, paste, clear });
  tools.current = { copy, paste, clear };
  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || (event.target instanceof HTMLInputElement && event.target.type !== 'range');
      if (typing || document.querySelector('dialog[open]') || event.altKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey && key === 'c' && !event.shiftKey && !window.getSelection()?.toString()) tools.current.copy(selected);
      else if (event.ctrlKey && key === 'v') tools.current.paste(selected, event.shiftKey);
      else if (key === 'delete' && !event.ctrlKey && !event.shiftKey) tools.current.clear(selected);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, selected]);

  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => { if (!(event instanceof KeyboardEvent ? event.key !== 'Escape' : menuRef.current?.contains(event.target as Node))) setMenu(null); };
    const events = ['pointerdown', 'keydown', 'wheel', 'blur'];
    for (const name of events) window.addEventListener(name, close);
    return () => { for (const name of events) window.removeEventListener(name, close); };
  }, [menu]);

  const swap = useRef((_from: string, _over: string) => {});
  swap.current = (from, over) => {
    if (locked(from) || locked(over)) return;
    edit((current) => swapControls(current, from, over), { message: isEmptyControl(profile, over) ? t('Przeniesiono: {0}', controlName(over)) : t('Zamieniono miejscami: {0} i {1}', controlName(from), controlName(over)) });
    onSelect(over);
  };
  const onPointerDown = (event: ReactPointerEvent) => {
    const from = enabled && event.button === 0 ? controlAt(event.target) : null;
    if (!from || isDial(from) || from === back || isEmptyControl(profile, from)) return;
    const { clientX, clientY } = event;
    let over: string | null = null;
    let moving = false;
    const onMove = (at: PointerEvent) => {
      if (!moving && Math.hypot(at.clientX - clientX, at.clientY - clientY) < DRAG_START) return;
      moving = true;
      const target = controlAt(document.elementFromPoint(at.clientX, at.clientY));
      over = target && target !== back && canSwap(from, target) ? target : null;
      setDrag({ from, over, x: at.clientX, y: at.clientY });
    };
    const end = () => {
      for (const [name, listener] of listeners) window.removeEventListener(name, listener as EventListener);
      setDrag(null);
    };
    const onUp = () => {
      end();
      if (!moving) return;
      // The click that follows would select the control under the pointer.
      const swallow = (click: Event) => click.stopPropagation();
      window.addEventListener('click', swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }));
      if (over) swap.current(from, over);
    };
    const onKey = (key: KeyboardEvent) => { if (key.key === 'Escape') end(); };
    const listeners = [['pointermove', onMove], ['pointerup', onUp], ['pointercancel', end], ['blur', end], ['keydown', onKey]] as const;
    for (const [name, listener] of listeners) window.addEventListener(name, listener as EventListener);
  };
  const onContextMenu = (event: MouseEvent) => {
    const control = enabled ? controlAt(event.target) : null;
    if (!control) return;
    event.preventDefault();
    if (control !== selected) onSelect(control);
    if (control !== back) setMenu({ control, x: Math.min(event.clientX, window.innerWidth - 290), y: Math.min(event.clientY, window.innerHeight - 236) });
  };

  const item = (name: string, keys: string, Icon: typeof Copy, disabled: boolean, onClick: () => void) =>
    <button key={name} role="menuitem" disabled={disabled} onClick={() => { setMenu(null); onClick(); }}><Icon size={18} /><span>{name}</span><small>{keys}</small></button>;
  const overlay = <>
    {menu && <div className="menu control-menu" role="menu" aria-label={controlName(menu.control)} ref={menuRef} style={{ left: menu.x, top: menu.y }}>
      {item(t('Kopiuj'), 'Ctrl + C', Copy, isEmptyControl(profile, menu.control), () => copy(menu.control))}
      {item(t('Wklej'), 'Ctrl + V', ClipboardPaste, !clip, () => paste(menu.control, false))}
      {hasScreen(menu.control) && item(t('Wklej sam wygląd'), 'Ctrl + Shift + V', Paintbrush, !clip || !hasScreen(clip.control), () => paste(menu.control, true))}
      {menu.control.startsWith('button-') && item(t('Skopiuj wygląd na inne'), '', CopyCheck, false, () => setCopying(menu.control))}
      <hr />
      {item(t('Wyczyść'), 'Delete', Trash2, isEmptyControl(profile, menu.control), () => clear(menu.control))}
    </div>}
    {copying && <CopyLookDialog from={copying} modules={modules.map((id) => ({ id, turn: turnOf(profile, id) }))} back={back} drawing={drawing} onClose={() => setCopying(null)}
      onAccept={(targets, whole) => edit((current) => copyLook(current, copying, targets, whole), { message: t('Skopiowano wygląd. Przyciski: {0}', targets.length) })} />}
    {drag && <div className="drag-ghost" style={{ left: drag.x, top: drag.y }}>{drawing(drag.from)}</div>}
  </>;
  return { copyLookOf: setCopying, onPointerDown, onContextMenu, overlay, over: drag?.over ?? null, from: drag?.from ?? null };
}
