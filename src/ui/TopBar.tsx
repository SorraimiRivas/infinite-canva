import { useEffect, useRef, useState } from 'react';
import { actions, editor, useEditor } from '../store/store';
import { downloadBoardFile, importBoardFile } from '../persist/boardFile';
import { canvasApi } from '../canvas/CanvasView';
import { ArrowClockwise, ArrowCounterClockwise, DownloadSimple, MapTrifold, Monitor, Moon, Sun, Robot, SidebarSimple, SlidersHorizontal, UploadSimple } from '@phosphor-icons/react';
import { toggleDrawer, useIsMobile, useUi } from '../store/uiState';
import { setAgentBridge, useBridge } from '../agent/host';
import { cycleTheme, useTheme } from '../theme/theme';

export function TopBar({ saveStatus }: { saveStatus: 'saving' | 'saved' | 'error' | 'idle' }) {
  const name = useEditor((s) => s.board.name);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const mobile = useIsMobile();
  const drawer = useUi((s) => s.drawer);
  const hasSelection = useEditor((s) => s.selection.length > 0);

  const doExport = async () => {
    setBusy(true);
    try {
      const { board, camera } = editor.getState();
      await downloadBoardFile({ ...board, camera });
    } finally {
      setBusy(false);
    }
  };

  const doImport = async (file: File) => {
    if (editor.getState().board.order.length && !confirm('Replace the current board with this file? Export first if you want to keep it.')) return;
    setBusy(true);
    try {
      const board = await importBoardFile(await file.text());
      actions.loadBoard(board);
      requestAnimationFrame(() => canvasApi.interaction?.zoomToFit());
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <header className="topbar">
      {mobile ? (
        <button
          type="button"
          className={`btn icon ${drawer === 'library' ? 'on' : ''}`}
          onClick={() => toggleDrawer('library')}
          title="Components and assets"
          aria-label="Components and assets"
        >
          <SidebarSimple size={18} />
        </button>
      ) : (
        <span className="logo">
          <MapTrifold size={20} weight="duotone" />
        </span>
      )}
      <input className="board-name" value={name} onChange={(e) => actions.renameBoard(e.target.value)} aria-label="Board name" />
      <span className={`save-status ${saveStatus}`}>
        {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'error' ? 'Save failed' : saveStatus === 'saved' ? 'Saved locally' : ''}
      </span>
      <span className="spacer" />
      <AgentStatus />
      <button type="button" className="btn icon" disabled={!canUndo} onClick={actions.undo} title="Undo (⌘/Ctrl Z)" aria-label="Undo">
        <ArrowCounterClockwise size={16} />
      </button>
      <button type="button" className="btn icon" disabled={!canRedo} onClick={actions.redo} title="Redo (⌘/Ctrl ⇧ Z)" aria-label="Redo">
        <ArrowClockwise size={16} />
      </button>
      <ThemeButton />
      <button type="button" className={`btn ${mobile ? 'icon' : ''}`} disabled={busy} onClick={() => fileRef.current?.click()} title="Import a board file">
        <UploadSimple size={16} />
        {!mobile && 'Import'}
      </button>
      <button type="button" className={`btn primary ${mobile ? 'icon' : ''}`} disabled={busy} onClick={doExport} title="Export board file">
        <DownloadSimple size={16} />
        {!mobile && 'Export board'}
      </button>
      {mobile && (
        <button
          type="button"
          className={`btn icon ${drawer === 'inspector' ? 'on' : ''} ${hasSelection ? 'dot' : ''}`}
          onClick={() => toggleDrawer('inspector')}
          title="Properties"
          aria-label="Properties"
        >
          <SlidersHorizontal size={18} />
        </button>
      )}
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void doImport(f);
          e.target.value = '';
        }}
      />
    </header>
  );
}

/** One button that cycles Night → Day → System. */
function ThemeButton() {
  const pref = useTheme((s) => s.pref);
  const label = pref === 'night' ? 'Night theme' : pref === 'day' ? 'Day theme' : 'Theme follows your system';
  const Icon = pref === 'night' ? Moon : pref === 'day' ? Sun : Monitor;
  return (
    <button type="button" className="btn icon" onClick={cycleTheme} title={`${label}. Click to switch.`} aria-label={label}>
      <Icon size={16} />
    </button>
  );
}

/** Shows when an agent's MCP server is connected to this board. */
function AgentStatus() {
  const status = useBridge((s) => s.status);
  const enabled = useBridge((s) => s.enabled);
  const lastCall = useBridge((s) => s.lastCall);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!lastCall) return;
    setBusy(true);
    const t = setTimeout(() => setBusy(false), 1500);
    return () => clearTimeout(t);
  }, [lastCall]);
  if (!enabled)
    return (
      <button
        type="button"
        className="btn ghost agent-toggle"
        title="Let an AI agent on this computer read and edit the board through the local MCP server (see docs/agents.md). Your browser may ask to allow access to local devices."
        onClick={() => setAgentBridge(true)}
      >
        <Robot size={15} />
        Connect agent
      </button>
    );
  if (status !== 'connected' && localStorage.getItem('ics.agentBridge') !== 'on') return null;
  if (status !== 'connected')
    return (
      <button type="button" className="btn ghost agent-toggle" title="Looking for a local MCP server. Click to stop." onClick={() => setAgentBridge(false)}>
        <Robot size={15} />
        Waiting for agent…
      </button>
    );
  return (
    <span className={`agent-status ${busy ? 'busy' : ''}`} title="An agent can read and edit this board through MCP. Undo reverts its changes.">
      <Robot size={15} weight="duotone" />
      Agent connected
    </span>
  );
}
