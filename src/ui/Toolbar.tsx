import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  CaretUp,
  Check,
  CornersOut,
  Cursor,
  Hand,
  ImageSquare,
  LinkSimple,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Selection,
  TextT,
  UploadSimple,
} from '@phosphor-icons/react';
import { actions, editor, useEditor } from '../store/store';
import { insertFiles, insertLink, viewportCenter } from '../canvas/insert';
import { canvasApi } from '../canvas/CanvasView';
import {
  MEDIA_SIZES,
  TEXT_COLORS,
  TEXT_PRESETS,
  TEXT_SIZES,
  setToolPrefs,
  useToolPrefs,
  type MediaSizeId,
  type TextPresetId,
} from '../store/toolPrefs';

type Menu = 'move' | 'text' | 'media' | 'link' | 'zoom' | null;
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
  const [menu, setMenu] = useState<Menu>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Close on outside click / Escape.
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(null);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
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

      {/* Zoom */}
      <div className="zoom-cluster">
        <div className="tool-group">
          <button type="button" className={`tool sm zoom-label ${menu === 'zoom' ? 'active' : ''}`} title="Zoom options" onClick={() => toggle('zoom')}>
            {Math.round(zoom * 100)}%
            <CaretUp size={10} weight="bold" />
          </button>
          {menu === 'zoom' && (
            <div className="popup right">
              <MenuItem icon={<MagnifyingGlassPlus size={18} />} label="Zoom in" hint="⌘+" onClick={() => zoomAtCenter(1.25)} />
              <MenuItem icon={<MagnifyingGlassMinus size={18} />} label="Zoom out" hint="⌘−" onClick={() => zoomAtCenter(0.8)} />
              <div className="menu-sep" />
              {[0.5, 1, 2].map((z) => (
                <MenuItem key={z} label={`Zoom to ${z * 100}%`} hint={z === 1 ? '⌘0' : undefined} checked={Math.abs(zoom - z) < 0.005} onClick={() => (zoomAtCenter(z / zoom), setMenu(null))} />
              ))}
              <div className="menu-sep" />
              <MenuItem icon={<CornersOut size={18} />} label="Zoom to fit" hint="⇧1" onClick={() => (canvasApi.interaction?.zoomToFit(), setMenu(null))} />
              <MenuItem label="Zoom to selection" hint="⇧2" onClick={() => (canvasApi.interaction?.zoomToFit(true), setMenu(null))} />
            </div>
          )}
        </div>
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
    <div className="tool-group">
      {children}
      <button type="button" className={`caret ${open ? 'open' : ''}`} aria-label="Options" title="Options" onClick={onCaret}>
        <CaretUp size={9} weight="bold" />
      </button>
      {open && <div className={`popup ${wide ? 'wide' : ''}`}>{popup}</div>}
    </div>
  );
}

function MenuItem({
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
