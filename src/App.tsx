import { useEffect, useState } from 'react';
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
import { closeDrawer, useIsMobile, useShell, useUi } from './store/uiState';
import { useEditor } from './store/store';
import { Compass, EmptyBoard, Toast } from './ui/CanvasOverlays';
import { CommandMenu, ShortcutsSheet, useShellShortcuts } from './ui/CommandMenu';

export function App() {
  const [ready, setReady] = useState(false);
  const drawer = useUi((s) => s.drawer);
  const mobile = useIsMobile();
  const [saveStatus, setSaveStatus] = useState<'saving' | 'saved' | 'error' | 'idle'>('idle');
  const hasSelection = useEditor((s) => s.selection.length > 0);
  const focusMode = useShell((s) => s.focusMode);
  const libraryOpen = useShell((s) => s.libraryOpen);
  const boardPanel = useShell((s) => s.boardPanel);
  useShellShortcuts();
  const showLibrary = mobile || (libraryOpen && !focusMode);
  const showInspector = mobile || (!focusMode && (hasSelection || boardPanel));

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
        className={`workspace ${mobile ? 'mobile' : ''} ${drawer ? `drawer-${drawer}` : ''} ${showInspector && !mobile ? 'right-open' : ''}`}
        onClick={(e) => {
          // On phones, placing something from the library returns you to the canvas.
          if (mobile && drawer === 'library' && (e.target as HTMLElement).closest('.component, .asset')) closeDrawer();
        }}
      >
        {showLibrary && <LibraryPanel />}
        {mobile && drawer && <div className="scrim" onClick={closeDrawer} />}
        <div className="stage">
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
      </main>
      <CommandMenu />
      <ShortcutsSheet />
    </div>
  );
}
