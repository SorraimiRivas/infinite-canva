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

export function App() {
  const [ready, setReady] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saving' | 'saved' | 'error' | 'idle'>('idle');

  useEffect(() => {
    let stop: (() => void) | undefined;
    loadLastBoard()
      .then((b) => b && actions.loadBoard(b))
      .catch((e) => console.error('Could not load board', e))
      .finally(() => {
        stop = startAutosave(setSaveStatus);
        setReady(true);
      });
    return () => stop?.();
  }, []);

  if (!ready) return <div className="loading">Loading board…</div>;

  return (
    <div className="app">
      <TopBar saveStatus={saveStatus} />
      <main className="workspace">
        <LibraryPanel />
        <div className="stage">
          <CanvasView />
          <TextEditor />
          <ArrowLabelEditor />
          <Toolbar />
        </div>
        <Inspector />
      </main>
    </div>
  );
}
