import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  ArrowsHorizontal,
  LineSegment,
  Question,
  WaveSine,
  Circle,
  Diamond,
  Square,
  Triangle,
  PenNib,
  Scribble,
  CornersOut,
  NavigationArrow,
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
  rememberColor,
  setToolPrefs,
  toolPrefs,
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
  BarPop,
  BarSeparator,
  Button,
  ColorChip,
  ColorField,
  DashMark,
  MenuItem,
  MenuLabel,
  MenuNote,
  MenuSeparator,
  MenuTips,
  Segmented,
  Swatches,
  TextInput,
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
 * Bottom dock. Each tool's options show as a compact bar just above the
 * dock; the arrow to the right of a tool opens it, and so does clicking the
 * tool that is already chosen.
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
  const MoveIcon = moveTool === 'hand' ? Hand : NavigationArrow;

  const group = (m: Exclude<Menu, null>, label: string) => ({ open: menu === m, onToggle: () => toggle(m), caret: true, options: 'bar' as const, label });
  const pickFiles = () => fileRef.current?.click();

  return (
    <div ref={rootRef}>
      <Bar nav label="Tools" className="dock">
        {/* Move / pan */}
        <BarGroup
          {...group('move', 'Move options')}
          popover={
            <>
              <BarButton text on={tool === 'select'} label="Select (V)" onClick={() => actions.setTool('select')}>
                <NavigationArrow size={16} /> Select
              </BarButton>
              <BarButton text on={tool === 'hand'} label="Pan (H)" onClick={() => actions.setTool('hand')}>
                <Hand size={16} /> Pan
              </BarButton>
              <BarSeparator />
              <BarButton text label="Select all (⌘A)" onClick={() => (actions.select([...editor.getState().board.order]), setMenu(null))}>
                <Selection size={16} /> Select all
              </BarButton>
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
        <BarGroup {...group('text', 'Text options')} popover={<TextOptions />}>
          <BarButton on={tool === 'text'} label="Text note" title="Text note (T)" onClick={() => actions.setTool(tool === 'text' ? 'select' : 'text')}>
            <TextT {...ICON} weight={tool === 'text' ? 'bold' : 'regular'} />
          </BarButton>
        </BarGroup>

        {/* Shapes: one tool, one active kind */}
        <BarGroup {...group('shape', 'Shape options')} popover={<ShapeOptions />}>
          <ShapeToolButton current={tool} />
        </BarGroup>

        {/* Arrow, draw, pen */}
        <BarGroup {...group('arrow', 'Arrow options')} popover={<ArrowOptions />}>
          <ToolButton tool="arrow" current={tool} label="Arrow (A)" icon={<ArrowUpRight {...ICON} weight={tool === 'arrow' ? 'bold' : 'regular'} />} />
        </BarGroup>
        <BarGroup {...group('draw', 'Draw options')} popover={<DrawOptions />}>
          <ToolButton tool="draw" current={tool} label="Draw (D)" icon={<Scribble {...ICON} weight={tool === 'draw' ? 'bold' : 'regular'} />} />
        </BarGroup>
        <BarGroup {...group('pen', 'Pen options')} popover={<PenOptions />}>
          <ToolButton tool="pen" current={tool} label="Pen (P)" icon={<PenNib {...ICON} weight={tool === 'pen' ? 'fill' : 'regular'} />} />
        </BarGroup>

        <BarSeparator />

        {/* Media */}
        <BarGroup
          {...group('media', 'Media options')}
          popover={
            <>
              <BarButton text label="Upload images, GIFs, videos" onClick={() => (pickFiles(), setMenu(null))}>
                <UploadSimple size={16} /> Upload
              </BarButton>
              <BarSeparator />
              <MediaSizeOptions />
              <Help label="About adding media">
                <MenuNote>Size is how big pictures land when added. You can also drop files on the canvas or paste them.</MenuNote>
              </Help>
            </>
          }
        >
          <BarButton label="Add media" onClick={pickFiles}>
            <ImageSquare {...ICON} />
          </BarButton>
        </BarGroup>

        {/* Link: the popover is the form */}
        <BarGroup {...group('link', 'Add a link card')} popover={<LinkForm onDone={() => setMenu(null)} />}>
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

/** A help mark at the end of an options bar; its tips open in a small card. */
function Help({ label, children }: { label: string; children: ReactNode }) {
  return (
    <BarPop label={label} wide popover={children}>
      <Question size={16} />
    </BarPop>
  );
}

/** One colour setting: a chip showing the current colour; its card has recent colours, the defaults and a picker. */
function ColorPick({ label, colors, value, onPick, ring }: { label: string; colors: readonly string[]; value: string; onPick: (c: string) => void; ring?: boolean }) {
  return (
    <BarPop label={label} popover={(close) => <ColorCard label={label} colors={colors} value={value} onPick={onPick} close={close} />}>
      <ColorChip color={value} ring={ring} />
    </BarPop>
  );
}

function ColorCard({ label, colors, value, onPick, close }: { label: string; colors: readonly string[]; value: string; onPick: (c: string) => void; close: () => void }) {
  // What was recent when the card opened: the row does not reshuffle while you are choosing.
  const [recent] = useState(() => toolPrefs.getState().recentColors);
  // A colour mixed in the picker counts as used once the card closes, not at every step of the drag.
  const mixed = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (mixed.current) rememberColor(mixed.current);
    },
    [],
  );
  const pick = (c: string) => {
    mixed.current = null;
    rememberColor(c);
    onPick(c);
    close();
  };
  return (
    <>
      {recent.length > 0 && (
        <>
          <MenuLabel>Recent</MenuLabel>
          <Swatches label={`Recent ${label.toLowerCase()}`} colors={recent} value={value} onPick={pick} />
          <MenuLabel>Default</MenuLabel>
        </>
      )}
      <Swatches label={label} colors={colors} value={value} onPick={pick} />
      <ColorField
        value={value}
        onChange={(c) => {
          mixed.current = c;
          onPick(c);
        }}
      />
    </>
  );
}

function TextOptions() {
  const preset = useToolPrefs((s) => s.textPreset);
  const size = useToolPrefs((s) => s.textSize);
  const color = useToolPrefs((s) => s.textColor);
  const effective = color ?? TEXT_PRESETS[preset].color;
  return (
    <>
      <Segmented
        label="Style"
        value={preset}
        options={(Object.keys(TEXT_PRESETS) as TextPresetId[]).map((id) => {
          const p = TEXT_PRESETS[id];
          return {
            value: id,
            label: p.label,
            icon: (
              <span
                className="text-preset"
                style={{
                  background: p.fill === 'transparent' ? 'transparent' : p.fill,
                  color: p.color,
                  borderRadius: Math.min(p.radius, 4),
                  borderStyle: p.fill === 'transparent' ? 'dashed' : 'solid',
                }}
              >
                Aa
              </span>
            ),
          };
        })}
        onChange={(id) => setToolPrefs({ textPreset: id, textColor: null })}
      />
      <BarSeparator />
      <Segmented label="Size" value={size} options={TEXT_SIZES} onChange={(v) => setToolPrefs({ textSize: v })} />
      <BarSeparator />
      <ColorPick label="Text color" colors={TEXT_COLORS} value={effective} onPick={(c) => setToolPrefs({ textColor: c })} />
      <Help label="About text notes">
        <MenuNote>Applies to new notes. Click the canvas with the text tool, or double-click anywhere.</MenuNote>
      </Help>
    </>
  );
}

function MediaSizeOptions() {
  const size = useToolPrefs((s) => s.mediaPlace);
  return (
    <Segmented
      label="Size when added"
      value={size}
      options={(Object.keys(MEDIA_SIZES) as MediaSizeId[]).map((id) => ({ value: id, label: MEDIA_SIZES[id].label }))}
      onChange={(id) => setToolPrefs({ mediaPlace: id })}
    />
  );
}

function LinkForm({ onDone }: { onDone: () => void }) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [error, setError] = useState(false);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (insertLink(url, title, viewportCenter())) onDone();
        else setError(true);
      }}
    >
      <TextInput
        autoFocus
        aria-label="Web address"
        aria-invalid={error}
        title={error ? 'That does not look like a web address.' : 'Tip: you can also paste a URL anywhere on the canvas.'}
        placeholder={error ? 'Enter a web address' : 'https://youtube.com/watch?v=…'}
        value={url}
        onChange={(e) => (setUrl(e.target.value), setError(false))}
      />
      <TextInput aria-label="Title" placeholder="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <Button type="submit" variant="primary">
        Add link
      </Button>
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
      <Segmented
        label="Width"
        value={width}
        options={STROKE_WIDTHS.map((w) => ({ value: w.value, label: w.label, icon: <WeightMark px={w.value} /> }))}
        onChange={onWidth}
      />
      <ColorPick label="Color" colors={STROKE_COLORS} value={color} onPick={onColor} />
    </>
  );
}

function ArrowOptions() {
  const p = useToolPrefs((s) => s);
  return (
    <>
      <Segmented
        label="Type"
        value={p.arrowHeads}
        options={[
          { value: 'arrow', label: 'Arrow', icon: <ArrowRight size={16} /> },
          { value: 'line', label: 'Line', icon: <Minus size={16} /> },
          { value: 'both', label: 'Two-way', icon: <ArrowsHorizontal size={16} /> },
        ]}
        onChange={(v) => setToolPrefs({ arrowHeads: v })}
      />
      <Segmented
        label="Line style"
        value={p.arrowDash}
        options={[
          { value: 'solid', label: 'Solid', icon: <DashMark dash="solid" /> },
          { value: 'dashed', label: 'Dashed', icon: <DashMark dash="dashed" /> },
          { value: 'dotted', label: 'Dotted', icon: <DashMark dash="dotted" /> },
        ]}
        onChange={(v) => setToolPrefs({ arrowDash: v })}
      />
      <Segmented
        label="Path"
        value={p.arrowCurved}
        options={[
          { value: false, label: 'Straight', icon: <LineSegment size={16} /> },
          { value: true, label: 'Curved', icon: <WaveSine size={16} /> },
        ]}
        onChange={(v) => setToolPrefs({ arrowCurved: v })}
      />
      <BarSeparator />
      <StrokeStyle color={p.arrowColor} width={p.arrowWidth} onColor={(c) => setToolPrefs({ arrowColor: c })} onWidth={(w) => setToolPrefs({ arrowWidth: w })} />
      <Help label="About arrows">
        <MenuNote>Drag from one item to another to connect them. The arrow follows when they move. Double-click an arrow to label it.</MenuNote>
      </Help>
    </>
  );
}

function DrawOptions() {
  const p = useToolPrefs((s) => s);
  return (
    <>
      <StrokeStyle color={p.drawColor} width={p.drawWidth} onColor={(c) => setToolPrefs({ drawColor: c })} onWidth={(w) => setToolPrefs({ drawWidth: w })} />
      <BarSeparator />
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
      <Help label="About drawing">
        <MenuNote>Raw, Smooth and Silky set how much a stroke is smoothed. A stylus draws with pressure.</MenuNote>
      </Help>
    </>
  );
}

const PEN_FILLS = ['transparent', '#fff6c9', '#dbe6ff', '#ffd9d2', '#d8f0e2', '#ece3ff', '#1f1d1a'];

function PenOptions() {
  const p = useToolPrefs((s) => s);
  return (
    <>
      <StrokeStyle color={p.penColor} width={p.penWidth} onColor={(c) => setToolPrefs({ penColor: c })} onWidth={(w) => setToolPrefs({ penWidth: w })} />
      <BarSeparator />
      <ColorPick label="Fill when closed" colors={PEN_FILLS} value={p.penFill} onPick={(c) => setToolPrefs({ penFill: c })} />
      <Help label="How the pen works">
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
      </Help>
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

function ShapeOptions() {
  const p = useToolPrefs((s) => s);
  return (
    <>
      <Segmented
        label="Shape"
        value={p.shapeKind}
        options={SHAPES.map((s) => ({ value: s.kind, label: `${s.label}${s.key ? ` (${s.key})` : ''}`, icon: <s.icon size={16} /> }))}
        onChange={(kind) => {
          setToolPrefs({ shapeKind: kind });
          actions.setTool('shape');
        }}
      />
      <BarSeparator />
      <ColorPick label="Fill" colors={SHAPE_FILLS} value={p.shapeFill} onPick={(c) => setToolPrefs({ shapeFill: c })} />
      <ColorPick label="Stroke" ring colors={SHAPE_STROKES} value={p.shapeStroke} onPick={(c) => setToolPrefs({ shapeStroke: c })} />
      <Help label="About shapes">
        <MenuNote>Drag on the canvas to draw. Shift keeps equal sides, Alt draws from the centre.</MenuNote>
      </Help>
    </>
  );
}
