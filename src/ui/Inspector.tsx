import type { Item, Source } from '../model/types';
import { createSource, domainOf, guessSourceKind, normalizeUrl } from '../model/factory';
import { measureTextHeight } from '../canvas/textStyle';
import { actions, useEditor } from '../store/store';
import { canvasApi } from '../canvas/CanvasView';
import { ColorField, NumberField, Row, Section, Segmented, Toggle } from './fields';

const TYPE_LABEL: Record<Item['type'], string> = {
  image: 'Image',
  gif: 'GIF',
  video: 'Video',
  text: 'Text note',
  link: 'Link card',
  arrow: 'Arrow',
  stroke: 'Stroke',
  path: 'Pen path',
};

/** Right-side panel that edits the selected item's properties. */
export function Inspector() {
  const selection = useEditor((s) => s.selection);
  const items = useEditor((s) => s.board.items);
  const sel = selection.map((id) => items[id]).filter(Boolean);

  if (!sel.length) return <BoardPanel />;
  if (sel.length > 1) return <MultiPanel items={sel} />;
  return <ItemPanel key={sel[0].id} item={sel[0]} />;
}

function set(item: Item, field: string, patch: Partial<Item>) {
  actions.updateItems([item.id], patch, { coalesce: `${item.id}:${field}` });
}

function ItemPanel({ item }: { item: Item }) {
  const deg = Math.round((item.rotation * 180) / Math.PI);
  const isFramed = item.type !== 'arrow' && item.type !== 'stroke' && item.type !== 'path';
  return (
    <aside className="inspector">
      <header>
        <span className="type-badge">{TYPE_LABEL[item.type]}</span>
        <span className="muted mono small">{item.id}</span>
      </header>

      <Section title="Frame">
        <div className="grid2">
          <Row label="X">
            <NumberField value={item.x} onChange={(x) => set(item, 'x', { x })} />
          </Row>
          <Row label="Y">
            <NumberField value={item.y} onChange={(y) => set(item, 'y', { y })} />
          </Row>
          {isFramed && (
            <>
              <Row label="W">
                <NumberField
                  value={item.w}
                  min={16}
                  onChange={(w) => {
                    if (item.type === 'text') set(item, 'w', { w, h: Math.max(item.h, measureTextHeight({ ...item, w })) });
                    else if (item.type === 'link') set(item, 'w', { w });
                    else set(item, 'w', { w, h: Math.round((w * item.h) / item.w) });
                  }}
                />
              </Row>
              <Row label="H">
                <NumberField
                  value={item.h}
                  min={16}
                  onChange={(h) => {
                    if (item.type === 'text') set(item, 'h', { h: Math.max(h, measureTextHeight(item)) });
                    else if (item.type === 'link') set(item, 'h', { h });
                    else set(item, 'h', { h, w: Math.round((h * item.w) / item.h) });
                  }}
                />
              </Row>
              <Row label="Rotate">
                <NumberField value={deg} suffix="°" onChange={(d) => set(item, 'rotation', { rotation: (d * Math.PI) / 180 })} />
              </Row>
            </>
          )}
          <Row label="Opacity">
            <NumberField
              value={Math.round(item.opacity * 100)}
              min={0}
              max={100}
              suffix="%"
              onChange={(o) => set(item, 'opacity', { opacity: o / 100 })}
            />
          </Row>
        </div>
      </Section>

      <TypeSection item={item} />
      <StorySection item={item} />
      <ArrangeSection ids={[item.id]} locked={item.locked} />
    </aside>
  );
}

function TypeSection({ item }: { item: Item }) {
  switch (item.type) {
    case 'image':
    case 'gif':
    case 'video':
      return (
        <Section title="Appearance">
          <Row label="Corner radius">
            <NumberField value={item.radius} min={0} onChange={(radius) => set(item, 'radius', { radius })} />
          </Row>
          {item.type === 'gif' && (
            <Row label="Playing">
              <Toggle value={item.playing} onChange={(playing) => set(item, 'playing', { playing })} />
            </Row>
          )}
          {item.type === 'video' && (
            <>
              <Row label="Playing">
                <Toggle value={item.playing} onChange={(playing) => set(item, 'playing', { playing })} />
              </Row>
              <Row label="Muted">
                <Toggle value={item.muted} onChange={(muted) => set(item, 'muted', { muted })} />
              </Row>
              <Row label="Loop">
                <Toggle value={item.loop} onChange={(loop) => set(item, 'loop', { loop })} />
              </Row>
            </>
          )}
        </Section>
      );
    case 'text':
      return (
        <Section title="Text">
          <textarea
            className="field-text"
            rows={4}
            value={item.text}
            onChange={(e) => {
              const text = e.target.value;
              set(item, 'text', { text, h: Math.max(measureTextHeight({ ...item, text }), 32) });
            }}
          />
          <Row label="Font size">
            <NumberField
              value={item.fontSize}
              min={4}
              max={400}
              onChange={(fontSize) => set(item, 'fontSize', { fontSize, h: measureTextHeight({ ...item, fontSize }) })}
            />
          </Row>
          <Row label="Align">
            <Segmented
              value={item.align}
              options={[
                { value: 'left', label: 'Left' },
                { value: 'center', label: 'Center' },
                { value: 'right', label: 'Right' },
              ]}
              onChange={(align) => set(item, 'align', { align })}
            />
          </Row>
          <Row label="Text color">
            <ColorField value={item.color} onChange={(color) => set(item, 'color', { color })} />
          </Row>
          <Row label="Background">
            <ColorField value={item.fill} allowNone onChange={(fill) => set(item, 'fill', { fill })} />
          </Row>
          <Row label="Padding">
            <NumberField
              value={item.padding}
              min={0}
              onChange={(padding) => set(item, 'padding', { padding, h: measureTextHeight({ ...item, padding }) })}
            />
          </Row>
          <Row label="Corner radius">
            <NumberField value={item.radius} min={0} onChange={(radius) => set(item, 'radius', { radius })} />
          </Row>
        </Section>
      );
    case 'link':
      return (
        <Section title="Link">
          <Row label="URL">
            <input
              className="field"
              defaultValue={item.url}
              onBlur={(e) => {
                const url = normalizeUrl(e.target.value);
                if (url && url !== item.url) set(item, 'url', { url });
                else e.target.value = item.url;
              }}
            />
          </Row>
          <Row label="Card title">
            <input
              className="field"
              value={item.linkTitle}
              placeholder={domainOf(item.url)}
              onChange={(e) => set(item, 'linkTitle', { linkTitle: e.target.value })}
            />
          </Row>
          <Row label="Background">
            <ColorField value={item.fill} onChange={(fill) => set(item, 'fill', { fill })} />
          </Row>
          <Row label="Text color">
            <ColorField value={item.color} onChange={(color) => set(item, 'color', { color })} />
          </Row>
          <Row label="Corner radius">
            <NumberField value={item.radius} min={0} onChange={(radius) => set(item, 'radius', { radius })} />
          </Row>
          <a className="btn block" href={item.url} target="_blank" rel="noreferrer noopener">
            Open link ↗
          </a>
        </Section>
      );
    case 'arrow':
    case 'stroke':
    case 'path':
      return (
        <Section title="Stroke">
          <Row label="Width">
            <NumberField value={item.strokeWidth} min={0.5} step={0.5} onChange={(strokeWidth) => set(item, 'strokeWidth', { strokeWidth })} />
          </Row>
          <Row label="Color">
            <ColorField value={item.color} onChange={(color) => set(item, 'color', { color })} />
          </Row>
          {item.type === 'path' && <p className="muted small">{item.nodes.length} points. Point editing arrives in step 2.</p>}
        </Section>
      );
  }
}

/** The fields agents search: title, description, tags and sources. */
function StorySection({ item }: { item: Item }) {
  const updateSources = (sources: Source[]) => set(item, 'sources', { sources });
  return (
    <Section title="Story">
      <Row label="Title">
        <input className="field" value={item.title} placeholder="What is this?" onChange={(e) => set(item, 'title', { title: e.target.value })} />
      </Row>
      <label className="stack">
        <span className="row-label">Description</span>
        <textarea
          className="field-text"
          rows={4}
          value={item.description}
          placeholder="How it fits the flow, what to take from it…"
          onChange={(e) => set(item, 'description', { description: e.target.value })}
        />
      </label>
      <Row label="Tags">
        <input
          className="field"
          defaultValue={item.tags.join(', ')}
          placeholder="mood, intro, color"
          onBlur={(e) =>
            set(item, 'tags', {
              tags: e.target.value
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean),
            })
          }
        />
      </Row>
      <div className="stack">
        <span className="row-label">Sources</span>
        {item.sources.map((s, i) => (
          <div className="source" key={s.id}>
            <input
              className="field"
              value={s.url}
              placeholder="https://…"
              onChange={(e) => {
                const url = e.target.value;
                updateSources(item.sources.map((x, j) => (j === i ? { ...x, url, kind: guessSourceKind(url) } : x)));
              }}
            />
            <input
              className="field"
              value={s.label ?? ''}
              placeholder="Label (optional)"
              onChange={(e) => updateSources(item.sources.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
            />
            <span className="source-meta">
              <span className="chip">{s.kind}</span>
              {normalizeUrl(s.url) && (
                <a href={normalizeUrl(s.url)!} target="_blank" rel="noreferrer noopener">
                  open ↗
                </a>
              )}
              <button type="button" className="link-btn" onClick={() => updateSources(item.sources.filter((_, j) => j !== i))}>
                remove
              </button>
            </span>
          </div>
        ))}
        <button type="button" className="btn" onClick={() => updateSources([...item.sources, createSource('')])}>
          + Add source
        </button>
      </div>
    </Section>
  );
}

function ArrangeSection({ ids, locked }: { ids: string[]; locked: boolean }) {
  return (
    <Section title="Arrange">
      <div className="btn-row">
        <button type="button" className="btn" onClick={() => actions.reorder(ids, 'front')} title="]">
          To front
        </button>
        <button type="button" className="btn" onClick={() => actions.reorder(ids, 'back')} title="[">
          To back
        </button>
        <button type="button" className="btn" onClick={() => actions.updateItems(ids, { locked: !locked })}>
          {locked ? 'Unlock' : 'Lock'}
        </button>
        <button type="button" className="btn danger" onClick={() => actions.deleteItems(ids)}>
          Delete
        </button>
      </div>
    </Section>
  );
}

function MultiPanel({ items }: { items: Item[] }) {
  const ids = items.map((i) => i.id);
  const counts = items.reduce<Record<string, number>>((m, i) => ((m[TYPE_LABEL[i.type]] = (m[TYPE_LABEL[i.type]] ?? 0) + 1), m), {});
  const opacity = items.every((i) => i.opacity === items[0].opacity) ? items[0].opacity : 1;
  const allLocked = items.every((i) => i.locked);
  return (
    <aside className="inspector">
      <header>
        <span className="type-badge">{items.length} selected</span>
      </header>
      <p className="muted small pad">
        {Object.entries(counts)
          .map(([k, n]) => `${n} ${k.toLowerCase()}${n > 1 ? 's' : ''}`)
          .join(', ')}
      </p>
      <Section title="Common">
        <Row label="Opacity">
          <NumberField
            value={Math.round(opacity * 100)}
            min={0}
            max={100}
            suffix="%"
            onChange={(o) => actions.updateItems(ids, { opacity: o / 100 }, { coalesce: `multi:opacity:${ids.join()}` })}
          />
        </Row>
        <Row label="Add tag">
          <input
            className="field"
            placeholder="type and press Enter"
            onKeyDown={(e) => {
              const t = e.currentTarget.value.trim();
              if (e.key === 'Enter' && t) {
                actions.updateItems(ids, (it) => ({ tags: it.tags.includes(t) ? it.tags : [...it.tags, t] }));
                e.currentTarget.value = '';
              }
            }}
          />
        </Row>
      </Section>
      <ArrangeSection ids={ids} locked={allLocked} />
    </aside>
  );
}

function BoardPanel() {
  const board = useEditor((s) => s.board);
  const n = board.order.length;
  return (
    <aside className="inspector">
      <header>
        <span className="type-badge">Board</span>
      </header>
      <Section title="Board">
        <Row label="Name">
          <input className="field" value={board.name} onChange={(e) => actions.renameBoard(e.target.value)} />
        </Row>
        <p className="muted small">
          {n} item{n === 1 ? '' : 's'} · saved in this browser
        </p>
        <button type="button" className="btn block" onClick={() => canvasApi.interaction?.zoomToFit()}>
          Zoom to fit everything
        </button>
      </Section>
      <Section title="Tips">
        <ul className="tips">
          <li>Drop images, GIFs or videos anywhere, or paste them.</li>
          <li>Paste a URL to make a link card. Double-click empty space for a text note.</li>
          <li>Scroll to pan, Ctrl/⌘ + scroll or pinch to zoom, hold Space to drag.</li>
          <li>Shift-click or drag a box to select several. Shift while resizing frees the aspect ratio.</li>
          <li>⌘/Ctrl + Z undo, ⌘/Ctrl + D duplicate, [ ] send back or front, Shift+1 fit all.</li>
        </ul>
      </Section>
    </aside>
  );
}
