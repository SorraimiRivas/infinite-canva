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
import { closeDrawer, useIsMobile, useUi } from './store/uiState';

export function App() {
  const [ready, setReady] = useState(false);
  const drawer = useUi((s) => s.drawer);
  const mobile = useIsMobile();
  const [saveStatus, setSaveStatus] = useState<'saving' | 'saved' | 'error' | 'idle'>('idle');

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
        className={`workspace ${mobile ? 'mobile' : ''} ${drawer ? `drawer-${drawer}` : ''}`}
        onClick={(e) => {
          // On phones, placing something from the library returns you to the canvas.
          if (mobile && drawer === 'library' && (e.target as HTMLElement).closest('.component, .asset')) closeDrawer();
        }}
      >
        <LibraryPanel />
        {mobile && drawer && <div className="scrim" onClick={closeDrawer} />}
        <div className="stage">
          <CanvasView />
          <TextEditor />
          <ArrowLabelEditor />
          <Toolbar />
          <MapPanel />
        </div>
        <Inspector />
      </main>
    </div>
  );
}
