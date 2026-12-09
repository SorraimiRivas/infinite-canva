import { canvasInk, canvasShapeFill, canvasShapeStroke, useTheme } from '../theme/theme';
import { useEffect, useState, type ReactNode } from 'react';

export function Row({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`row ${wide ? 'wide' : ''}`}>
      <span className="row-label">{label}</span>
      <span className="row-control">{children}</span>
    </label>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** Number input that tolerates partial typing ("-", "") and commits valid numbers. */
export function NumberField({
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
}) {
  const fmt = (v: number) => String(Math.round(v * 100) / 100);
  const [text, setText] = useState(fmt(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(fmt(value));
  }, [value, focused]);
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  return (
    <span className="num">
      <input
        type="number"
        value={text}
        step={step}
        min={min}
        max={max}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setText(fmt(value));
        }}
        onChange={(e) => {
          setText(e.target.value);
          const v = parseFloat(e.target.value);
          if (Number.isFinite(v)) onChange(clamp(v));
        }}
      />
      {suffix && <span className="suffix">{suffix}</span>}
    </span>
  );
}

export function ColorField({
  value,
  onChange,
  allowNone,
}: {
  value: string;
  onChange: (v: string) => void;
  allowNone?: boolean;
}) {
  const none = value === 'transparent';
  // Default colours render in theme colours on the canvas; show what you actually see.
  useTheme((s) => s.theme);
  const shown = none ? value : canvasShapeStroke(canvasShapeFill(canvasInk(value)));
  return (
    <span className="color">
      <label className={`swatch-input ${none ? 'none' : ''}`} style={none ? undefined : { background: shown }} title="Pick a colour">
        <input type="color" value={none ? '#ffffff' : shown} onChange={(e) => onChange(e.target.value)} />
      </label>
      <span className="mono">{none ? 'None' : shown.replace('#', '').toUpperCase()}</span>
      {allowNone && (
        <button type="button" className={`chip ${none ? 'on' : ''}`} onClick={() => onChange(none ? '#ffffff' : 'transparent')}>
          None
        </button>
      )}
    </span>
  );
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={value} aria-label={label} className={`switch ${value ? 'on' : ''}`} onClick={() => onChange(!value)}>
      <span className="switch-knob" />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; icon?: ReactNode }[];
  onChange: (v: T) => void;
}) {
  return (
    <span className="segmented">
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          className={o.value === value ? 'on' : ''}
          title={o.label}
          aria-label={o.label}
          onClick={() => onChange(o.value)}
        >
          {o.icon ?? o.label}
        </button>
      ))}
    </span>
  );
}

/** Tags as removable chips with an inline field to add more (Enter or comma). */
export function TagsField({ tags, onChange, placeholder = 'Add tag' }: { tags: string[]; onChange: (tags: string[]) => void; placeholder?: string }) {
  const [draft, setDraft] = useState('');
  const add = (raw: string) => {
    const next = raw
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t && !tags.includes(t));
    if (next.length) onChange([...tags, ...next]);
    setDraft('');
  };
  return (
    <span className="tags-field">
      {tags.map((t) => (
        <span className="tag-chip" key={t}>
          {t}
          <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))}>
            ×
          </button>
        </span>
      ))}
      <input
        value={draft}
        placeholder={tags.length ? '' : placeholder}
        onChange={(e) => (e.target.value.endsWith(',') ? add(e.target.value) : setDraft(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add(draft);
          } else if (e.key === 'Backspace' && !draft && tags.length) onChange(tags.slice(0, -1));
        }}
        onBlur={() => draft && add(draft)}
      />
    </span>
  );
}
