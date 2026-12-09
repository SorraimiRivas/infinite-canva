import { useEffect, useRef, useState } from 'react';
import { CanvasView } from './canvas/CanvasView';
import { ArrowLabelEditor, TextEditor } from './canvas/TextEditor';
import { Inspector } from './ui/Inspector';
import { LibraryPanel } from './ui/LibraryPanel';
import { Toolbar } from './ui/Toolbar';
import { TopBar } from './ui/TopBar';
import { actions } from './store/store';
import { loadLastBoard } from './persist/db';
import { startAutosave } from './persist/autosave';
import { startTerritoryWatcher } from './store/territoryWatcher';
import { MapPanel } from './ui/MapPanel';
import { startAgentBridge } from './agent/host';
import { closeDrawer, PANEL_W, setPanelWidth, useIsMobile, useShell, useUi } from './store/uiState';
import { PanelResizer } from './ui/kit';
import { useEditor } from './store/store';
import { Compass, EmptyBoard, Toast } from './ui/CanvasOverlays';
import { CommandMenu, ShortcutsSheet, useShellShortcuts } from './ui/CommandMenu';

/** Narrowest visible canvas that fits the dock and the view bar on one row. */
const BARS_SIDE_BY_SIDE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 900 : 760;

export function App() {
  const [ready, setReady] = useState(false);
  const drawer = useUi((s) => s.drawer);
  const mobile = useIsMobile();
  const [saveStatus, setSaveStatus] = useState<'saving' | 'saved' | 'error' | 'idle'>('idle');
  const hasSelection = useEditor((s) => s.selection.length > 0);
  const focusMode = useShell((s) => s.focusMode);
  const libraryOpen = useShell((s) => s.libraryOpen);
  const boardPanel = useShell((s) => s.boardPanel);
  const libraryW = useShell((s) => s.libraryW);
  const inspectorW = useShell((s) => s.inspectorW);
  useShellShortcuts();
  const showLibrary = mobile || (libraryOpen && !focusMode);
  const showInspector = mobile || (!focusMode && (hasSelection || boardPanel));
  // The dock and the view bar share the bottom edge; when the canvas left visible is too narrow for both, they stack.
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageW, setStageW] = useState(Infinity);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ready]);
  // What covers the stage: the settings panel always floats over it, the library only at tablet widths.
  const coverRight = !mobile && showInspector ? inspectorW : 0;
  const coverLeft = !mobile && showLibrary && window.innerWidth <= 1180 ? libraryW : 0;
  const tight = !mobile && stageW - coverLeft - coverRight < BARS_SIDE_BY_SIDE;

  useEffect(() => {
    let stop: (() => void) | undefined;
    let stopTerritories: (() => void) | undefined;
    let stopBridge: (() => void) | undefined;
    loadLastBoard()
      .then((b) => b && actions.loadBoard(b))
      .catch((e) => console.error('Could not load board', e))
      .finally(() => {
        stop = startAutosave(setSaveStatus);
        stopTerritories = startTerritoryWatcher();
        stopBridge = startAgentBridge();
        setReady(true);
      });
    return () => {
      stop?.();
      stopTerritories?.();
      stopBridge?.();
    };
  }, []);

  if (!ready) return <div className="loading">Loading board…</div>;

  return (
    <div className="app">
      <TopBar saveStatus={saveStatus} />
      <main
        className={`workspace ${mobile ? 'mobile' : ''} ${drawer ? `drawer-${drawer}` : ''} ${showInspector && !mobile ? 'right-open' : ''} ${tight ? 'tight' : ''}`}
        style={mobile ? undefined : ({ '--library-w': `${libraryW}px`, '--inspector-w': `${inspectorW}px`, '--cover-left': `${coverLeft}px`, '--cover-right': `${coverRight}px` } as React.CSSProperties)}
        onClick={(e) => {
          // On phones, placing something from the library returns you to the canvas.
          if (mobile && drawer === 'library' && (e.target as HTMLElement).closest('.asset')) closeDrawer();
        }}
      >
        {showLibrary && <LibraryPanel />}
        {mobile && drawer && <div className="scrim" onClick={closeDrawer} />}
        <div className="stage" ref={stageRef}>
          <CanvasView />
          <TextEditor />
          <ArrowLabelEditor />
          <Toolbar />
          <MapPanel />
          <EmptyBoard />
          <Compass />
          <Toast />
        </div>
        {showInspector && <Inspector />}
        {!mobile && showLibrary && (
          <PanelResizer label="Resize the library panel" edge="right" value={libraryW} {...PANEL_W} onChange={(w) => setPanelWidth('library', w)} />
        )}
        {!mobile && showInspector && (
          <PanelResizer label="Resize the settings panel" edge="left" value={inspectorW} {...PANEL_W} onChange={(w) => setPanelWidth('inspector', w)} />
        )}
      </main>
      <CommandMenu />
      <ShortcutsSheet />
    </div>
  );
}
