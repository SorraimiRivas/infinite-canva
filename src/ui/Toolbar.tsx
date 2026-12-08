import { useRef, useState } from 'react';
import { actions, useEditor, type Tool } from '../store/store';
import { insertFiles, insertLink, viewportCenter } from '../canvas/insert';
import { canvasApi } from '../canvas/CanvasView';

const TOOLS: { tool: Tool; label: string; key: string; icon: string }[] = [
  { tool: 'select', label: 'Select', key: 'V', icon: '↖' },
  { tool: 'hand', label: 'Pan', key: 'H', icon: '✋' },
  { tool: 'text', label: 'Text note', key: 'T', icon: 'T' },
];

/** Left floating toolbar: tools, media upload, link, zoom. */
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
      <nav className="toolbar" aria-label="Tools">
        {TOOLS.map((t) => (
          <button
            key={t.tool}
            type="button"
            className={`tool ${tool === t.tool ? 'on' : ''}`}
            title={`${t.label} (${t.key})`}
            onClick={() => actions.setTool(t.tool)}
          >
            {t.icon}
          </button>
        ))}
        <span className="sep" />
        <button type="button" className="tool" title="Add images, GIFs or videos" onClick={() => fileRef.current?.click()}>
          ⊕
        </button>
        <button type="button" className="tool" title="Add a link card" onClick={() => setLinkOpen(true)}>
          🔗
        </button>
        <span className="sep" />
        <button type="button" className="tool" title="Zoom in (⌘/Ctrl +)" onClick={() => zoomBy(1.25)}>
          +
        </button>
        <button type="button" className="tool zoom-label" title="Reset zoom (⌘/Ctrl 0)" onClick={() => zoomBy(1 / zoom)}>
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" className="tool" title="Zoom out (⌘/Ctrl −)" onClick={() => zoomBy(0.8)}>
          −
        </button>
        <button type="button" className="tool" title="Fit all (Shift 1)" onClick={() => canvasApi.interaction?.zoomToFit()}>
          ⤢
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
        <h2>Add a link card</h2>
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
