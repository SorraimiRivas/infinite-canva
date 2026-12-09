import { useEffect, useMemo, useRef, useState } from 'react';
import { CaretDown, CaretUp, MapTrifold, PushPin } from '@phosphor-icons/react';
import type { Board, Camera, Territory } from '../model/types';
import { aabb, unionRects, type Rect } from '../model/geometry';
import { groupingOf, territoryShape, TERRITORY_COLORS } from '../model/territories';
import { actions, editor, useEditor } from '../store/store';
import { mapState, useMapState } from '../store/mapState';
import { viewportSize } from '../canvas/insert';
import { canvasApi } from '../canvas/CanvasView';
import { isMobile } from '../store/uiState';
import { Toggle } from './fields';
import { onThemeChange } from '../theme/theme';

const MAP_W = 222;
const MAP_H = 138;

/** World rect the minimap shows: all content plus the current view. */
function mapWorld(board: Board, cam: Camera): Rect {
  const vp = viewportSize();
  const view = { x: cam.x, y: cam.y, w: vp.w / cam.zoom, h: vp.h / cam.zoom };
  const content = unionRects(board.order.map((id) => board.items[id]).filter(Boolean).map(aabb));
  const r = content ? unionRects([content, view])! : view;
  const pad = Math.max(r.w, r.h) * 0.06;
  return { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 };
}

function fit(world: Rect) {
  const s = Math.min(MAP_W / world.w, MAP_H / world.h);
  return { s, ox: (MAP_W - world.w * s) / 2 - world.x * s, oy: (MAP_H - world.h * s) / 2 - world.y * s };
}

/** Bottom-right map: minimap of the whole board and a legend of its territories. */
export function MapPanel() {
  // Phones start with the map folded so the canvas stays clear.
  const [open, setOpen] = useState(() => !isMobile() && window.innerWidth > 1180);
  const territories = useEditor((s) => s.board.territories);
  const list = useMemo(() => Object.values(territories).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })), [territories]);
  return (
    <div className={`map-panel ${open ? 'open' : ''}`}>
      <button type="button" className="map-head" onClick={() => setOpen(!open)} title={open ? 'Hide map' : 'Show map'}>
        <MapTrifold size={16} weight="duotone" aria-label="Map" />
        <span className="map-label">Map</span>
        <span className="muted small map-count">{list.length ? `${list.length} area${list.length === 1 ? '' : 's'}` : ''}</span>
        <span className="map-caret">{open ? <CaretDown size={12} /> : <CaretUp size={12} />}</span>
      </button>
      {open && (
        <>
          <Minimap />
          <Legend list={list} />
          <GroupingControls />
        </>
      )}
    </div>
  );
}

function Minimap() {
  const ref = useRef<HTMLCanvasElement>(null);
  const hover = useMapState((s) => s.hoverTerritoryId);
  const frame = useRef<{ world: Rect; s: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = MAP_W * dpr;
    canvas.height = MAP_H * dpr;
    const ctx = canvas.getContext('2d')!;
    let raf = 0;
    const draw = () => {
      raf = 0;
      const { board, camera } = editor.getState();
      const world = mapWorld(board, camera);
      const f = fit(world);
      frame.current = { world, ...f };
      const X = (x: number) => x * f.s + f.ox;
      const Y = (y: number) => y * f.s + f.oy;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, MAP_W, MAP_H);
      const { gap } = groupingOf(board);
      const hoverId = mapState.getState().hoverTerritoryId;
      for (const t of Object.values(board.territories)) {
        const shape = territoryShape(t, board.items, gap);
        if (!shape) continue;
        ctx.beginPath();
        for (const loop of shape.loops) {
          loop.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
          ctx.closePath();
        }
        ctx.globalAlpha = t.id === hoverId ? 0.5 : 0.28;
        ctx.fillStyle = t.color;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = t.color;
        ctx.lineWidth = t.id === hoverId ? 1.5 : 1;
        ctx.setLineDash([3, 2.5]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const css = getComputedStyle(document.documentElement);
      const token = (n: string) => css.getPropertyValue(`--${n}`).trim();
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = token('map-ink');
      for (const id of board.order) {
        const it = board.items[id];
        if (!it || it.type === 'arrow') continue;
        const r = aabb(it);
        ctx.fillRect(X(r.x), Y(r.y), Math.max(1.5, r.w * f.s), Math.max(1.5, r.h * f.s));
      }
      ctx.globalAlpha = 1;
      const vp = viewportSize();
      ctx.strokeStyle = token('map-gold');
      ctx.lineWidth = 1.5;
      ctx.fillStyle = 'rgba(212, 175, 90, 0.08)';
      const vx = X(camera.x);
      const vy = Y(camera.y);
      const vw = (vp.w / camera.zoom) * f.s;
      const vh = (vp.h / camera.zoom) * f.s;
      ctx.fillRect(vx, vy, vw, vh);
      ctx.strokeRect(vx, vy, vw, vh);
    };
    const request = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    draw();
    const unsub = editor.subscribe((s, p) => {
      if (s.board !== p.board || s.camera !== p.camera) request();
    });
    const unsubTheme = onThemeChange(request);
    return () => {
      unsub();
      unsubTheme();
      cancelAnimationFrame(raf);
    };
  }, [hover]);

  const toWorld = (e: React.PointerEvent) => {
    const f = frame.current;
    if (!f) return null;
    const b = ref.current!.getBoundingClientRect();
    // The minimap may be drawn smaller than MAP_W on phones.
    const k = MAP_W / b.width;
    return { x: ((e.clientX - b.left) * k - f.ox) / f.s, y: ((e.clientY - b.top) * k - f.oy) / f.s };
  };
  const centerOn = (p: { x: number; y: number }) => {
    const cam = editor.getState().camera;
    const vp = viewportSize();
    actions.setCamera({ ...cam, x: p.x - vp.w / 2 / cam.zoom, y: p.y - vp.h / 2 / cam.zoom });
  };

  return (
    <canvas
      ref={ref}
      className="minimap"
      style={{ width: MAP_W, height: MAP_H }}
      title="Click to jump, drag to pan"
      onPointerDown={(e) => {
        const p = toWorld(e);
        if (!p) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        canvasApi.interaction?.flyToCenter(p, editor.getState().camera.zoom, 300);
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const p = toWorld(e);
        if (!p) return;
        canvasApi.interaction?.cancelFlight();
        centerOn(p);
      }}
    />
  );
}

function Legend({ list }: { list: Territory[] }) {
  if (!list.length)
    return <p className="muted small map-empty">Place items near each other or connect them with arrows, and they form colored areas here.</p>;
  return (
    <ul className="legend">
      {list.map((t) => (
        <LegendRow key={t.id} t={t} />
      ))}
    </ul>
  );
}

function LegendRow({ t }: { t: Territory }) {
  const [editing, setEditing] = useState(false);
  const [palette, setPalette] = useState(false);
  const fly = () => {
    const { board } = editor.getState();
    const shape = territoryShape(t, board.items, groupingOf(board).gap);
    if (shape) canvasApi.interaction?.flyTo(shape.bounds, { pad: 60, maxZoom: 1 });
  };
  return (
    <li
      className="legend-row"
      onMouseEnter={() => mapState.setState({ hoverTerritoryId: t.id })}
      onMouseLeave={() => mapState.setState({ hoverTerritoryId: null })}
    >
      <button type="button" className="swatch" style={{ background: t.color }} title="Change color" onClick={() => setPalette(!palette)} />
      {editing ? (
        <input
          className="field legend-name"
          autoFocus
          defaultValue={t.name}
          onBlur={(e) => {
            actions.updateTerritory(t.id, { name: e.target.value.trim() || t.name });
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') setEditing(false);
            e.stopPropagation();
          }}
        />
      ) : (
        <button type="button" className="legend-name" title="Go there · double-click to rename" onClick={fly} onDoubleClick={() => setEditing(true)}>
          {t.name || 'Untitled'}
        </button>
      )}
      {t.mode === 'manual' && <PushPin size={12} className="muted" aria-label="Manual group" />}
      <span className="muted small">{t.memberIds.length}</span>
      {palette && (
        <div className="legend-palette">
          {TERRITORY_COLORS.map((c) => (
            <button
              type="button"
              key={c}
              className={`swatch ${c === t.color ? 'on' : ''}`}
              style={{ background: c }}
              onClick={() => {
                actions.updateTerritory(t.id, { color: c });
                setPalette(false);
              }}
            />
          ))}
        </div>
      )}
    </li>
  );
}

function GroupingControls() {
  const raw = useEditor((s) => s.board.grouping);
  const grouping = useMemo(() => groupingOf({ grouping: raw } as Board), [raw]);
  const [gap, setGap] = useState(grouping.gap);
  useEffect(() => setGap(grouping.gap), [grouping.gap]);
  return (
    <div className="grouping">
      <div className="small switch-row">
        <span>Auto-group nearby items</span>
        <Toggle label="Auto-group nearby items" value={grouping.auto} onChange={(v) => actions.setGrouping({ auto: v })} />
      </div>
      {grouping.auto && (
        <label className="small grouping-gap" title="How close items must be to share an area">
          Reach
          <input
            type="range"
            style={{ '--fill': `${((gap - 40) / 560) * 100}%` } as React.CSSProperties}
            min={40}
            max={600}
            step={20}
            value={gap}
            onChange={(e) => setGap(+e.target.value)}
            onPointerUp={() => actions.setGrouping({ gap })}
            onKeyUp={() => actions.setGrouping({ gap })}
          />
        </label>
      )}
    </div>
  );
}

