import { onThemeChange } from '../theme/theme';
import { useEffect, useRef } from 'react';
import { editor, type EditorState } from '../store/store';
import { Renderer } from './renderer';
import { Interaction } from './interaction';
import { setRevealHandler, setViewportSize } from './insert';
import { mapState } from '../store/mapState';

/** Imperative handle used by the toolbar (zoom buttons). */
export const canvasApi: { interaction: Interaction | null; renderer: Renderer | null } = {
  interaction: null,
  renderer: null,
};

const GRID = 24;

function updateGrid(host: HTMLElement, s: EditorState) {
  const { x, y, zoom } = s.camera;
  let size = GRID * zoom;
  while (size < 12) size *= 2;
  while (size > 48) size /= 2;
  host.style.backgroundSize = `${size}px ${size}px`;
  host.style.backgroundPosition = `${-x * zoom}px ${-y * zoom}px`;
}

export function CanvasView() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current!;
    const renderer = new Renderer();
    let interaction: Interaction | null = null;
    let unsub: (() => void) | null = null;
    let cancelled = false;
    const ro = new ResizeObserver(() => {
      setViewportSize(host.clientWidth, host.clientHeight);
      renderer.fitHost();
      interaction?.requestOverlay();
    });
    ro.observe(host);

    renderer.init(host).then(() => {
      if (cancelled) {
        renderer.destroy();
        return;
      }
      // Map mode: the stage crossfades to a chart ground as you zoom out (see .canvas-host::before).
      const stage = host.parentElement;
      renderer.onMapAmount = (m) => stage?.style.setProperty('--map-t', m.toFixed(3));
      interaction = new Interaction(renderer);
      canvasApi.interaction = interaction;
      canvasApi.renderer = renderer;
      setRevealHandler((r) => interaction?.flyTo(r, { pad: 48, maxZoom: editor.getState().camera.zoom, ms: 300 }));
      const apply = (s: EditorState, prev?: EditorState) => {
        if (!prev || s.board !== prev.board) renderer.sync(s.board);
        if (!prev || s.camera !== prev.camera) {
          renderer.setCamera(s.camera);
          updateGrid(host, s);
        }
        renderer.setEditing(s.editingId);
        interaction!.requestOverlay();
      };
      apply(editor.getState());
      const unsubEditor = editor.subscribe(apply);
      const unsubMap = mapState.subscribe((m) => renderer.setHoverTerritory(m.hoverTerritoryId));
      const unsubTheme = onThemeChange(() => {
        renderer.refreshTheme();
        interaction?.requestOverlay();
      });
      unsub = () => {
        unsubEditor();
        unsubMap();
        unsubTheme();
      };
    });

    return () => {
      cancelled = true;
      ro.disconnect();
      unsub?.();
      interaction?.destroy();
      canvasApi.interaction = null;
      setRevealHandler(null);
      canvasApi.renderer = null;
      if (interaction) renderer.destroy();
    };
  }, []);

  return <div ref={hostRef} className="canvas-host" />;
}
