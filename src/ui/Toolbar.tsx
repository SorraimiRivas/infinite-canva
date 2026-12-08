import { useRef, useState } from 'react';
import { actions, useEditor, type Tool } from '../store/store';
import { insertFiles, insertLink, viewportCenter } from '../canvas/insert';
import { canvasApi } from '../canvas/CanvasView';
import {
  CornersOut,
  Cursor,
  Hand,
  ImageSquare,
  LinkSimple,
  Minus,
  Plus,
  TextT,
  type Icon,
} from '@phosphor-icons/react';

const TOOLS: { tool: Tool; label: string; key: string; icon: Icon }[] = [
  { tool: 'select', label: 'Select', key: 'V', icon: Cursor },
  { tool: 'hand', label: 'Pan', key: 'H', icon: Hand },
  { tool: 'text', label: 'Text note', key: 'T', icon: TextT },
];

const ICON = { size: 20 } as const;

/** Bottom dock with the tools, and a zoom cluster in the bottom-right corner. */
export function Toolbar() {
  const tool = useEditor((s) => s.tool);
  const zoom = useEditor((s) => s.camera.zoom);
  const fileRef = useRef<HTMLInputElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);

  const zoomBy = (f: number) => {
    const r = canvasApi.renderer;
    if (!r) return;
    const b = r.canvas.getBoundingClientRect();
    canvasApi.interaction?.zoomAt({ x: b.width / 2, y: b.height / 2 }, f);
  };

  return (
    <>
      <nav className="dock" aria-label="Tools">
        {TOOLS.map((t) => (
          <button
            key={t.tool}
            type="button"
            className={`tool ${tool === t.tool ? 'on' : ''}`}
            title={`${t.label} (${t.key})`}
            aria-label={t.label}
            onClick={() => actions.setTool(t.tool)}
          >
            <t.icon {...ICON} weight={tool === t.tool ? 'fill' : 'regular'} />
          </button>
        ))}
        <span className="sep" />
        <button type="button" className="tool" title="Add images, GIFs or videos" aria-label="Add media" onClick={() => fileRef.current?.click()}>
          <ImageSquare {...ICON} />
        </button>
        <button type="button" className="tool" title="Add a link card" aria-label="Add link" onClick={() => setLinkOpen(true)}>
          <LinkSimple {...ICON} />
        </button>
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
      <div className="zoom-cluster" aria-label="Zoom">
        <button type="button" className="tool sm" title="Zoom out (⌘/Ctrl −)" aria-label="Zoom out" onClick={() => zoomBy(0.8)}>
          <Minus size={16} />
        </button>
        <button type="button" className="tool sm zoom-label" title="Reset to 100% (⌘/Ctrl 0)" onClick={() => zoomBy(1 / zoom)}>
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" className="tool sm" title="Zoom in (⌘/Ctrl +)" aria-label="Zoom in" onClick={() => zoomBy(1.25)}>
          <Plus size={16} />
        </button>
        <span className="vsep" />
        <button type="button" className="tool sm" title="Fit all (Shift 1)" aria-label="Fit all" onClick={() => canvasApi.interaction?.zoomToFit()}>
          <CornersOut size={16} />
        </button>
      </div>
      {linkOpen && <LinkDialog onClose={() => setLinkOpen(false)} />}
    </>
  );
}

function LinkDialog({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (insertLink(url, title, viewportCenter())) onClose();
    else setError('That does not look like a web address.');
  };
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form className="modal" onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="modal-title">
          <LinkSimple size={18} />
          <h2>Add a link card</h2>
        </div>
        <input className="field" autoFocus placeholder="https://youtube.com/watch?v=…" value={url} onChange={(e) => setUrl(e.target.value)} />
        <input className="field" placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
        {error && <p className="error">{error}</p>}
        <div className="btn-row end">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            Add
          </button>
        </div>
      </form>
    </div>
  );
}
