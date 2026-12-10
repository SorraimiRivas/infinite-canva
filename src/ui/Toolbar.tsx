import { useRef, useState, type ReactNode } from 'react';
import {
  ArrowUpRight,
  Circle,
  Diamond,
  Square,
  Triangle,
  PenNib,
  Scribble,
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
import {
  Bar,
  BarButton,
  BarGroup,
  BarSeparator,
  Button,
  MenuGroup,
  MenuItem,
  MenuNote,
  MenuSeparator,
  MenuTips,
  Segmented,
  Swatches,
  TextInput,
  Tile,
  Tiles,
  WeightMark,
  useDismiss,
} from './kit';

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
  const followZoom = useToolPrefs((s) => s.followZoom);
  const mapOpen = useMapState((s) => s.open);
  const [menu, setMenu] = useState<Menu>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useDismiss(rootRef, menu !== null, () => setMenu(null));

  const toggle = (m: Menu) => setMenu((cur) => (cur === m ? null : m));
  const moveTool = tool === 'hand' ? 'hand' : 'select';
  const MoveIcon = moveTool === 'hand' ? Hand : Cursor;

  const group = (m: Exclude<Menu, null>) => ({ open: menu === m, onToggle: () => toggle(m), caret: true });
  const pickFiles = () => fileRef.current?.click();

  return (
    <div ref={rootRef}>
      <Bar nav label="Tools" className="dock">
        {/* Move / pan */}
        <BarGroup
          {...group('move')}
          popover={
            <>
              <MenuItem icon={<Cursor size={18} />} label="Select" hint="V" checked={tool === 'select'} onClick={() => (actions.setTool('select'), setMenu(null))} />
              <MenuItem icon={<Hand size={18} />} label="Pan" hint="H" checked={tool === 'hand'} onClick={() => (actions.setTool('hand'), setMenu(null))} />
              <MenuSeparator />
              <MenuItem icon={<Selection size={18} />} label="Select all" hint="⌘A" onClick={() => (actions.select([...editor.getState().board.order]), setMenu(null))} />
            </>
          }
        >
          <BarButton
            on={tool === 'select' || tool === 'hand'}
            label={moveTool === 'hand' ? 'Pan' : 'Select'}
            title={moveTool === 'hand' ? 'Pan (H)' : 'Select (V)'}
            onClick={() => actions.setTool(moveTool)}
          >
            <MoveIcon {...ICON} weight={tool === moveTool ? 'fill' : 'regular'} />
          </BarButton>
        </BarGroup>

        {/* Text */}
        <BarGroup {...group('text')} popover={<TextOptions />} wide>
          <BarButton on={tool === 'text'} label="Text note" title="Text note (T)" onClick={() => actions.setTool(tool === 'text' ? 'select' : 'text')}>
            <TextT {...ICON} weight={tool === 'text' ? 'bold' : 'regular'} />
          </BarButton>
        </BarGroup>

        {/* Shapes: one tool, one active kind */}
        <BarGroup {...group('shape')} popover={<ShapeOptions onPick={() => setMenu(null)} />} wide>
          <ShapeToolButton current={tool} />
        </BarGroup>

        {/* Arrow, draw, pen */}
        <BarGroup {...group('arrow')} popover={<ArrowOptions />} wide>
          <ToolButton tool="arrow" current={tool} label="Arrow (A)" icon={<ArrowUpRight {...ICON} weight={tool === 'arrow' ? 'bold' : 'regular'} />} />
        </BarGroup>
        <BarGroup {...group('draw')} popover={<DrawOptions />} wide>
          <ToolButton tool="draw" current={tool} label="Draw (D)" icon={<Scribble {...ICON} weight={tool === 'draw' ? 'bold' : 'regular'} />} />
        </BarGroup>
        <BarGroup {...group('pen')} popover={<PenOptions />} wide>
          <ToolButton tool="pen" current={tool} label="Pen (P)" icon={<PenNib {...ICON} weight={tool === 'pen' ? 'fill' : 'regular'} />} />
        </BarGroup>

        <BarSeparator />

        {/* Media */}
        <BarGroup
          {...group('media')}
          popover={
            <>
              <MenuItem icon={<UploadSimple size={18} />} label="Upload images, GIFs, videos…" onClick={() => (pickFiles(), setMenu(null))} />
              <MenuSeparator />
              <MediaSizeOptions />
              <MenuNote>You can also drop files on the canvas or paste them.</MenuNote>
            </>
          }
          wide
        >
          <BarButton label="Add media" onClick={pickFiles}>
            <ImageSquare {...ICON} />
          </BarButton>
        </BarGroup>

        {/* Link: the popover is the form */}
        <BarGroup {...group('link')} popover={<LinkForm onDone={() => setMenu(null)} />} wide>
          <BarButton open={menu === 'link'} label="Add a link card" onClick={() => toggle('link')}>
            <LinkSimple {...ICON} />
          </BarButton>
        </BarGroup>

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
      </Bar>

      {/* View bar: map and zoom together, as one bar like the dock */}
      <Bar label="View" className="view-bar">
        <BarButton on={mapOpen} label="Map" title={mapOpen ? 'Hide map' : 'Show map'} onClick={toggleMap}>
          <MapTrifold size={18} weight={mapOpen ? 'fill' : 'regular'} />
        </BarButton>
        <BarSeparator />
        <BarButton label="Zoom out" title="Zoom out 10%" onClick={() => zoomAtCenter(stepZoom(zoom, -1) / zoom)}>
          <Minus size={14} weight="bold" />
        </BarButton>
        <BarGroup
          open={menu === 'zoom'}
          onToggle={() => toggle('zoom')}
          align="end"
          popover={
            <>
              {[0.5, 1, 2].map((z) => (
                <MenuItem key={z} label={`Zoom to ${z * 100}%`} hint={z === 1 ? '⌘0' : undefined} checked={Math.abs(zoom - z) < 0.005} onClick={() => (zoomAtCenter(z / zoom), setMenu(null))} />
              ))}
              <MenuSeparator />
              <MenuItem icon={<CornersOut size={18} />} label="Zoom to fit" hint="⇧1" onClick={() => (canvasApi.interaction?.zoomToFit(), setMenu(null))} />
              <MenuItem label="Zoom to selection" hint="⇧2" onClick={() => (canvasApi.interaction?.zoomToFit(true), setMenu(null))} />
              <MenuSeparator />
              <MenuItem label="New items follow zoom" checked={followZoom} onClick={() => setToolPrefs({ followZoom: !followZoom })} />
            </>
          }
        >
          <BarButton text className="zoom-level" open={menu === 'zoom'} label={`Zoom ${Math.round(zoom * 100)}%, options`} title="Zoom options" onClick={() => toggle('zoom')}>
            {Math.round(zoom * 100)}%
          </BarButton>
        </BarGroup>
        <BarButton label="Zoom in" title="Zoom in 10%" onClick={() => zoomAtCenter(stepZoom(zoom, 1) / zoom)}>
          <Plus size={14} weight="bold" />
        </BarButton>
      </Bar>
    </div>
  );
}

function TextOptions() {
  const preset = useToolPrefs((s) => s.textPreset);
  const size = useToolPrefs((s) => s.textSize);
  const color = useToolPrefs((s) => s.textColor);
  const effective = color ?? TEXT_PRESETS[preset].color;
  return (
    <>
      <MenuGroup label="Style">
        <Tiles label="Style">
          {(Object.keys(TEXT_PRESETS) as TextPresetId[]).map((id) => {
            const p = TEXT_PRESETS[id];
            return (
              <Tile key={id} label={p.label} on={preset === id} onClick={() => setToolPrefs({ textPreset: id, textColor: null })}>
                <span
                  className="text-preset"
                  style={{
                    background: p.fill === 'transparent' ? 'transparent' : p.fill,
                    color: p.color,
                    borderRadius: Math.min(p.radius, 6),
                    borderStyle: p.fill === 'transparent' ? 'dashed' : 'solid',
                  }}
                >
                  Aa
                </span>
              </Tile>
            );
          })}
        </Tiles>
      </MenuGroup>
      <MenuGroup label="Size">
        <Segmented label="Size" value={size} options={TEXT_SIZES} onChange={(v) => setToolPrefs({ textSize: v })} />
      </MenuGroup>
      <MenuGroup label="Text color">
        <Swatches label="Text color" colors={TEXT_COLORS} value={effective} onPick={(c) => setToolPrefs({ textColor: c })} />
      </MenuGroup>
      <MenuNote>Applies to new notes. Click the canvas with the text tool, or double-click anywhere.</MenuNote>
    </>
  );
}

function MediaSizeOptions() {
  const size = useToolPrefs((s) => s.mediaPlace);
  return (
    <MenuGroup label="Size when added">
      <Segmented
        label="Size when added"
        value={size}
        options={(Object.keys(MEDIA_SIZES) as MediaSizeId[]).map((id) => ({ value: id, label: MEDIA_SIZES[id].label }))}
        onChange={(id) => setToolPrefs({ mediaPlace: id })}
      />
    </MenuGroup>
  );
}

function LinkForm({ onDone }: { onDone: () => void }) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (insertLink(url, title, viewportCenter())) onDone();
        else setError('That does not look like a web address.');
      }}
    >
      <MenuGroup label="Add a link card">
        <TextInput autoFocus aria-label="Web address" placeholder="https://youtube.com/watch?v=…" value={url} onChange={(e) => setUrl(e.target.value)} />
        <TextInput aria-label="Title" placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Button type="submit" variant="primary" block>
          Add link
        </Button>
      </MenuGroup>
      {error && <MenuNote tone="danger">{error}</MenuNote>}
      <MenuNote>Tip: paste a URL anywhere on the canvas.</MenuNote>
    </form>
  );
}

function ToolButton({ tool, current, label, icon }: { tool: Tool; current: Tool; label: string; icon: ReactNode }) {
  return (
    <BarButton on={current === tool} label={label} onClick={() => actions.setTool(current === tool ? 'select' : tool)}>
      {icon}
    </BarButton>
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
      <MenuGroup label="Width">
        <Segmented
          label="Width"
          value={width}
          options={STROKE_WIDTHS.map((w) => ({ value: w.value, label: w.label, icon: <WeightMark px={w.value} /> }))}
          onChange={onWidth}
        />
      </MenuGroup>
      <MenuGroup label="Color">
        <Swatches label="Color" colors={STROKE_COLORS} value={color} onPick={onColor} />
      </MenuGroup>
    </>
  );
}

function ArrowOptions() {
  const p = useToolPrefs((s) => s);
  return (
    <>
      <MenuGroup label="Type">
        <Segmented
          label="Type"
          value={p.arrowHeads}
          options={[
            { value: 'arrow', label: 'Arrow' },
            { value: 'line', label: 'Line' },
            { value: 'both', label: 'Two-way' },
          ]}
          onChange={(v) => setToolPrefs({ arrowHeads: v })}
        />
      </MenuGroup>
      <MenuGroup label="Style">
        <Segmented
          label="Line style"
          value={p.arrowDash}
          options={[
            { value: 'solid', label: 'Solid' },
            { value: 'dashed', label: 'Dashed' },
            { value: 'dotted', label: 'Dotted' },
          ]}
          onChange={(v) => setToolPrefs({ arrowDash: v })}
        />
        <Segmented
          label="Path"
          value={p.arrowCurved}
          options={[
            { value: false, label: 'Straight' },
            { value: true, label: 'Curved' },
          ]}
          onChange={(v) => setToolPrefs({ arrowCurved: v })}
        />
      </MenuGroup>
      <StrokeStyle color={p.arrowColor} width={p.arrowWidth} onColor={(c) => setToolPrefs({ arrowColor: c })} onWidth={(w) => setToolPrefs({ arrowWidth: w })} />
      <MenuNote>Drag from one item to another to connect them. The arrow follows when they move. Double-click an arrow to label it.</MenuNote>
    </>
  );
}

function DrawOptions() {
  const p = useToolPrefs((s) => s);
  return (
    <>
      <StrokeStyle color={p.drawColor} width={p.drawWidth} onColor={(c) => setToolPrefs({ drawColor: c })} onWidth={(w) => setToolPrefs({ drawWidth: w })} />
      <MenuGroup label="Smoothing">
        <Segmented
          label="Smoothing"
          value={p.drawSmoothing}
          options={[
            { value: 0.2, label: 'Raw' },
            { value: 0.5, label: 'Smooth' },
            { value: 0.85, label: 'Silky' },
          ]}
          onChange={(v) => setToolPrefs({ drawSmoothing: v })}
        />
      </MenuGroup>
      <MenuNote>A stylus draws with pressure.</MenuNote>
    </>
  );
}

const PEN_FILLS = ['transparent', '#fff6c9', '#dbe6ff', '#ffd9d2', '#d8f0e2', '#ece3ff', '#1f1d1a'];

function PenOptions() {
  const p = useToolPrefs((s) => s);
  return (
    <>
      <StrokeStyle color={p.penColor} width={p.penWidth} onColor={(c) => setToolPrefs({ penColor: c })} onWidth={(w) => setToolPrefs({ penWidth: w })} />
      <MenuGroup label="Fill when closed">
        <Swatches label="Fill when closed" colors={PEN_FILLS} value={p.penFill} onPick={(c) => setToolPrefs({ penFill: c })} />
      </MenuGroup>
      <MenuTips
        items={[
          <>
            <b>Click</b> for a corner, <b>click and drag</b> for a curve
          </>,
          <>
            <b>Alt</b> while dragging breaks the handle
          </>,
          <>
            Click the first point to close, <b>Enter</b> or double-click to finish
          </>,
          <>
            <b>Double-click</b> a path later to edit its points
          </>,
        ]}
      />
    </>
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
    <BarButton on={on} label={s.label} title={`${s.label}${s.key ? ` (${s.key})` : ''}`} onClick={() => actions.setTool(on ? 'select' : 'shape')}>
      <s.icon {...ICON} weight={on ? 'bold' : 'regular'} />
    </BarButton>
  );
}

function ShapeOptions({ onPick }: { onPick: () => void }) {
  const p = useToolPrefs((s) => s);
  return (
    <>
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
      <MenuSeparator />
      <MenuGroup label="Fill">
        <Swatches label="Fill" colors={SHAPE_FILLS} value={p.shapeFill} onPick={(c) => setToolPrefs({ shapeFill: c })} />
      </MenuGroup>
      <MenuGroup label="Stroke">
        <Swatches label="Stroke" colors={SHAPE_STROKES} value={p.shapeStroke} onPick={(c) => setToolPrefs({ shapeStroke: c })} />
      </MenuGroup>
      <MenuNote>Drag on the canvas to draw. Shift keeps equal sides, Alt draws from the centre.</MenuNote>
    </>
  );
}
