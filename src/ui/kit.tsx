/**
 * The app's UI kit. Every surface (top bar, dock, view bar, side panels, map
 * card, menus, dialogs) is built from these components, styled only by kit.css
 * (classes prefixed `ui-`) on top of the design tokens. One component per job,
 * one look per component: a new screen composes these and adds layout only.
 * styles.css holds page layout and the few feature-specific pieces (asset
 * tiles, the map legend, canvas editors), never a second look for a control.
 */
import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type RefObject,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { CaretUp, Check, MagnifyingGlass, Prohibit } from '@phosphor-icons/react';
import { canvasInk, canvasShapeFill, canvasShapeStroke, useTheme } from '../theme/theme';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ---------------------------------------------------------------- layout

export function Section({ title, count, action, children }: { title: string; count?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="ui-section">
      <div className="ui-section-head">
        <h3>
          {title}
          {count != null && <Count>{count}</Count>}
        </h3>
        {action}
      </div>
      <div className="ui-section-body">{children}</div>
    </section>
  );
}

/**
 * A labelled control. Inline by default (label column + control); `stack`
 * puts the label above, for text areas, tags and lists.
 */
export function Row({ label, children, stack, hint }: { label: string; children: ReactNode; stack?: boolean; hint?: string }) {
  return (
    <div className={cx('ui-row', stack && 'stack')}>
      <span className="ui-row-label" title={hint}>
        {label}
      </span>
      <div className="ui-row-control">{children}</div>
    </div>
  );
}

/** Two equal columns of compact fields (X/Y, W/H). */
export function FieldGrid({ children }: { children: ReactNode }) {
  return <div className="ui-grid">{children}</div>;
}

export function ButtonRow({ children }: { children: ReactNode }) {
  return <div className="ui-button-row">{children}</div>;
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="ui-hint">{children}</p>;
}

export function Tips({ items }: { items: ReactNode[] }) {
  return (
    <ul className="ui-tips">
      {items.map((t, i) => (
        <li key={i}>{t}</li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- buttons

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'ghost' | 'danger';
  block?: boolean;
  icon?: ReactNode;
  pressed?: boolean;
};

export function Button({ variant = 'default', block, icon, pressed, className, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={cx('ui-button', variant !== 'default' && variant, block && 'block', className)}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}

export function LinkButton({ href, icon, children }: { href: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <a className="ui-button block" href={href} target="_blank" rel="noreferrer noopener">
      {icon}
      {children}
    </a>
  );
}

export function IconButton({
  label,
  children,
  danger,
  on,
  dot,
  title,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; danger?: boolean; on?: boolean; /** Small accent dot: something here wants attention. */ dot?: boolean }) {
  return (
    <button type="button" className={cx('ui-icon-button', danger && 'danger', on && 'on', dot && 'dot')} title={title ?? label} aria-label={label} aria-pressed={on} {...rest}>
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- text

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx('ui-input', className)} {...rest} />;
}

export function TextArea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx('ui-input', 'ui-textarea', className)} {...rest} />;
}

// ---------------------------------------------------------------- numbers

/**
 * Number field. Shows whole numbers unless `step` is fractional, tolerates
 * partial typing, and its `prefix` is a scrubber: drag it sideways to change
 * the value (Shift for ×10), like Figma.
 */
export function NumberField({
  value,
  onChange,
  min,
  max,
  step = 1,
  prefix,
  suffix,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Short label or icon inside the field; drag it to scrub the value. */
  prefix?: ReactNode;
  suffix?: string;
  /** Accessible name when there is no visible row label. */
  label?: string;
}) {
  const decimals = step < 1 ? 2 : 0;
  const fmt = (v: number) => {
    const k = 10 ** decimals;
    const r = Math.round(v * k) / k;
    return String(Object.is(r, -0) ? 0 : r);
  };
  const [text, setText] = useState(fmt(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(fmt(value));
  }, [value, focused]);
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const commit = (v: number) => onChange(clamp(v));

  const drag = useRef<{ x: number; v: number } | null>(null);
  const onScrubDown = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, v: value };
  };
  const onScrubMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    const k = (e.shiftKey ? 10 : 1) * step;
    const v = drag.current.v + Math.round(dx / 2) * k;
    commit(decimals ? Math.round(v * 100) / 100 : Math.round(v));
  };
  const onScrubUp = () => (drag.current = null);

  return (
    <span className={cx('ui-input', 'ui-number', prefix != null && 'has-prefix')}>
      {prefix && (
        <span className="ui-affix ui-scrub" onPointerDown={onScrubDown} onPointerMove={onScrubMove} onPointerUp={onScrubUp} aria-hidden>
          {prefix}
        </span>
      )}
      <input
        type="text"
        inputMode="decimal"
        aria-label={label ?? (typeof prefix === 'string' ? prefix : undefined)}
        value={text}
        onFocus={(e) => {
          setFocused(true);
          e.target.select();
        }}
        onBlur={() => {
          setFocused(false);
          setText(fmt(value));
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const k = (e.shiftKey ? 10 : 1) * step * (e.key === 'ArrowUp' ? 1 : -1);
            commit(value + k);
          } else if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
        onChange={(e) => {
          setText(e.target.value);
          const v = parseFloat(e.target.value);
          if (Number.isFinite(v)) commit(v);
        }}
      />
      {suffix && <span className="ui-affix">{suffix}</span>}
    </span>
  );
}

// ---------------------------------------------------------------- choices

export function Segmented<T extends string | number | boolean>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  /** With an `icon` the label becomes the tooltip. */
  options: { value: T; label: string; icon?: ReactNode }[];
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <span className="ui-segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          type="button"
          role="radio"
          aria-checked={o.value === value}
          key={String(o.value)}
          className={o.value === value ? 'on' : ''}
          title={o.label}
          aria-label={o.label}
          onClick={() => onChange(o.value)}
        >
          {o.icon ?? <span className="ui-segment-label">{o.label}</span>}
        </button>
      ))}
    </span>
  );
}

export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={value} aria-label={label} className={cx('ui-switch', value && 'on')} onClick={() => onChange(!value)}>
      <span className="ui-switch-knob" />
    </button>
  );
}

/** A switch with its own full-width label, for settings whose name is a phrase. */
export function ToggleRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="ui-toggle-row">
      <span>{label}</span>
      <Toggle label={label} value={value} onChange={onChange} />
    </div>
  );
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx('ui-input', 'ui-select', className)} {...rest}>
      {children}
    </select>
  );
}

/** Range slider. `onChange` fires while dragging, `onCommit` when the drag or key press ends. */
export function Slider({
  value,
  min,
  max,
  step = 1,
  label,
  onChange,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  label: string;
  onChange: (v: number) => void;
  onCommit?: (v: number) => void;
}) {
  return (
    <input
      type="range"
      className="ui-slider"
      aria-label={label}
      style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as React.CSSProperties}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(+e.target.value)}
      onPointerUp={() => onCommit?.(value)}
      onKeyUp={() => onCommit?.(value)}
    />
  );
}

export function SearchField({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={cx('ui-input', 'ui-search', className)}>
      <MagnifyingGlass size={14} />
      <input {...rest} />
    </label>
  );
}

// ---------------------------------------------------------------- colour

/** Swatch (opens the picker), editable hex, and an optional "no colour" toggle, all in one field. */
export function ColorField({ value, onChange, allowNone }: { value: string; onChange: (v: string) => void; allowNone?: boolean }) {
  const none = value === 'transparent';
  // Default colours render in theme colours on the canvas; show what you actually see.
  useTheme((s) => s.theme);
  const shown = none ? value : canvasShapeStroke(canvasShapeFill(canvasInk(value)));
  const hex = none ? '' : shown.replace('#', '').toUpperCase();
  const [text, setText] = useState(hex);
  useEffect(() => setText(hex), [hex]);
  return (
    <span className={cx('ui-input', 'ui-color', none && 'none')}>
      <label className="ui-swatch" style={none ? undefined : { background: shown }} title="Pick a colour">
        <input type="color" value={none ? '#ffffff' : shown} onChange={(e) => onChange(e.target.value)} />
      </label>
      <input
        className="ui-hex"
        value={none ? '' : text}
        placeholder={none ? 'None' : ''}
        aria-label="Hex colour"
        spellCheck={false}
        maxLength={7}
        onChange={(e) => {
          const t = e.target.value.replace('#', '').toUpperCase();
          setText(t);
          if (/^[0-9A-F]{6}$/.test(t)) onChange(`#${t.toLowerCase()}`);
        }}
        onBlur={() => setText(hex)}
      />
      {allowNone && (
        <button
          type="button"
          className={cx('ui-affix-button', none && 'on')}
          title={none ? 'Use a colour' : 'No colour'}
          aria-label={none ? 'Use a colour' : 'No colour'}
          aria-pressed={none}
          onClick={() => onChange(none ? '#ffffff' : 'transparent')}
        >
          <Prohibit size={14} />
        </button>
      )}
    </span>
  );
}

export function ColorDot({ color, onChange, label }: { color: string; onChange: (v: string) => void; label: string }) {
  return (
    <label className="ui-swatch standalone" style={{ background: color }} title={label}>
      <input type="color" value={color} aria-label={label} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

// ---------------------------------------------------------------- tags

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
    <span className="ui-input ui-tags">
      {tags.map((t) => (
        <span className="ui-chip" key={t}>
          {t}
          <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(tags.filter((x) => x !== t))}>
            ×
          </button>
        </span>
      ))}
      <input
        value={draft}
        aria-label="Add tag"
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

export function Chip({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <span className="ui-chip static">
      {color && <i className="ui-chip-dot" style={{ background: color }} />}
      {children}
    </span>
  );
}

/** A row of colour choices; `transparent` shows as "none". */
export function Swatches({ colors, value, onPick, label }: { colors: readonly string[]; value: string; onPick: (c: string) => void; label?: string }) {
  return (
    <div className="ui-swatches" role="radiogroup" aria-label={label}>
      {colors.map((c) => {
        const none = c === 'transparent';
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={value === c}
            className={cx('ui-swatch-button', none && 'none', value === c && 'on')}
            style={none ? undefined : { background: c }}
            aria-label={none ? 'None' : c}
            title={none ? 'None' : c}
            onClick={() => onPick(c)}
          />
        );
      })}
    </div>
  );
}

/** A grid of picture choices (text styles): preview on top, name under it. */
export function Tiles({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className="ui-tiles" role="radiogroup" aria-label={label}>
      {children}
    </div>
  );
}

export function Tile({ label, on, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={!!on} className={cx('ui-tile', on && 'on')} title={label} onClick={onClick}>
      {children}
      <span className="ui-tile-label">{label}</span>
    </button>
  );
}

// ---------------------------------------------------------------- small text

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="ui-kbd">{children}</kbd>;
}

export function Count({ children }: { children: ReactNode }) {
  return <span className="ui-count">{children}</span>;
}

export function Badge({ children, tone, title }: { children: ReactNode; tone?: 'dim' | 'accent'; title?: string }) {
  return (
    <span className={cx('ui-badge', tone)} title={title}>
      {children}
    </span>
  );
}

/** Quiet secondary text beside a title or value. */
export function Meta({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx('ui-meta', className)}>{children}</span>;
}

export function StatusDot({ tone }: { tone?: 'ok' | 'warn' }) {
  return <span className={cx('ui-status-dot', tone)} />;
}

export function EmptyState({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="ui-empty">
      {icon}
      <p>{children}</p>
    </div>
  );
}

// ---------------------------------------------------------------- bars

/** A floating row of tools: the dock and the view bar are both one of these. */
export function Bar({ label, nav, className, children }: { label: string; nav?: boolean; className?: string; children: ReactNode }) {
  const Tag = nav ? 'nav' : 'div';
  return (
    <Tag className={cx('ui-bar', className)} role={nav ? undefined : 'group'} aria-label={label}>
      {children}
    </Tag>
  );
}

export function BarButton({
  label,
  on,
  open,
  text,
  className,
  title,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  /** The chosen tool, or a switched-on toggle. */
  on?: boolean;
  /** Its popover is showing. */
  open?: boolean;
  /** Holds text (a zoom level) instead of an icon. */
  text?: boolean;
}) {
  return (
    <button
      type="button"
      className={cx('ui-bar-button', on && 'on', open && 'open', text && 'text', className)}
      title={title ?? label}
      aria-label={label}
      aria-pressed={on}
      {...rest}
    >
      {children}
    </button>
  );
}

export function BarSeparator() {
  return <span className="ui-bar-sep" aria-hidden />;
}

/**
 * A bar button with its options. With `caret`, an arrow joined to the right
 * of the button opens them, and so does clicking the button when it is
 * already the chosen tool. The arrow shows only on the chosen tool, or while
 * a tool is hovered or focused, so the bar does not read as a row of arrows. The options show as a popover over the button, or with
 * `options="bar"` as a compact bar sitting just above the whole bar (the
 * bar must be positioned by the page, as the dock is).
 */
export function BarGroup({
  children,
  popover,
  open,
  onToggle,
  caret,
  wide,
  align,
  options = 'popover',
  label,
}: {
  children: ReactNode;
  popover: ReactNode;
  open: boolean;
  onToggle: () => void;
  caret?: boolean;
  wide?: boolean;
  align?: 'center' | 'end';
  options?: 'popover' | 'bar';
  /** Names the options bar for assistive tech. */
  label?: string;
}) {
  return (
    <div
      className={cx('ui-bar-group', options === 'bar' && 'bar')}
      onClickCapture={(e) => {
        if (!caret) return;
        const t = (e.target as HTMLElement).closest('.ui-bar-button');
        if (t?.parentElement?.classList.contains('ui-bar-tool') && t.classList.contains('on')) {
          e.stopPropagation();
          onToggle();
        }
      }}
    >
      {caret ? (
        // The tool and its arrow are one key: they share a shape, and press in together when the tool is chosen.
        <span className={cx('ui-bar-tool', open && 'open')}>
          {children}
          <button type="button" className={cx('ui-bar-caret', open && 'open')} aria-label="Options" title="Options" aria-expanded={open} onClick={onToggle}>
            <CaretUp size={9} weight="bold" />
          </button>
        </span>
      ) : (
        children
      )}
      {open &&
        (options === 'bar' ? (
          <div className="ui-options-bar" role="group" aria-label={label ?? 'Options'}>
            <div className="ui-options-row">{popover}</div>
          </div>
        ) : (
          <Popover wide={wide} align={align}>
            {popover}
          </Popover>
        ))}
    </div>
  );
}

/**
 * A small button inside an options bar that opens its own popover: a colour
 * chip with its swatches, or a help mark with its tips.
 */
export function BarPop({ label, children, popover, wide }: { label: string; children: ReactNode; popover: ReactNode | ((close: () => void) => ReactNode); wide?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useDismiss(ref, open, () => setOpen(false));
  return (
    <span className="ui-bar-pop" ref={ref}>
      <button type="button" className={cx('ui-bar-button', open && 'open')} title={label} aria-label={label} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {children}
      </button>
      {open && <Popover wide={wide}>{typeof popover === 'function' ? popover(() => setOpen(false)) : popover}</Popover>}
    </span>
  );
}

/** The current colour on a BarPop button: a filled chip, or a ring for an outline colour. */
export function ColorChip({ color, ring }: { color: string; ring?: boolean }) {
  const none = color === 'transparent';
  return <span className={cx('ui-color-chip', ring && 'ring', none && 'none')} style={none ? undefined : ring ? { borderColor: color } : { background: color }} />;
}

// ---------------------------------------------------------------- popovers and menus

/** A floating card anchored to its (position: relative) parent. */
export function Popover({
  children,
  side = 'up',
  align = 'center',
  wide,
  role,
}: {
  children: ReactNode;
  side?: 'up' | 'down';
  align?: 'center' | 'start' | 'end';
  wide?: boolean;
  role?: string;
}) {
  return (
    <div className={cx('ui-popover', side, align, wide && 'wide')} role={role}>
      {children}
    </div>
  );
}

/**
 * Closes a popover on a press outside `ref` or on Escape. Escape is swallowed
 * so it only closes the popover (the canvas keeps its tool and selection).
 */
const dismissStack: object[] = [];

export function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    // With one popover open inside another (a colour card in an options bar), Escape closes the newest only.
    const me = {};
    dismissStack.push(me);
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || dismissStack[dismissStack.length - 1] !== me) return;
      e.stopImmediatePropagation();
      close.current();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      dismissStack.splice(dismissStack.indexOf(me), 1);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, ref]);
}

/**
 * One row of a menu. In a menu with ticks every row keeps the tick column so
 * labels line up; `plain` drops it (command lists, action lists).
 */
export function MenuItem({
  icon,
  label,
  hint,
  checked,
  active,
  plain,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  icon?: ReactNode;
  label: string;
  hint?: ReactNode;
  checked?: boolean;
  /** Highlighted by the keyboard. */
  active?: boolean;
  plain?: boolean;
}) {
  return (
    <button type="button" className={cx('ui-menu-item', active && 'active')} {...rest}>
      {!plain && <span className="ui-menu-check">{checked && <Check size={14} weight="bold" />}</span>}
      {(icon || !plain) && <span className="ui-menu-icon">{icon}</span>}
      <span className="ui-menu-text">{label}</span>
      {hint != null && <span className="ui-menu-hint">{hint}</span>}
    </button>
  );
}

export function MenuSeparator() {
  return <div className="ui-menu-sep" role="separator" />;
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="ui-menu-label">{children}</div>;
}

/** A labelled control inside a popover (segmented, swatches, a field). */
export function MenuGroup({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="ui-menu-group">
      {label && <MenuLabel>{label}</MenuLabel>}
      <div className="ui-menu-control">{children}</div>
    </div>
  );
}

export function MenuNote({ children, tone }: { children: ReactNode; tone?: 'danger' }) {
  return <p className={cx('ui-menu-note', tone)}>{children}</p>;
}

export function MenuTips({ items }: { items: ReactNode[] }) {
  return (
    <ul className="ui-menu-tips">
      {items.map((t, i) => (
        <li key={i}>{t}</li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- cards, dialogs, toasts

/** A raised floating surface (the map card, action lists). */
export function Card({ className, children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('ui-card', className)} {...rest}>
      {children}
    </div>
  );
}

/** A centred dialog over a dimmed page. Pressing the dimmed area closes it. */
export function Dialog({ label, onClose, wide, children }: { label: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  return (
    <div className="ui-overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx('ui-dialog', wide && 'wide')} role="dialog" aria-label={label}>
        {children}
      </div>
    </div>
  );
}

export function DialogHeader({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <header className="ui-dialog-head">
      {icon}
      <span>{title}</span>
      <span className="ui-spacer" />
      {children}
    </header>
  );
}

/** A short confirmation with an optional action ("Undo"). The caller positions it. */
export function Toast({ children, action }: { children: ReactNode; action?: { label: string; run: () => void } }) {
  return (
    <div className="ui-toast" role="status">
      <span>{children}</span>
      {action && (
        <button type="button" onClick={action.run}>
          {action.label}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- glyphs

/** Small 12px glyphs for field prefixes that Phosphor has no icon for. */
function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const RadiusGlyph = () => (
  <Glyph>
    <path d="M2 10.5V6.5a4.5 4.5 0 0 1 4.5-4.5h4" />
  </Glyph>
);

export const PaddingGlyph = () => (
  <Glyph>
    <rect x="1.5" y="1.5" width="9" height="9" rx="1.5" />
    <rect x="4" y="4" width="4" height="4" rx="0.5" strokeDasharray="1.2 1.2" />
  </Glyph>
);

export const WeightGlyph = () => (
  <Glyph>
    <path d="M1.5 2.5h9" strokeWidth="0.8" />
    <path d="M1.5 5.75h9" strokeWidth="1.4" />
    <path d="M1.5 9.5h9" strokeWidth="2.2" />
  </Glyph>
);

export const LengthGlyph = () => (
  <Glyph>
    <path d="M1.5 6h9M1.5 3.5v5M10.5 3.5v5" />
  </Glyph>
);

export const CurveGlyph = () => (
  <Glyph>
    <path d="M1.5 10C3 4 9 4 10.5 10" />
  </Glyph>
);

/** Line weight preview for width choices. */
export const WeightMark = ({ px }: { px: number }) => <i className="ui-weight-mark" style={{ height: Math.max(2, Math.min(10, px * 0.7)) }} />;

// ---------------------------------------------------------------- panels

/** A side panel (library, settings). The app's layout gives it its side and width. */
export function Panel({ className, children, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <aside className={cx('ui-panel', className)} {...rest}>
      {children}
    </aside>
  );
}

/** Sticky panel title with its actions on the right. */
export function PanelHeader({ icon, title, children }: { icon?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <header className="ui-panel-head">
      <span className="ui-panel-title">
        {icon}
        {title}
      </span>
      {children}
    </header>
  );
}

/**
 * Drag handle on a side panel's inner edge. Drag to resize, double-click to
 * reset, or focus it and use the arrow keys. `edge` is the side of the panel
 * the handle sits on, so dragging away from the panel makes it wider.
 */
export function PanelResizer({
  label,
  edge,
  value,
  min,
  max,
  initial,
  onChange,
}: {
  label: string;
  edge: 'left' | 'right';
  value: number;
  min: number;
  max: number;
  initial: number;
  onChange: (w: number) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; w: number } | null>(null);
  const dir = edge === 'right' ? 1 : -1;
  return (
    <div
      className={cx('ui-resizer', edge, dragging && 'dragging')}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, w: value };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        if (start.current) onChange(start.current.w + (e.clientX - start.current.x) * dir);
      }}
      onPointerUp={() => {
        start.current = null;
        setDragging(false);
      }}
      onPointerCancel={() => {
        start.current = null;
        setDragging(false);
      }}
      onDoubleClick={() => onChange(initial)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 48 : 16;
        if (e.key === 'ArrowRight') onChange(value + step * dir);
        else if (e.key === 'ArrowLeft') onChange(value - step * dir);
        else if (e.key === 'Home') onChange(min);
        else if (e.key === 'End') onChange(max);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    />
  );
}

/** A short line drawn solid, dashed or dotted, for line-style choices. */
export function DashMark({ dash }: { dash: 'solid' | 'dashed' | 'dotted' }) {
  return (
    <svg width="18" height="16" viewBox="0 0 18 16" aria-hidden>
      <line x1="2" y1="8" x2="16" y2="8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={dash === 'dashed' ? '4 3' : dash === 'dotted' ? '0.1 3.5' : undefined} />
    </svg>
  );
}
