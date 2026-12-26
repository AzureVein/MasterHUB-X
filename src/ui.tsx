import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { t } from './i18n';

/** Closes a menu on Escape or on a click outside of it. */
export function useMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onPointer); window.removeEventListener('keydown', onKey); };
  }, [open]);
  return { open, setOpen, ref };
}

/** Keys go to the active program, so there has to be time to switch to it. */
const TRY_DELAY = 3;
export function useCountdown(onEnd: () => void) {
  /** Seconds to the end. */
  const [left, setLeft] = useState(0);
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => {
    if (!left) return;
    const timer = setTimeout(() => { setLeft(left - 1); if (left === 1) end.current(); }, 1000);
    return () => clearTimeout(timer);
  }, [left]);
  /** Starts or cancels it. Returns whether it has started. */
  const toggle = () => { setLeft(left ? 0 : TRY_DELAY); return !left; };
  return { left, toggle };
}

export function NameField({ label, initial, onFinish, onCancel }: { label: string; initial: string; onFinish: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial);
  const cancelled = useRef(false);
  return <input className="name-field" autoFocus aria-label={label} maxLength={24} value={name} onFocus={(event) => event.target.select()} onChange={(event) => setName(event.target.value)}
    onBlur={() => { if (!cancelled.current) onFinish(name); }}
    onKeyDown={(event) => {
      if (event.key === 'Enter') event.currentTarget.blur();
      if (event.key === 'Escape') { cancelled.current = true; onCancel(); }
    }} />;
}

export function Segmented<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return (
    <div className="setting">
      <span>{label}</span>
      <div className="segmented" role="group" aria-label={label || undefined}>
        {options.map(([id, name]) => <button key={id} aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}
      </div>
    </div>
  );
}

export function Switch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return <button className="switch" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} />;
}

/** Settings that are needed less often. */
export function Fold({ title, open: initial = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initial);
  return <div className="fold"><button className="button quiet small" data-field="fold" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronDown size={16} />{open ? t('Mniej') : title}</button>{open && <div className="fold-content">{children}</div>}</div>;
}

/** Ready colors and a field with the full palette. */
export function ColorSwatches({ label, colors, value, onChange }: { label: string; colors: [string, string][]; value?: string; onChange: (color: string, custom?: boolean) => void }) {
  return (
    <div className="swatches" role="group" aria-label={label}>
      {colors.map(([hex, name]) => <button key={hex} style={{ background: hex }} title={t(name)} aria-label={t(name)} aria-pressed={value === hex} onClick={() => onChange(hex)} />)}
      <input type="color" data-chosen={(value !== undefined && !colors.some(([hex]) => hex === value)) || undefined} title={t('Dowolny kolor')} aria-label={t('{0}: dowolny', label)} value={value ?? '#ffffff'} onChange={(event) => onChange(event.target.value, true)} />
    </div>
  );
}

export function Slider({ label, name, value, min = 0, max = 100, step, disabled, unit = '%', onChange }: { label: string; /** For screen readers when the label is empty. */ name?: string; value: number; min?: number; max?: number; step?: number; disabled?: boolean; unit?: string; onChange: (value: number) => void }) {
  return (
    <label className={`setting ${disabled ? 'disabled' : ''}`}><span>{label}</span>
      <input type="range" style={{ '--v': `${(value - min) / (max - min) * 100}%` } as CSSProperties} aria-label={name} min={min} max={max} step={step} value={value} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))} />
      <NumberField name={name ?? label} {...{ value, min, max, step, disabled, unit, onChange }} />
    </label>
  );
}

/** The value of a slider, which can also be typed. It is used once it is in the range. */
function NumberField({ name, value, min, max, step = 1, disabled, unit, onChange }: { name: string; value: number; min: number; max: number; step?: number; disabled?: boolean; unit: string; onChange: (value: number) => void }) {
  const [text, setText] = useState<string>();
  return (
    <span className="number">
      <input type="number" aria-label={name} min={min} max={max} step={step} value={text ?? value} disabled={disabled} onFocus={(event) => event.target.select()}
        onChange={(event) => { setText(event.target.value); const typed = Math.round(Number(event.target.value)); if (event.target.value && typed >= min && typed <= max) onChange(typed); }}
        onBlur={() => { if (text) onChange(Math.min(max, Math.max(min, Math.round(Number(text))))); setText(undefined); }}
        onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
      <span>{unit}</span>
    </span>
  );
}
