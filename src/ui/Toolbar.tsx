import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUpRight,
  CaretUp,
  Circle,
  Diamond,
  Square,
  Triangle,
  PenNib,
  Scribble,
  Check,
  CornersOut,
  Cursor,
  Hand,
  ImageSquare,
  LinkSimple,
  MapTrifold,
  Minus,
  Plus,
  Selection,
  TextT,
  UploadSimple,
} from '@phosphor-icons/react';
import { actions, editor, useEditor, type Tool } from '../store/store';
import { insertFiles, insertLink, viewportCenter } from '../canvas/insert';
import { canvasApi } from '../canvas/CanvasView';
import {
  STROKE_COLORS,
  STROKE_WIDTHS,
  MEDIA_SIZES,
  SHAPE_FILLS,
  SHAPE_STROKES,
  TEXT_COLORS,
  TEXT_PRESETS,
  TEXT_SIZES,
  setToolPrefs,
  useToolPrefs,
  type MediaSizeId,
  type TextPresetId,
} from '../store/toolPrefs';
import type { ShapeKind } from '../model/types';
import { stepZoom } from '../model/geometry';
import { toggleMap, useMapState } from '../store/mapState';

type Menu = 'move' | 'text' | 'shape' | 'arrow' | 'draw' | 'pen' | 'media' | 'link' | 'zoom' | null;
const ICON = { size: 20 } as const;

function zoomAtCenter(factor: number) {
  const r = canvasApi.renderer;
  if (!r) return;
  const b = r.canvas.getBoundingClientRect();
  canvasApi.interaction?.zoomAt({ x: b.width / 2, y: b.height / 2 }, factor);
}

/**
 * Bottom dock. Each tool has a popup (Figma style) with its actions and
 * options; the caret next to a tool opens it.
 */
export function Toolbar() {
  const tool = useEditor((s) => s.tool);
  const zoom = useEditor((s) => s.camera.zoom);
  const mapOpen = useMapState((s) => s.open);
  const [menu, setMenu] = useState<Menu>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Close on outside click / Escape.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setMenu(null);
    };
    // Escape closes the popup only, so the canvas keeps the chosen tool.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      setMenu(null);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menu]);

  const toggle = (m: Menu) => setMenu((cur) => (cur === m ? null : m));
  const moveTool = tool === 'hand' ? 'hand' : 'select';
  const MoveIcon = moveTool === 'hand' ? Hand : Cursor;

  return (
    <div ref={rootRef}>
      <nav className="dock" aria-label="Tools">
        {/* Move / pan */}
        <ToolGroup
          open={menu === 'move'}
          onCaret={() => toggle('move')}
          popup={
            <>
              <MenuItem icon={<Cursor size={18} />} label="Select" hint="V" checked={tool === 'select'} onClick={() => (actions.setTool('select'), setMenu(null))} />
              <MenuItem icon={<Hand size={18} />} label="Pan" hint="H" checked={tool === 'hand'} onClick={() => (actions.setTool('hand'), setMenu(null))} />
              <div className="menu-sep" />
              <MenuItem icon={<Selection size={18} />} label="Select all" hint="⌘A" onClick={() => (actions.select([...editor.getState().board.order]), setMenu(null))} />
            </>
          }
        >
          <button
            type="button"
            className={`tool ${tool === 'select' || tool === 'hand' ? 'on' : ''}`}
            title={moveTool === 'hand' ? 'Pan (H)' : 'Select (V)'}
            aria-label={moveTool === 'hand' ? 'Pan' : 'Select'}
            onClick={() => actions.setTool(moveTool)}
          >
            <MoveIcon {...ICON} weight={tool === moveTool ? 'fill' : 'regular'} />
          </button>
        </ToolGroup>

        {/* Text */}
        <ToolGroup open={menu === 'text'} onCaret={() => toggle('text')} popup={<TextOptions />} wide>
          <button
            type="button"
            className={`tool ${tool === 'text' ? 'on' : ''}`}
            title="Text note (T)"
            aria-label="Text note"
            onClick={() => actions.setTool(tool === 'text' ? 'select' : 'text')}
          >
            <TextT {...ICON} weight={tool === 'text' ? 'bold' : 'regular'} />
          </button>
        </ToolGroup>

        {/* Shapes: one tool, one active kind */}
        <ToolGroup open={menu === 'shape'} onCaret={() => toggle('shape')} popup={<ShapeOptions onPick={() => setMenu(null)} />} wide>
          <ShapeToolButton current={tool} />
        </ToolGroup>

        {/* Arrow, draw, pen */}
        <ToolGroup open={menu === 'arrow'} onCaret={() => toggle('arrow')} popup={<ArrowOptions />} wide>
          <ToolButton tool="arrow" current={tool} label="Arrow (A)" icon={<ArrowUpRight {...ICON} weight={tool === 'arrow' ? 'bold' : 'regular'} />} />
        </ToolGroup>
        <ToolGroup open={menu === 'draw'} onCaret={() => toggle('draw')} popup={<DrawOptions />} wide>
          <ToolButton tool="draw" current={tool} label="Draw (D)" icon={<Scribble {...ICON} weight={tool === 'draw' ? 'bold' : 'regular'} />} />
        </ToolGroup>
        <ToolGroup open={menu === 'pen'} onCaret={() => toggle('pen')} popup={<PenOptions />} wide>
          <ToolButton tool="pen" current={tool} label="Pen (P)" icon={<PenNib {...ICON} weight={tool === 'pen' ? 'fill' : 'regular'} />} />
        </ToolGroup>

        <span className="sep" />

        {/* Media */}
        <ToolGroup
          open={menu === 'media'}
          onCaret={() => toggle('media')}
          popup={
            <>
              <MenuItem icon={<UploadSimple size={18} />} label="Upload images, GIFs, videos…" onClick={() => (fileRef.current?.click(), setMenu(null))} />
              <div className="menu-sep" />
              <div className="menu-label">Size when added</div>
              <MediaSizeOptions />
              <p className="menu-note">You can also drop files on the canvas or paste them.</p>
            </>
          }
          wide
        >
          <button type="button" className="tool" title="Add media" aria-label="Add media" onClick={() => fileRef.current?.click()}>
            <ImageSquare {...ICON} />
          </button>
        </ToolGroup>

        {/* Link: the popup is the form */}
        <ToolGroup open={menu === 'link'} onCaret={() => toggle('link')} popup={<LinkForm onDone={() => setMenu(null)} />} wide>
          <button
            type="button"
            className={`tool ${menu === 'link' ? 'active' : ''}`}
            title="Add a link card"
            aria-label="Add a link card"
            onClick={() => toggle('link')}
          >
            <LinkSimple {...ICON} />
          </button>
        </ToolGroup>

        <input
          ref={fileRef}
          type="file"
          accept="image/*,video/*"
          multiple
          hidden
          onChange={(e) => {
            void insertFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </nav>

      {/* View bar: map and zoom together, as one bar like the dock */}
      <div className="zoom-cluster" role="group" aria-label="View">
        <button type="button" className={`tool sm ${mapOpen ? 'on' : ''}`} title={mapOpen ? 'Hide map' : 'Show map'} aria-label="Map" aria-pressed={mapOpen} onClick={toggleMap}>
          <MapTrifold size={18} weight={mapOpen ? 'fill' : 'regular'} />
        </button>
        <span className="sep" />
        <button type="button" className="tool sm" title="Zoom out 10%" aria-label="Zoom out" onClick={() => zoomAtCenter(stepZoom(zoom, -1) / zoom)}>
          <Minus size={14} weight="bold" />
        </button>
        <div className="tool-group">
          <button type="button" className={`tool sm zoom-label ${menu === 'zoom' ? 'active' : ''}`} title="Zoom options" aria-label={`Zoom ${Math.round(zoom * 100)}%, options`} onClick={() => toggle('zoom')}>
            {Math.round(zoom * 100)}%
          </button>
          {menu === 'zoom' && (
            <div className="popup right">
              {[0.5, 1, 2].map((z) => (
                <MenuItem key={z} label={`Zoom to ${z * 100}%`} hint={z === 1 ? '⌘0' : undefined} checked={Math.abs(zoom - z) < 0.005} onClick={() => (zoomAtCenter(z / zoom), setMenu(null))} />
              ))}
              <div className="menu-sep" />
              <MenuItem icon={<CornersOut size={18} />} label="Zoom to fit" hint="⇧1" onClick={() => (canvasApi.interaction?.zoomToFit(), setMenu(null))} />
              <MenuItem label="Zoom to selection" hint="⇧2" onClick={() => (canvasApi.interaction?.zoomToFit(true), setMenu(null))} />
            </div>
          )}
        </div>
        <button type="button" className="tool sm" title="Zoom in 10%" aria-label="Zoom in" onClick={() => zoomAtCenter(stepZoom(zoom, 1) / zoom)}>
          <Plus size={14} weight="bold" />
        </button>
      </div>
    </div>
  );
}

function ToolGroup({
  children,
  popup,
  open,
  onCaret,
  wide,
}: {
  children: ReactNode;
  popup: ReactNode;
  open: boolean;
  onCaret: () => void;
  wide?: boolean;
}) {
  return (
    <div
      className={`tool-group ${open ? 'open' : ''}`}
      onClickCapture={(e) => {
        // Figma-style: clicking the tool that is already active opens its options.
        const t = (e.target as HTMLElement).closest('.tool');
        if (t?.classList.contains('on') && !open) {
          e.stopPropagation();
          onCaret();
        }
      }}
    >
      {children}
      <button type="button" className={`caret ${open ? 'open' : ''}`} aria-label="Options" title="Options" onClick={onCaret}>
        <CaretUp size={9} weight="bold" />
      </button>
      {open && <div className={`popup ${wide ? 'wide' : ''}`}>{popup}</div>}
    </div>
  );
}

export function MenuItem({
  icon,
  label,
  hint,
  checked,
  onClick,
}: {
  icon?: ReactNode;
  label: string;
  hint?: string;
  checked?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="menu-item" onClick={onClick}>
      <span className="menu-check">{checked && <Check size={14} weight="bold" />}</span>
      <span className="menu-icon">{icon}</span>
      <span className="menu-text">{label}</span>
      {hint && <span className="menu-hint">{hint}</span>}
    </button>
  );
}

function TextOptions() {
  const preset = useToolPrefs((s) => s.textPreset);
  const size = useToolPrefs((s) => s.textSize);
  const color = useToolPrefs((s) => s.textColor);
  const effective = color ?? TEXT_PRESETS[preset].color;
  return (
    <div className="options">
      <div className="menu-label">Style</div>
      <div className="preset-grid">
        {(Object.keys(TEXT_PRESETS) as TextPresetId[]).map((id) => {
          const p = TEXT_PRESETS[id];
          return (
            <button
              key={id}
              type="button"
              className={`preset ${preset === id ? 'on' : ''}`}
              onClick={() => setToolPrefs({ textPreset: id, textColor: null })}
              title={p.label}
            >
              <span
                className="preset-swatch"
                style={{
                  background: p.fill === 'transparent' ? 'transparent' : p.fill,
                  color: p.color,
                  borderRadius: Math.min(p.radius, 6),
                  borderStyle: p.fill === 'transparent' ? 'dashed' : 'solid',
                }}
              >
                Aa
              </span>
              <span className="preset-label">{p.label}</span>
            </button>
          );
        })}
      </div>
      <div className="menu-label">Size</div>
      <div className="segmented full">
        {TEXT_SIZES.map((s) => (
          <button key={s.value} type="button" className={size === s.value ? 'on' : ''} onClick={() => setToolPrefs({ textSize: s.value })}>
            {s.label}
          </button>
        ))}
      </div>
      <div className="menu-label">Text color</div>
      <div className="swatches">
        {TEXT_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className={`swatch ${effective === c ? 'on' : ''}`}
            style={{ background: c }}
            aria-label={c}
            title={c}
            onClick={() => setToolPrefs({ textColor: c })}
          />
        ))}
      </div>
      <p className="menu-note">Applies to new notes. Click the canvas with the text tool, or double-click anywhere.</p>
    </div>
  );
}

function MediaSizeOptions() {
  const size = useToolPrefs((s) => s.mediaSize);
  return (
    <div className="segmented full pad-x">
      {(Object.keys(MEDIA_SIZES) as MediaSizeId[]).map((id) => (
        <button key={id} type="button" className={size === id ? 'on' : ''} onClick={() => setToolPrefs({ mediaSize: id })}>
          {MEDIA_SIZES[id].label}
        </button>
      ))}
    </div>
  );
}

function LinkForm({ onDone }: { onDone: () => void }) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  return (
    <form
      className="options"
      onSubmit={(e) => {
        e.preventDefault();
        if (insertLink(url, title, viewportCenter())) onDone();
        else setError('That does not look like a web address.');
      }}
    >
      <div className="menu-label">Add a link card</div>
      <input className="field" autoFocus placeholder="https://youtube.com/watch?v=…" value={url} onChange={(e) => setUrl(e.target.value)} />
      <input className="field" placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
      {error && <p className="error small">{error}</p>}
      <button type="submit" className="btn primary block">
        Add link
      </button>
      <p className="menu-note">Tip: paste a URL anywhere on the canvas.</p>
    </form>
  );
}

function ToolButton({ tool, current, label, icon }: { tool: Tool; current: Tool; label: string; icon: ReactNode }) {
  return (
    <button
      type="button"
      className={`tool ${current === tool ? 'on' : ''}`}
      title={label}
      aria-label={label}
      onClick={() => actions.setTool(current === tool ? 'select' : tool)}
    >
      {icon}
    </button>
  );
}

function StrokeStyle({
  color,
  width,
  onColor,
  onWidth,
}: {
  color: string;
  width: number;
  onColor: (c: string) => void;
  onWidth: (w: number) => void;
}) {
  return (
    <>
      <div className="menu-label">Width</div>
      <div className="segmented full pad-x">
        {STROKE_WIDTHS.map((w) => (
          <button key={w.value} type="button" className={width === w.value ? 'on' : ''} title={`${w.value}px`} onClick={() => onWidth(w.value)}>
            <span className="width-dot" style={{ height: Math.max(2, Math.min(10, w.value * 0.7)) }} />
            {w.label}
          </button>
        ))}
      </div>
      <div className="menu-label">Color</div>
      <div className="swatches">
        {STROKE_COLORS.map((c) => (
          <button key={c} type="button" className={`swatch ${color === c ? 'on' : ''}`} style={{ background: c }} aria-label={c} title={c} onClick={() => onColor(c)} />
        ))}
      </div>
    </>
  );
}

function ArrowOptions() {
  const p = useToolPrefs((s) => s);
  return (
    <div className="options">
      <div className="menu-label">Type</div>
      <div className="segmented full pad-x">
        {(
          [
            ['arrow', 'Arrow'],
            ['line', 'Line'],
            ['both', 'Two-way'],
          ] as const
        ).map(([v, l]) => (
          <button key={v} type="button" className={p.arrowHeads === v ? 'on' : ''} onClick={() => setToolPrefs({ arrowHeads: v })}>
            {l}
          </button>
        ))}
      </div>
      <div className="menu-label">Style</div>
      <div className="segmented full pad-x">
        {(['solid', 'dashed', 'dotted'] as const).map((v) => (
          <button key={v} type="button" className={p.arrowDash === v ? 'on' : ''} onClick={() => setToolPrefs({ arrowDash: v })}>
            {v[0].toUpperCase() + v.slice(1)}
          </button>
        ))}
      </div>
      <div className="segmented full pad-x">
        <button type="button" className={!p.arrowCurved ? 'on' : ''} onClick={() => setToolPrefs({ arrowCurved: false })}>
          Straight
        </button>
        <button type="button" className={p.arrowCurved ? 'on' : ''} onClick={() => setToolPrefs({ arrowCurved: true })}>
          Curved
        </button>
      </div>
      <StrokeStyle color={p.arrowColor} width={p.arrowWidth} onColor={(c) => setToolPrefs({ arrowColor: c })} onWidth={(w) => setToolPrefs({ arrowWidth: w })} />
      <p className="menu-note">Drag from one item to another to connect them. The arrow follows when they move. Double-click an arrow to label it.</p>
    </div>
  );
}

function DrawOptions() {
  const p = useToolPrefs((s) => s);
  return (
    <div className="options">
      <StrokeStyle color={p.drawColor} width={p.drawWidth} onColor={(c) => setToolPrefs({ drawColor: c })} onWidth={(w) => setToolPrefs({ drawWidth: w })} />
      <div className="menu-label">Smoothing</div>
      <div className="segmented full pad-x">
        {(
          [
            [0.2, 'Raw'],
            [0.5, 'Smooth'],
            [0.85, 'Silky'],
          ] as const
        ).map(([v, l]) => (
          <button key={v} type="button" className={p.drawSmoothing === v ? 'on' : ''} onClick={() => setToolPrefs({ drawSmoothing: v })}>
            {l}
          </button>
        ))}
      </div>
      <p className="menu-note">A stylus draws with pressure.</p>
    </div>
  );
}

function PenOptions() {
  const p = useToolPrefs((s) => s);
  return (
    <div className="options">
      <StrokeStyle color={p.penColor} width={p.penWidth} onColor={(c) => setToolPrefs({ penColor: c })} onWidth={(w) => setToolPrefs({ penWidth: w })} />
      <div className="menu-label">Fill when closed</div>
      <div className="swatches">
        <button
          type="button"
          className={`swatch none ${p.penFill === 'transparent' ? 'on' : ''}`}
          aria-label="No fill"
          title="No fill"
          onClick={() => setToolPrefs({ penFill: 'transparent' })}
        />
        {['#fff6c9', '#dbe6ff', '#ffd9d2', '#d8f0e2', '#ece3ff', '#1f1d1a'].map((c) => (
          <button key={c} type="button" className={`swatch ${p.penFill === c ? 'on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => setToolPrefs({ penFill: c })} />
        ))}
      </div>
      <ul className="menu-tips">
        <li>
          <b>Click</b> for a corner, <b>click and drag</b> for a curve
        </li>
        <li>
          <b>Alt</b> while dragging breaks the handle
        </li>
        <li>
          Click the first point to close, <b>Enter</b> or double-click to finish
        </li>
        <li>
          <b>Double-click</b> a path later to edit its points
        </li>
      </ul>
    </div>
  );
}

export const SHAPES: { kind: ShapeKind; label: string; key?: string; icon: typeof Square }[] = [
  { kind: 'rect', label: 'Rectangle', key: 'R', icon: Square },
  { kind: 'ellipse', label: 'Ellipse', key: 'O', icon: Circle },
  { kind: 'triangle', label: 'Triangle', icon: Triangle },
  { kind: 'diamond', label: 'Diamond', icon: Diamond },
];

function ShapeToolButton({ current }: { current: Tool }) {
  const kind = useToolPrefs((s) => s.shapeKind);
  const s = SHAPES.find((x) => x.kind === kind) ?? SHAPES[0];
  const on = current === 'shape';
  return (
    <button
      type="button"
      className={`tool ${on ? 'on' : ''}`}
      title={`${s.label}${s.key ? ` (${s.key})` : ''}`}
      aria-label={s.label}
      onClick={() => actions.setTool(on ? 'select' : 'shape')}
    >
      <s.icon {...ICON} weight={on ? 'bold' : 'regular'} />
    </button>
  );
}

function ShapeOptions({ onPick }: { onPick: () => void }) {
  const p = useToolPrefs((s) => s);
  return (
    <div className="options">
      <div role="radiogroup" aria-label="Shape">
        {SHAPES.map((s) => (
          <MenuItem
            key={s.kind}
            icon={<s.icon size={18} />}
            label={s.label}
            hint={s.key}
            checked={p.shapeKind === s.kind}
            onClick={() => {
              setToolPrefs({ shapeKind: s.kind });
              actions.setTool('shape');
              onPick();
            }}
          />
        ))}
      </div>
      <div className="menu-sep" />
      <div className="menu-label">Fill</div>
      <Swatches colors={SHAPE_FILLS} value={p.shapeFill} onPick={(c) => setToolPrefs({ shapeFill: c })} />
      <div className="menu-label">Stroke</div>
      <Swatches colors={SHAPE_STROKES} value={p.shapeStroke} onPick={(c) => setToolPrefs({ shapeStroke: c })} />
      <p className="menu-note">Drag on the canvas to draw. Shift keeps equal sides, Alt draws from the centre.</p>
    </div>
  );
}

function Swatches({ colors, value, onPick }: { colors: string[]; value: string; onPick: (c: string) => void }) {
  return (
    <div className="swatches">
      {colors.map((c) =>
        c === 'transparent' ? (
          <button key={c} type="button" className={`swatch none ${value === c ? 'on' : ''}`} aria-label="None" title="None" onClick={() => onPick(c)} />
        ) : (
          <button key={c} type="button" className={`swatch ${value === c ? 'on' : ''}`} style={{ background: c }} aria-label={c} title={c} onClick={() => onPick(c)} />
        ),
      )}
    </div>
  );
}
