import { openShortcuts, toggleBoardPanel } from '../store/uiState';
import type { ArrowItem, Item, PathItem, ShapeKind, Source } from '../model/types';
import { arrowFromEnds, autoHandles, pathFromWorld, pathNodesWorld, resamplePathNodes } from '../model/curves';
import { addArrowPoint, clearArrowPoints, deleteArrowPoint, deleteNode, editPath, setLineEdit, setNodeKind, useLineEdit } from '../canvas/tools';
import { arrowEnds, createSource, domainOf, guessSourceKind, newId, normalizeUrl } from '../model/factory';
import { measureTextHeight } from '../canvas/textStyle';
import { actions, editor, useEditor } from '../store/store';
import { canvasApi } from '../canvas/CanvasView';
import {
  ArrowClockwise,
  Circle,
  Diamond,
  Square,
  Triangle,
  ArrowRight,
  BezierCurve,
  CircleHalf,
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
  TextAa,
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
import {
  Button,
  ButtonRow,
  Chip,
  ColorDot,
  ColorField,
  CurveGlyph,
  FieldGrid,
  Hint,
  IconButton,
  LengthGlyph,
  LinkButton,
  NumberField,
  PaddingGlyph,
  RadiusGlyph,
  Row,
  Section,
  Segmented,
  TagsField,
  TextArea,
  TextInput,
  Toggle,
  WeightGlyph,
} from './kit';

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
    <IconButton label={board ? 'Close board details' : 'Deselect (Esc)'} onClick={() => (board ? toggleBoardPanel() : actions.select([]))}>
      <X size={14} />
    </IconButton>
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

const SHAPE_LABEL: Record<ShapeKind, string> = { rect: 'Rectangle', ellipse: 'Ellipse', triangle: 'Triangle', diamond: 'Diamond' };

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
  if (item.type === 'shape') return SHAPE_LABEL[item.shape];
  return TYPE_LABEL[item.type];
}

function set(item: Item, field: string, patch: Partial<Item>) {
  actions.updateItems([item.id], patch, { coalesce: `${item.id}:${field}` });
}

function ItemPanel({ item }: { item: Item }) {
  return (
    <aside className="inspector">
      <header>
        <Badge icon={TYPE_ICON[item.type]}>{itemLabel(item)}</Badge>
        <CloseButton />
      </header>

      <ContentSection item={item} />
      <LayoutSection item={item} />
      <TypographySection item={item} />
      <AppearanceSection item={item} />
      {item.type === 'arrow' && <EndsSection arrow={item} />}
      {item.type === 'arrow' && <LinePointsSection arrow={item} />}
      {item.type === 'path' && <PathSection path={item} />}
      <StorySection item={item} />
      <TerritorySection items={[item]} />
      <ArrangeSection ids={[item.id]} locked={item.locked} />
    </aside>
  );
}

/** What the item holds: its text, its link, or how its media plays. */
function ContentSection({ item }: { item: Item }) {
  switch (item.type) {
    case 'text':
      return (
        <Section title="Text">
          <TextArea
            rows={4}
            aria-label="Text"
            value={item.text}
            onChange={(e) => {
              const text = e.target.value;
              set(item, 'text', { text, h: Math.max(measureTextHeight({ ...item, text }), 32) });
            }}
          />
        </Section>
      );
    case 'link':
      return (
        <Section title="Link">
          <Row label="URL">
            <TextInput
              defaultValue={item.url}
              onBlur={(e) => {
                const url = normalizeUrl(e.target.value);
                if (url && url !== item.url) set(item, 'url', { url });
                else e.target.value = item.url;
              }}
            />
          </Row>
          <Row label="Card title">
            <TextInput
              value={item.linkTitle}
              placeholder={domainOf(item.url)}
              onChange={(e) => set(item, 'linkTitle', { linkTitle: e.target.value })}
            />
          </Row>
          <LinkButton href={item.url} icon={<ArrowSquareOut size={14} />}>
            Open link
          </LinkButton>
        </Section>
      );
    case 'gif':
      return (
        <Section title="Playback">
          <Row label="Playing">
            <Toggle value={item.playing} onChange={(playing) => set(item, 'playing', { playing })} />
          </Row>
        </Section>
      );
    case 'video':
      return (
        <Section title="Playback">
          <Row label="Playing">
            <Toggle value={item.playing} onChange={(playing) => set(item, 'playing', { playing })} />
          </Row>
          <Row label="Muted">
            <Toggle value={item.muted} onChange={(muted) => set(item, 'muted', { muted })} />
          </Row>
          <Row label="Loop">
            <Toggle value={item.loop} onChange={(loop) => set(item, 'loop', { loop })} />
          </Row>
        </Section>
      );
    default:
      return null;
  }
}

/** Geometry: where the item is, how big, and its outline (shape, corners, padding). */
function LayoutSection({ item }: { item: Item }) {
  const position = (
    <>
      <NumberField prefix="X" value={item.x} onChange={(x) => set(item, 'x', { x })} />
      <NumberField prefix="Y" value={item.y} onChange={(y) => set(item, 'y', { y })} />
    </>
  );

  if (item.type === 'arrow') {
    const { a, b } = arrowEnds(item);
    const len = Math.round(Math.hypot(b.x - a.x, b.y - a.y));
    return (
      <Section title="Layout">
        <FieldGrid>
          {position}
          <NumberField
            prefix={<LengthGlyph />}
            label="Length"
            value={len}
            min={1}
            onChange={(l) => {
              const k = l / (len || 1);
              set(item, 'length', arrowFromEnds({ ...item, end: { point: item.end.point } }, a, { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }));
            }}
          />
          {!item.via?.length && (
            <NumberField
              prefix={<CurveGlyph />}
              label="Curve"
              value={item.bend}
              onChange={(bend) => set(item, 'bend', arrowFromEnds({ ...item, bend }, a, b))}
            />
          )}
        </FieldGrid>
      </Section>
    );
  }

  if (item.type === 'stroke') {
    return (
      <Section title="Layout">
        <FieldGrid>{position}</FieldGrid>
      </Section>
    );
  }

  if (item.type === 'path') {
    return (
      <Section title="Layout">
        <FieldGrid>
          {position}
          <NumberField
            prefix={<RadiusGlyph />}
            label="Corner radius"
            value={item.cornerRadius}
            min={0}
            onChange={(cornerRadius) => set(item, 'cornerRadius', { cornerRadius })}
          />
        </FieldGrid>
      </Section>
    );
  }

  const deg = Math.round((item.rotation * 180) / Math.PI);
  const hasRadius = item.type !== 'shape' || item.shape === 'rect';
  return (
    <Section title="Layout">
      {item.type === 'shape' && (
        <Segmented
          value={item.shape}
          options={[
            { value: 'rect', label: 'Rectangle', icon: <Square size={16} /> },
            { value: 'ellipse', label: 'Ellipse', icon: <Circle size={16} /> },
            { value: 'triangle', label: 'Triangle', icon: <Triangle size={16} /> },
            { value: 'diamond', label: 'Diamond', icon: <Diamond size={16} /> },
          ]}
          onChange={(shape) => set(item, 'shape', { shape })}
        />
      )}
      <FieldGrid>
        {position}
        <NumberField
          prefix="W"
          label="Width"
          value={item.w}
          min={16}
          onChange={(w) => {
            if (item.type === 'text') set(item, 'w', { w, h: Math.max(item.h, measureTextHeight({ ...item, w })) });
            else if (item.type === 'link' || item.type === 'shape') set(item, 'w', { w });
            else set(item, 'w', { w, h: Math.round((w * item.h) / item.w) });
          }}
        />
        <NumberField
          prefix="H"
          label="Height"
          value={item.h}
          min={16}
          onChange={(h) => {
            if (item.type === 'text') set(item, 'h', { h: Math.max(h, measureTextHeight(item)) });
            else if (item.type === 'link' || item.type === 'shape') set(item, 'h', { h });
            else set(item, 'h', { h, w: Math.round((h * item.w) / item.h) });
          }}
        />
        <NumberField prefix={<ArrowClockwise size={12} />} label="Rotation" value={deg} suffix="°" onChange={(d) => set(item, 'rotation', { rotation: (d * Math.PI) / 180 })} />
        {hasRadius && (
          <NumberField prefix={<RadiusGlyph />} label="Corner radius" value={item.radius} min={0} onChange={(radius) => set(item, 'radius', { radius })} />
        )}
        {item.type === 'text' && (
          <NumberField
            prefix={<PaddingGlyph />}
            label="Padding"
            value={item.padding}
            min={0}
            onChange={(padding) => set(item, 'padding', { padding, h: measureTextHeight({ ...item, padding }) })}
          />
        )}
      </FieldGrid>
      {(item.type === 'image' || item.type === 'gif' || item.type === 'video') && <ActualSizeButton item={item} />}
    </Section>
  );
}

/** Sets a picture back to its own pixel size (1 pixel = 1 board unit), keeping its centre. */
function ActualSizeButton({ item }: { item: Extract<Item, { assetId: string }> }) {
  const meta = useEditor((s) => s.board.assets[item.assetId]);
  if (!meta?.width || !meta.height) return null;
  const { width: w, height: h } = meta;
  const already = Math.abs(item.w - w) < 1 && Math.abs(item.h - h) < 1;
  return (
    <Button
      block
      disabled={already}
      title="Show the picture at its own pixel size, the sharpest it can be at 100% zoom"
      onClick={() => actions.updateItems([item.id], { x: item.x + (item.w - w) / 2, y: item.y + (item.h - h) / 2, w, h })}
    >
      <ArrowsOut size={14} />
      Original size ({w} × {h})
    </Button>
  );
}

/** Size, alignment and colour of the item's text. */
function TypographySection({ item }: { item: Item }) {
  if (item.type === 'text') {
    return (
      <Section title="Typography">
        <FieldGrid>
          <NumberField
            prefix={<TextAa size={12} />}
            label="Font size"
            value={item.fontSize}
            min={4}
            max={400}
            onChange={(fontSize) => set(item, 'fontSize', { fontSize, h: measureTextHeight({ ...item, fontSize }) })}
          />
          <Segmented
            value={item.align}
            options={[
              { value: 'left', label: 'Left', icon: <TextAlignLeft size={16} /> },
              { value: 'center', label: 'Center', icon: <TextAlignCenter size={16} /> },
              { value: 'right', label: 'Right', icon: <TextAlignRight size={16} /> },
            ]}
            onChange={(align) => set(item, 'align', { align })}
          />
        </FieldGrid>
        <Row label="Color">
          <ColorField value={item.color} onChange={(color) => set(item, 'color', { color })} />
        </Row>
      </Section>
    );
  }
  if (item.type === 'link') {
    return (
      <Section title="Typography">
        <Row label="Color">
          <ColorField value={item.color} onChange={(color) => set(item, 'color', { color })} />
        </Row>
      </Section>
    );
  }
  return null;
}

function OpacityRow({ item }: { item: Item }) {
  return (
    <Row label="Opacity">
      <NumberField
        prefix={<CircleHalf size={12} />}
        label="Opacity"
        value={Math.round(item.opacity * 100)}
        min={0}
        max={100}
        suffix="%"
        onChange={(o) => set(item, 'opacity', { opacity: o / 100 })}
      />
    </Row>
  );
}

function WeightField({ item, value, min }: { item: Item; value: number; min: number }) {
  return (
    <NumberField
      prefix={<WeightGlyph />}
      label="Stroke width"
      value={value}
      min={min}
      step={0.5}
      onChange={(strokeWidth) => set(item, 'strokeWidth', { strokeWidth } as Partial<Item>)}
    />
  );
}

/** How the item is painted: fill, stroke and opacity. */
function AppearanceSection({ item }: { item: Item }) {
  switch (item.type) {
    case 'text':
    case 'link':
      return (
        <Section title="Appearance">
          <Row label="Background">
            <ColorField value={item.fill} allowNone={item.type === 'text'} onChange={(fill) => set(item, 'fill', { fill })} />
          </Row>
          <OpacityRow item={item} />
        </Section>
      );
    case 'shape':
      return (
        <Section title="Appearance">
          <Row label="Fill">
            <ColorField value={item.fill} allowNone onChange={(fill) => set(item, 'fill', { fill })} />
          </Row>
          <Row label="Stroke">
            <ColorField value={item.stroke} allowNone onChange={(stroke) => set(item, 'stroke', { stroke })} />
          </Row>
          <Row label="Stroke width">
            <WeightField item={item} value={item.strokeWidth} min={0} />
          </Row>
          <OpacityRow item={item} />
        </Section>
      );
    case 'path':
      return (
        <Section title="Appearance">
          <Row label="Fill">
            <ColorField value={item.fill} allowNone onChange={(fill) => set(item, 'fill', { fill })} />
          </Row>
          <Row label="Stroke">
            <ColorField value={item.color} onChange={(color) => set(item, 'color', { color })} />
          </Row>
          <Row label="Stroke width">
            <WeightField item={item} value={item.strokeWidth} min={0} />
          </Row>
          <OpacityRow item={item} />
        </Section>
      );
    case 'arrow':
      return (
        <Section title="Appearance">
          <Row label="Stroke">
            <ColorField value={item.color} onChange={(color) => set(item, 'color', { color })} />
          </Row>
          <Row label="Stroke width">
            <WeightField item={item} value={item.strokeWidth} min={0.5} />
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
          <OpacityRow item={item} />
        </Section>
      );
    case 'stroke':
      return (
        <Section title="Appearance">
          <Row label="Stroke">
            <ColorField value={item.color} onChange={(color) => set(item, 'color', { color })} />
          </Row>
          <Row label="Stroke width">
            <WeightField item={item} value={item.strokeWidth} min={0.5} />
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
          <OpacityRow item={item} />
          <Hint>{item.points.length} sampled points</Hint>
        </Section>
      );
    default:
      return (
        <Section title="Appearance">
          <OpacityRow item={item} />
        </Section>
      );
  }
}

/** Where a line starts and ends: heads, what it connects, and its label. */
function EndsSection({ arrow }: { arrow: ArrowItem }) {
  const heads = [
    { value: 'none' as const, label: 'None' },
    { value: 'arrow' as const, label: 'Arrow' },
    { value: 'dot' as const, label: 'Dot' },
  ];
  return (
    <Section title="Ends">
      <Row label="Start">
        <Segmented value={arrow.startHead} options={heads} onChange={(startHead) => set(arrow, 'startHead', { startHead })} />
      </Row>
      <Row label="End">
        <Segmented value={arrow.endHead} options={heads} onChange={(endHead) => set(arrow, 'endHead', { endHead })} />
      </Row>
      <Row label="Label">
        <TextInput value={arrow.label} placeholder="then, cuts to…" onChange={(e) => set(arrow, 'label', { label: e.target.value })} />
      </Row>
      <ConnectionInfo arrow={arrow} />
      <Hint>Drag the end handles onto items to connect them, or the middle dot to curve. Shift snaps.</Hint>
    </Section>
  );
}

/** Extra points on a line or arrow: add them with the mouse and drag them anywhere. */
function LinePointsSection({ arrow }: { arrow: ArrowItem }) {
  const editing = useLineEdit((s) => s.id === arrow.id);
  const index = useLineEdit((s) => s.index);
  const count = arrow.via?.length ?? 0;
  return (
    <Section title="Points" action={<span className="ui-section-meta">{count ? `${count} added` : 'None'}</span>}>
      <Button
        block
        pressed={editing}
        onClick={() => setLineEdit(editing ? null : arrow.id)}
        title="Show handles to add points and drag them anywhere on the line"
      >
        <BezierCurve size={16} />
        {editing ? 'Done editing points' : 'Edit points'}
      </Button>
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
          <ButtonRow>
            <Button onClick={() => addArrowPoint(arrow)} title="Add a point in the middle of the longest segment">
              <Plus size={14} /> Add point
            </Button>
            {index !== null && index < count && (
              <Button variant="danger" onClick={() => deleteArrowPoint(arrow, index)}>
                <Trash size={14} /> Delete point
              </Button>
            )}
          </ButtonRow>
          {count > 0 && (
            <Button block onClick={() => clearArrowPoints(arrow)}>
              Remove all points
            </Button>
          )}
          <ul className="ui-tips">
            <li>Drag a + handle to pull a new point out of the line, or double-click the line to add one right there.</li>
            <li>Drag points anywhere. Shift keeps 15° steps from the previous point.</li>
            <li>Double-click a point or press Delete to remove it. Esc or Enter finishes.</li>
          </ul>
        </>
      )}
      {!editing && count > 0 && <Hint>Drag the square handles on the canvas to move points.</Hint>}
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
        <ButtonRow>
          <Button onClick={() => allKinds('corner')} title="Make every point a sharp corner">
            All corners
          </Button>
          <Button onClick={() => allKinds('smooth')} title="Make every point a smooth curve">
            All curves
          </Button>
        </ButtonRow>
        <Row label="Closed">
          <Toggle value={path.closed} onChange={(closed) => set(path, 'closed', { closed })} />
        </Row>
        <Button
          block
          pressed={editing}
          onClick={() => (editing ? actions.setEditing(null) : editPath(path))}
        >
          <BezierCurve size={16} />
          {editing ? 'Done editing points' : 'Edit points'}
        </Button>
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
              <Button variant="danger" onClick={() => deleteNode(path, node.id)}>
                <Trash size={14} /> Delete point
              </Button>
            </>
          ) : (
            <Hint>Click a point to select it.</Hint>
          )}
          <ul className="ui-tips">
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
  if (!from && !to) return <Hint>Not connected to any item.</Hint>;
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
        <TextInput value={item.title} placeholder="What is this?" onChange={(e) => set(item, 'title', { title: e.target.value })} />
      </Row>
      <Row label="Description" stack>
        <TextArea
          rows={3}
          value={item.description}
          aria-label="Description"
          placeholder="How it fits the flow, what to take from it…"
          onChange={(e) => set(item, 'description', { description: e.target.value })}
        />
      </Row>
      <Row label="Tags" stack>
        <TagsField tags={item.tags} onChange={(tags) => set(item, 'tags', { tags })} />
      </Row>
      <Row label="Sources" stack>
        {item.sources.map((s, i) => (
          <div className="ui-source" key={s.id}>
            <TextInput
              value={s.url}
              aria-label="Source URL"
              placeholder="https://…"
              onChange={(e) => {
                const url = e.target.value;
                updateSources(item.sources.map((x, j) => (j === i ? { ...x, url, kind: guessSourceKind(url) } : x)));
              }}
            />
            <div className="ui-inline">
              <TextInput
                value={s.label ?? ''}
                aria-label="Source label"
                placeholder="Label (optional)"
                onChange={(e) => updateSources(item.sources.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
              />
              <Chip>{s.kind}</Chip>
              {normalizeUrl(s.url) && (
                <a href={normalizeUrl(s.url)!} target="_blank" rel="noreferrer noopener" className="ui-icon-button" title="Open source" aria-label="Open source">
                  <ArrowSquareOut size={14} />
                </a>
              )}
              <IconButton label="Remove source" onClick={() => updateSources(item.sources.filter((_, j) => j !== i))}>
                <X size={14} />
              </IconButton>
            </div>
          </div>
        ))}
        <Button onClick={() => updateSources([...item.sources, createSource('')])}>
          <Plus size={14} /> Add source
        </Button>
      </Row>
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
        <div className="ui-chip-list">
          {tids.map((id) => (
            <Chip key={id} color={territories[id].color}>
              {territories[id].name || 'Untitled'}
              {territories[id].mode === 'manual' && <PushPin size={11} />}
            </Chip>
          ))}
        </div>
      )}
      {!tids.length && <Hint>Not in an area yet. Move it near other items, connect it with an arrow, or group it.</Hint>}
      {shared && (
        <>
          <div className="ui-inline">
            <ColorDot label="Area colour" color={shared.color} onChange={(color) => actions.updateTerritory(shared.id, { color })} />
            <TextInput
              value={shared.name}
              aria-label="Area name"
              placeholder="Name this area"
              onChange={(e) => actions.updateTerritory(shared.id, { name: e.target.value })}
            />
          </div>
          <TextArea
            rows={3}
            aria-label="Area description"
            placeholder="What happens in this part of the story? Agents read this too."
            value={shared.description}
            onChange={(e) => actions.updateTerritory(shared.id, { description: e.target.value })}
          />
        </>
      )}
      <ButtonRow>
        <Button title="Make a manual area from the selection" onClick={() => actions.createTerritory(ids)}>
          <Plus size={14} />
          New area
        </Button>
        {shared?.mode === 'auto' && (
          <Button title="Stop this area from following the layout" onClick={() => actions.pinTerritory(shared.id)}>
            <PushPin size={14} />
            Pin
          </Button>
        )}
        {inManual && (
          <Button onClick={() => actions.removeFromTerritories(ids)}>
            <X size={14} />
            Remove
          </Button>
        )}
      </ButtonRow>
    </Section>
  );
}

function ArrangeSection({ ids, locked }: { ids: string[]; locked: boolean }) {
  return (
    <Section title="Arrange">
      <div className="ui-toolbar">
        <IconButton label="Bring to front ( ] )" onClick={() => actions.reorder(ids, 'front')}>
          <SelectionForeground size={18} />
        </IconButton>
        <IconButton label="Send to back ( [ )" onClick={() => actions.reorder(ids, 'back')}>
          <SelectionBackground size={18} />
        </IconButton>
        <IconButton label="Duplicate (⌘/Ctrl D)" onClick={() => duplicate(ids)}>
          <Copy size={18} />
        </IconButton>
        <IconButton label={locked ? 'Unlock' : 'Lock'} on={locked} onClick={() => actions.updateItems(ids, { locked: !locked })}>
          {locked ? <Lock size={18} weight="fill" /> : <LockOpen size={18} />}
        </IconButton>
        <span className="ui-spacer" />
        <IconButton label="Delete" danger onClick={() => actions.deleteItems(ids)}>
          <Trash size={18} />
        </IconButton>
      </div>
    </Section>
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
      <p className="ui-hint ui-pad">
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
          <TextInput value={board.name} onChange={(e) => actions.renameBoard(e.target.value)} />
        </Row>
        <Hint>
          {n} item{n === 1 ? '' : 's'} · saved in this browser
        </Hint>
        <Button block onClick={() => canvasApi.interaction?.zoomToFit()}>
          <ArrowsOut size={16} />
          Zoom to fit everything
        </Button>
      </Section>
      <Section title="Help">
        <Button block onClick={() => openShortcuts()}>
          <Keyboard size={16} />
          Keyboard shortcuts
        </Button>
      </Section>
    </aside>
  );
}
