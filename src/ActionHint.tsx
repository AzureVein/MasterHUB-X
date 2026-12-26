import { useEffect, useId, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** How long the pointer rests on a row before its description comes. The next one, right after another, comes sooner. */
const REST = 450;
const NEXT = 90;
const WIDTH = 300;
const GAP = 8;

interface Shown { text: string; row: HTMLElement; left: number; top?: number; bottom?: number }

/** Shows descriptions of the rows inside. A row has its description in `data-about`. */
export function Hints({ className, children }: { className: string; children: ReactNode }) {
  const id = useId();
  const [shown, setShown] = useState<Shown>();
  const timer = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const wanted = useRef<HTMLElement>(undefined);
  const hide = () => { window.clearTimeout(timer.current); wanted.current = undefined; setShown(undefined); };
  const show = (row: HTMLElement) => {
    const { left, right, top, bottom } = row.getBoundingClientRect();
    const visible = list.current!.getBoundingClientRect();
    // The row may have been scrolled away in the meantime.
    if (bottom <= visible.top || top >= visible.bottom) return;
    // On the side where there is more room, so that the next rows stay in sight as long as possible.
    const place = bottom + 130 < window.innerHeight ? { top: bottom + GAP / 2 } : { bottom: window.innerHeight - top + GAP / 2 };
    setShown({ text: row.dataset.about!, row, left: Math.max(GAP, Math.min(left + 12, right - WIDTH, window.innerWidth - WIDTH - GAP)), ...place });
  };
  /** The list also scrolls by itself, when the keyboard reaches a row that is out of sight. The description then comes a moment later. */
  const scrolled = () => {
    window.clearTimeout(timer.current);
    setShown(undefined);
    const row = wanted.current;
    if (row) timer.current = window.setTimeout(() => show(row), REST);
  };
  const rowOf = (target: EventTarget) => (target as HTMLElement).closest<HTMLElement>('[data-about]') ?? undefined;
  const wait = (row: HTMLElement | undefined) => {
    if (row === wanted.current) return;
    window.clearTimeout(timer.current);
    wanted.current = row;
    if (!row) setShown(undefined);
    else timer.current = window.setTimeout(() => show(row), shown ? NEXT : REST);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // For a screen reader the description belongs to the row.
  useEffect(() => {
    const row = shown?.row;
    row?.setAttribute('aria-describedby', id);
    return () => { row?.removeAttribute('aria-describedby'); };
  }, [shown, id]);
  return (
    <div className={className} ref={list} onPointerOver={(event: PointerEvent) => { if (event.pointerType !== 'touch') wait(rowOf(event.target)); }} onPointerLeave={hide} onPointerDown={hide} onScroll={scrolled} onDragStart={hide}
      onFocus={(event: FocusEvent) => { const row = rowOf(event.target); if (row?.matches(':focus-visible')) wait(row); }} onBlur={hide}
      onKeyDown={(event) => { if (event.key === 'Escape' && shown) { event.stopPropagation(); hide(); } }}>
      {children}
      {shown && createPortal(<div className="action-hint" id={id} role="tooltip" style={{ left: shown.left, top: shown.top, bottom: shown.bottom, width: WIDTH }}>{shown.text}</div>, document.body)}
    </div>
  );
}
