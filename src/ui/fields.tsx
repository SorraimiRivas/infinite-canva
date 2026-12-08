import { useEffect, useState, type ReactNode } from 'react';

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="row">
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
  return (
    <span className="color">
      <label className={`swatch-input ${none ? 'none' : ''}`} style={none ? undefined : { background: value }} title="Pick a colour">
        <input type="color" value={none ? '#ffffff' : value} onChange={(e) => onChange(e.target.value)} />
      </label>
      <span className="mono">{none ? 'None' : value.replace('#', '').toUpperCase()}</span>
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
