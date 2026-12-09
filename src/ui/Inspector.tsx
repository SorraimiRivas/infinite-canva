import { openShortcuts, toggleBoardPanel } from '../store/uiState';
import type { ArrowItem, Item, PathItem, Source } from '../model/types';
import { arrowFromEnds, autoHandles, pathFromWorld, pathNodesWorld, resamplePathNodes } from '../model/curves';
import { addArrowPoint, clearArrowPoints, deleteArrowPoint, deleteNode, editPath, setLineEdit, setNodeKind, useLineEdit } from '../canvas/tools';
import { arrowEnds, createSource, domainOf, guessSourceKind, newId, normalizeUrl } from '../model/factory';
import { measureTextHeight } from '../canvas/textStyle';
import { actions, editor, useEditor } from '../store/store';
import { canvasApi } from '../canvas/CanvasView';
import {
  ArrowRight,
  BezierCurve,
  ArrowSquareOut,
  ArrowUpRight,
  FilmStrip,
  Gif,
  ImageSquare,
  LinkSimple,
  PenNib,
  Scribble,
  Shapes,
  Stack,
  TextT,
  type Icon,
  ArrowsOut,
  Copy,
  Lock,
  LockOpen,
  MapTrifold,
  Plus,
  PushPin,
  SelectionBackground,
  SelectionForeground,
  TextAlignCenter,
  TextAlignLeft,
  TextAlignRight,
  Trash,
  X,
  Keyboard,
} from '@phosphor-icons/react';
import { ColorField, NumberField, Row, Section, TagsField, Segmented, Toggle } from './fields';

const TYPE_ICON: Record<Item['type'], Icon> = {
  image: ImageSquare,
  gif: Gif,
  video: FilmStrip,
  text: TextT,
  link: LinkSimple,
  shape: Shapes,
  arrow: ArrowUpRight,
  stroke: Scribble,
  path: PenNib,
};

function CloseButton({ board }: { board?: boolean }) {
  return (
    <button
      type="button"
      className="btn icon"
      title={board ? 'Close board details' : 'Deselect (Esc)'}
      aria-label={board ? 'Close board details' : 'Deselect'}
      onClick={() => (board ? toggleBoardPanel() : actions.select([]))}
    >
      <X size={14} />
    </button>
  );
}

function Badge({ icon: I, children }: { icon: Icon; children: React.ReactNode }) {
  return (
    <span className="type-badge">
      <I size={16} />
      {children}
    </span>
  );
}

const TYPE_LABEL: Record<Item['type'], string> = {
  image: 'Image',
  gif: 'GIF',
  video: 'Video',
  text: 'Text note',
  link: 'Link card',
  shape: 'Shape',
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

function itemLabel(item: Item) {
  if (item.type === 'arrow') return item.startHead === 'none' && item.endHead === 'none' ? 'Line' : 'Arrow';
  if (item.type === 'shape') return item.shape === 'ellipse' ? 'Ellipse' : 'Rectangle';
  return TYPE_LABEL[item.type];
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
        <Badge icon={TYPE_ICON[item.type]}>{itemLabel(item)}</Badge>
        <CloseButton />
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
                    else if (item.type === 'link' || item.type === 'shape') set(item, 'w', { w });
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
                    else if (item.type === 'link' || item.type === 'shape') set(item, 'h', { h });
                    else set(item, 'h', { h, w: Math.round((h * item.w) / item.h) });
                  }}
                />
              </Row>
              <Row label="Rotate" wide>
                <NumberField value={deg} suffix="°" onChange={(d) => set(item, 'rotation', { rotation: (d * Math.PI) / 180 })} />
              </Row>
            </>
          )}
          <Row label="Opacity" wide>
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
      <TerritorySection items={[item]} />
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
          <Row label="Radius">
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
                { value: 'left', label: 'Left', icon: <TextAlignLeft size={16} /> },
                { value: 'center', label: 'Center', icon: <TextAlignCenter size={16} /> },
                { value: 'right', label: 'Right', icon: <TextAlignRight size={16} /> },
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
          <Row label="Radius">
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
          <Row label="Radius">
            <NumberField value={item.radius} min={0} onChange={(radius) => set(item, 'radius', { radius })} />
          </Row>
          <a className="btn block" href={item.url} target="_blank" rel="noreferrer noopener">
            <ArrowSquareOut size={16} />
            Open link
          </a>
        </Section>
      );
    case 'shape':
      return (
        <Section title="Shape">
          <Row label="Shape">
            <Segmented
              value={item.shape}
              options={[
                { value: 'rect', label: 'Rectangle' },
                { value: 'ellipse', label: 'Ellipse' },
              ]}
              onChange={(shape) => set(item, 'shape', { shape })}
            />
          </Row>
          <Row label="Fill">
            <ColorField value={item.fill} allowNone onChange={(fill) => set(item, 'fill', { fill })} />
          </Row>
          <Row label="Stroke">
            <ColorField value={item.stroke} allowNone onChange={(stroke) => set(item, 'stroke', { stroke })} />
          </Row>
          <Row label="Stroke width">
            <NumberField value={item.strokeWidth} min={0} step={0.5} onChange={(strokeWidth) => set(item, 'strokeWidth', { strokeWidth })} />
          </Row>
          {item.shape === 'rect' && (
            <Row label="Radius">
              <NumberField value={item.radius} min={0} onChange={(radius) => set(item, 'radius', { radius })} />
            </Row>
          )}
        </Section>
      );
    case 'arrow': {
      const heads = [
        { value: 'none' as const, label: 'None' },
        { value: 'arrow' as const, label: 'Arrow' },
        { value: 'dot' as const, label: 'Dot' },
      ];
      const { a, b } = arrowEnds(item);
      const len = Math.round(Math.hypot(b.x - a.x, b.y - a.y));
      return (
        <>
        <Section title={itemLabel(item)}>
          <Row label="Length">
            <NumberField
              value={len}
              min={1}
              onChange={(l) => {
                const k = l / (len || 1);
                set(item, 'length', arrowFromEnds({ ...item, end: { point: item.end.point } }, a, { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }));
              }}
            />
          </Row>
          <Row label="Width">
            <NumberField value={item.strokeWidth} min={0.5} step={0.5} onChange={(strokeWidth) => set(item, 'strokeWidth', { strokeWidth })} />
          </Row>
          <Row label="Color">
            <ColorField value={item.color} onChange={(color) => set(item, 'color', { color })} />
          </Row>
          <Row label="Start">
            <Segmented value={item.startHead} options={heads} onChange={(startHead) => set(item, 'startHead', { startHead })} />
          </Row>
          <Row label="End">
            <Segmented value={item.endHead} options={heads} onChange={(endHead) => set(item, 'endHead', { endHead })} />
          </Row>
          <Row label="Style">
            <Segmented
              value={item.dash}
              options={[
                { value: 'solid', label: 'Solid' },
                { value: 'dashed', label: 'Dashed' },
                { value: 'dotted', label: 'Dotted' },
              ]}
              onChange={(dash) => set(item, 'dash', { dash })}
            />
          </Row>
          {!item.via?.length && (
            <Row label="Curve">
              <NumberField
                value={item.bend}
                onChange={(bend) => {
                  const next = { ...item, bend };
                  set(item, 'bend', arrowFromEnds(next, a, b));
                }}
              />
            </Row>
          )}
          <Row label="Label">
            <input className="field" value={item.label} placeholder="then, cuts to…" onChange={(e) => set(item, 'label', { label: e.target.value })} />
          </Row>
          <ConnectionInfo arrow={item} />
          <p className="muted small">Drag the end handles onto items to connect them, or the middle dot to curve. Shift snaps.</p>
        </Section>
        <LinePointsSection arrow={item} />
        </>
      );
    }
    case 'stroke':
      return (
        <Section title="Stroke">
          <Row label="Width">
            <NumberField
              value={item.strokeWidth}
              min={0.5}
              step={0.5}
              onChange={(strokeWidth) => set(item, 'strokeWidth', { strokeWidth })}
            />
          </Row>
          <Row label="Color">
            <ColorField value={item.color} onChange={(color) => set(item, 'color', { color })} />
          </Row>
          <Row label="Smoothing">
            <NumberField
              value={Math.round(item.smoothing * 100)}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => set(item, 'smoothing', { smoothing: v / 100 })}
            />
          </Row>
          <p className="muted small">{item.points.length} sampled points</p>
        </Section>
      );
    case 'path':
      return <PathSection path={item} />;
  }
}

/** Extra points on a line or arrow: add them with the mouse and drag them anywhere. */
function LinePointsSection({ arrow }: { arrow: ArrowItem }) {
  const editing = useLineEdit((s) => s.id === arrow.id);
  const index = useLineEdit((s) => s.index);
  const count = arrow.via?.length ?? 0;
  return (
    <Section title="Points">
      <Row label="Points">
        <span className="muted">{count ? `${count} added` : 'None yet'}</span>
      </Row>
      <button
        type="button"
        className={`btn block ${editing ? 'primary' : ''}`}
        aria-pressed={editing}
        onClick={() => setLineEdit(editing ? null : arrow.id)}
        title="Show handles to add points and drag them anywhere on the line"
      >
        <BezierCurve size={16} />
        {editing ? 'Done editing points' : 'Edit points'}
      </button>
      {count > 0 && (
        <Row label="Through points">
          <Segmented
            value={arrow.curved ? 'curved' : 'straight'}
            options={[
              { value: 'straight', label: 'Straight' },
              { value: 'curved', label: 'Curved' },
            ]}
            onChange={(v) => set(arrow, 'curved', { curved: v === 'curved' })}
          />
        </Row>
      )}
      {editing && (
        <>
          <div className="btn-row">
            <button type="button" className="btn" onClick={() => addArrowPoint(arrow)} title="Add a point in the middle of the longest segment">
              <Plus size={14} /> Add point
            </button>
            {index !== null && index < count && (
              <button type="button" className="btn danger" onClick={() => deleteArrowPoint(arrow, index)}>
                <Trash size={14} /> Delete point
              </button>
            )}
          </div>
          {count > 0 && (
            <button type="button" className="btn block" onClick={() => clearArrowPoints(arrow)}>
              Remove all points
            </button>
          )}
          <ul className="tips">
            <li>Drag a + handle to pull a new point out of the line, or double-click the line to add one right there.</li>
            <li>Drag points anywhere. Shift keeps 15° steps from the previous point.</li>
            <li>Double-click a point or press Delete to remove it. Esc or Enter finishes.</li>
          </ul>
        </>
      )}
      {!editing && count > 0 && <p className="muted small">Drag the square handles on the canvas to move points.</p>}
    </Section>
  );
}

function PathSection({ path }: { path: PathItem }) {
  const editing = useEditor((s) => s.editingId === path.id);
  const nodeId = useEditor((s) => s.nodeId);
  const node = path.nodes.find((n) => n.id === nodeId);
  const resample = (count: number) => {
    const world = pathNodesWorld(path);
    const nodes = resamplePathNodes({ ...path, nodes: world }, count, newId);
    actions.updateItems([path.id], pathFromWorld(path, nodes), { coalesce: `${path.id}:points` });
  };
  const allKinds = (kind: 'corner' | 'smooth') => {
    const world = pathNodesWorld(path);
    const n = world.length;
    const nodes = world.map((k, i) => {
      if (kind === 'corner') return { ...k, kind, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 } };
      const prev = path.closed || i > 0 ? world[(i - 1 + n) % n].point : null;
      const next = path.closed || i < n - 1 ? world[(i + 1) % n].point : null;
      return { ...k, kind, ...autoHandles(prev, k.point, next) };
    });
    actions.updateItems([path.id], pathFromWorld(path, nodes));
  };
  return (
    <>
      <Section title="Path">
        <Row label="Points">
          <NumberField value={path.nodes.length} min={path.closed ? 3 : 2} max={200} onChange={resample} />
        </Row>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => allKinds('corner')} title="Make every point a sharp corner">
            All corners
          </button>
          <button type="button" className="btn" onClick={() => allKinds('smooth')} title="Make every point a smooth curve">
            All curves
          </button>
        </div>
        <Row label="Closed">
          <Toggle value={path.closed} onChange={(closed) => set(path, 'closed', { closed })} />
        </Row>
        <Row label="Radius">
          <NumberField value={path.cornerRadius} min={0} onChange={(cornerRadius) => set(path, 'cornerRadius', { cornerRadius })} />
        </Row>
        <Row label="Width">
          <NumberField value={path.strokeWidth} min={0} step={0.5} onChange={(strokeWidth) => set(path, 'strokeWidth', { strokeWidth })} />
        </Row>
        <Row label="Stroke">
          <ColorField value={path.color} onChange={(color) => set(path, 'color', { color })} />
        </Row>
        <Row label="Fill">
          <ColorField value={path.fill} allowNone onChange={(fill) => set(path, 'fill', { fill })} />
        </Row>
        <button
          type="button"
          className={`btn block ${editing ? 'primary' : ''}`}
          onClick={() => (editing ? actions.setEditing(null) : editPath(path))}
        >
          <BezierCurve size={16} />
          {editing ? 'Done editing points' : 'Edit points'}
        </button>
      </Section>
      {editing && (
        <Section title="Selected point">
          {node ? (
            <>
              <Row label="Type">
                <Segmented
                  value={node.kind}
                  options={[
                    { value: 'corner', label: 'Corner' },
                    { value: 'smooth', label: 'Smooth' },
                    { value: 'symmetric', label: 'Symmetric' },
                  ]}
                  onChange={(kind) => setNodeKind(path, node.id, kind)}
                />
              </Row>
              <button type="button" className="btn danger" onClick={() => deleteNode(path, node.id)}>
                <Trash size={14} /> Delete point
              </button>
            </>
          ) : (
            <p className="muted small">Click a point to select it.</p>
          )}
          <ul className="tips">
            <li>Drag points and their handles. Alt-drag a handle to break it into a corner.</li>
            <li>Double-click a point to switch corner / curve, or a line to add a point.</li>
            <li>Delete removes the selected point. Esc or Enter finishes.</li>
          </ul>
        </Section>
      )}
    </>
  );
}

function ConnectionInfo({ arrow }: { arrow: ArrowItem }) {
  const items = useEditor((s) => s.board.items);
  const name = (id?: string) => {
    const it = id ? items[id] : undefined;
    if (!it) return null;
    return it.title || (it.type === 'text' ? it.text.slice(0, 24) : it.type === 'link' ? it.linkTitle || domainOf(it.url) : itemLabel(it));
  };
  const from = name(arrow.start.itemId);
  const to = name(arrow.end.itemId);
  if (!from && !to) return <p className="muted small">Not connected to any item.</p>;
  return (
    <p className="connection">
      <span>{from ?? 'free end'}</span>
      <ArrowRight size={12} />
      <span>{to ?? 'free end'}</span>
    </p>
  );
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
        <TagsField tags={item.tags} onChange={(tags) => set(item, 'tags', { tags })} />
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
                <a href={normalizeUrl(s.url)!} target="_blank" rel="noreferrer noopener" className="inline-icon">
                  open <ArrowSquareOut size={12} />
                </a>
              )}
              <button type="button" className="link-btn" onClick={() => updateSources(item.sources.filter((_, j) => j !== i))} aria-label="Remove source">
                <X size={12} /> remove
              </button>
            </span>
          </div>
        ))}
        <button type="button" className="btn" onClick={() => updateSources([...item.sources, createSource('')])}>
          <Plus size={14} /> Add source
        </button>
      </div>
    </Section>
  );
}

/** Which map areas the selection is in; group it, describe the area. */
function TerritorySection({ items }: { items: Item[] }) {
  const territories = useEditor((s) => s.board.territories);
  const members = items.filter((i) => i.type !== 'arrow');
  if (!members.length) return null;
  const ids = members.map((i) => i.id);
  const tids = [...new Set(members.flatMap((i) => i.territoryIds ?? []))].filter((id) => territories[id]);
  const shared = tids.length === 1 && members.every((i) => i.territoryIds?.includes(tids[0])) ? territories[tids[0]] : null;
  const inManual = tids.some((id) => territories[id].mode === 'manual');
  return (
    <Section title="Area">
      {tids.length > 0 && (
        <div className="territory-chips">
          {tids.map((id) => (
            <span key={id} className="territory-chip">
              <i style={{ background: territories[id].color }} />
              {territories[id].name || 'Untitled'}
              {territories[id].mode === 'manual' && <PushPin size={11} />}
            </span>
          ))}
        </div>
      )}
      {!tids.length && <p className="muted small">Not in an area yet. Move it near other items, connect it with an arrow, or group it.</p>}
      {shared && (
        <>
          <div className="area-name-row">
            <label className="swatch-input" style={{ background: shared.color }} title="Area colour">
              <input type="color" value={shared.color} onChange={(e) => actions.updateTerritory(shared.id, { color: e.target.value })} />
            </label>
            <input
              className="field"
              value={shared.name}
              aria-label="Area name"
              placeholder="Name this area"
              onChange={(e) => actions.updateTerritory(shared.id, { name: e.target.value })}
            />
          </div>
          <textarea
            className="field-text"
            rows={3}
            placeholder="What happens in this part of the story? Agents read this too."
            value={shared.description}
            onChange={(e) => actions.updateTerritory(shared.id, { description: e.target.value })}
          />
        </>
      )}
      <div className="btn-row">
        <button type="button" className="btn" title="Make a manual area from the selection" onClick={() => actions.createTerritory(ids)}>
          <Plus size={14} />
          New area
        </button>
        {shared?.mode === 'auto' && (
          <button type="button" className="btn" title="Stop this area from following the layout" onClick={() => actions.pinTerritory(shared.id)}>
            <PushPin size={14} />
            Pin
          </button>
        )}
        {inManual && (
          <button type="button" className="btn" onClick={() => actions.removeFromTerritories(ids)}>
            <X size={14} />
            Remove
          </button>
        )}
      </div>
    </Section>
  );
}

function ArrangeSection({ ids, locked }: { ids: string[]; locked: boolean }) {
  return (
    <Section title="Arrange">
      <div className="icon-row">
        <IconBtn label="Bring to front ( ] )" onClick={() => actions.reorder(ids, 'front')}>
          <SelectionForeground size={18} />
        </IconBtn>
        <IconBtn label="Send to back ( [ )" onClick={() => actions.reorder(ids, 'back')}>
          <SelectionBackground size={18} />
        </IconBtn>
        <IconBtn label="Duplicate (⌘/Ctrl D)" onClick={() => duplicate(ids)}>
          <Copy size={18} />
        </IconBtn>
        <IconBtn label={locked ? 'Unlock' : 'Lock'} on={locked} onClick={() => actions.updateItems(ids, { locked: !locked })}>
          {locked ? <Lock size={18} weight="fill" /> : <LockOpen size={18} />}
        </IconBtn>
        <span className="spacer" />
        <IconBtn label="Delete" danger onClick={() => actions.deleteItems(ids)}>
          <Trash size={18} />
        </IconBtn>
      </div>
    </Section>
  );
}

function IconBtn({
  label,
  onClick,
  children,
  danger,
  on,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  danger?: boolean;
  on?: boolean;
}) {
  return (
    <button type="button" className={`icon-btn ${danger ? 'danger' : ''} ${on ? 'on' : ''}`} title={label} aria-label={label} onClick={onClick}>
      {children}
    </button>
  );
}

function duplicate(ids: string[]) {
  const { board } = editor.getState();
  const now = Date.now();
  const copies = ids
    .map((id) => board.items[id])
    .filter(Boolean)
    .map((it) => ({ ...structuredClone(it), id: newId(), x: it.x + 24, y: it.y + 24, createdAt: now, updatedAt: now }));
  actions.addItems(copies);
}

function MultiPanel({ items }: { items: Item[] }) {
  const ids = items.map((i) => i.id);
  const counts = items.reduce<Record<string, number>>((m, i) => ((m[TYPE_LABEL[i.type]] = (m[TYPE_LABEL[i.type]] ?? 0) + 1), m), {});
  const opacity = items.every((i) => i.opacity === items[0].opacity) ? items[0].opacity : 1;
  const allLocked = items.every((i) => i.locked);
  return (
    <aside className="inspector">
      <header>
        <Badge icon={Stack}>{items.length} selected</Badge>
        <CloseButton />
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
        <Row label="Tags">
          <TagsField
            tags={[...new Set(items.flatMap((i) => i.tags))].filter((t) => items.every((i) => i.tags.includes(t)))}
            placeholder="Add to all"
            onChange={(next) => {
              const shared = [...new Set(items.flatMap((i) => i.tags))].filter((t) => items.every((i) => i.tags.includes(t)));
              const removed = shared.filter((t) => !next.includes(t));
              const added = next.filter((t) => !shared.includes(t));
              actions.updateItems(ids, (it) => ({ tags: [...it.tags.filter((t) => !removed.includes(t)), ...added.filter((t) => !it.tags.includes(t))] }));
            }}
          />
        </Row>
      </Section>
      <TerritorySection items={items} />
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
        <Badge icon={MapTrifold}>Board</Badge>
        <CloseButton board />
      </header>
      <Section title="Board">
        <Row label="Name">
          <input className="field" value={board.name} onChange={(e) => actions.renameBoard(e.target.value)} />
        </Row>
        <p className="muted small">
          {n} item{n === 1 ? '' : 's'} · saved in this browser
        </p>
        <button type="button" className="btn block" onClick={() => canvasApi.interaction?.zoomToFit()}>
          <ArrowsOut size={16} />
          Zoom to fit everything
        </button>
      </Section>
      <Section title="Help">
        <button type="button" className="btn block" onClick={() => openShortcuts()}>
          <Keyboard size={16} />
          Keyboard shortcuts
        </button>
      </Section>
    </aside>
  );
}
