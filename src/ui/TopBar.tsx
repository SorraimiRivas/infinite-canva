import { useEffect, useRef, useState } from 'react';
import { actions, useEditor } from '../store/store';
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CaretDown,
  Compass,
  DownloadSimple,
  Keyboard,
  MagnifyingGlass,
  Monitor,
  Moon,
  PencilSimple,
  Robot,
  SidebarSimple,
  SlidersHorizontal,
  Sun,
  UploadSimple,
} from '@phosphor-icons/react';
import { openCommandMenu, openShortcuts, toggleBoardPanel, toggleDrawer, toggleLibrary, useIsMobile, useShell, useUi } from '../store/uiState';
import { exportBoard, importBoard } from './boardActions';
import { MenuItem } from './Toolbar';
import { setAgentBridge, useBridge } from '../agent/host';
import { setThemePref, useTheme } from '../theme/theme';

export function TopBar({ saveStatus }: { saveStatus: 'saving' | 'saved' | 'error' | 'idle' }) {
  const name = useEditor((s) => s.board.name);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const mobile = useIsMobile();
  const drawer = useUi((s) => s.drawer);
  const hasSelection = useEditor((s) => s.selection.length > 0);
  const libraryOpen = useShell((s) => s.libraryOpen && !s.focusMode);
  const boardPanel = useShell((s) => s.boardPanel && !s.focusMode);
  const nameRef = useRef<HTMLInputElement>(null);

  return (
    <header className="topbar">
      <button
        type="button"
        className={`btn icon ${(mobile ? drawer === 'library' : libraryOpen) ? 'on-soft' : ''}`}
        onClick={() => (mobile ? toggleDrawer('library') : toggleLibrary())}
        title={mobile ? 'Components and assets' : 'Show or hide the library (⌘⇧L)'}
        aria-label="Components and assets"
      >
        <SidebarSimple size={16} />
      </button>
      <BoardMenu onRename={() => nameRef.current?.select()} />
      <input ref={nameRef} className="board-name" value={name} onChange={(e) => actions.renameBoard(e.target.value)} aria-label="Board name" />
      {!mobile && (
        <span className={`save-status ${saveStatus}`}>
          {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'error' ? 'Save failed' : saveStatus === 'saved' ? 'Saved' : ''}
        </span>
      )}
      <span className="spacer" />
      {!mobile && <AgentStatus />}
      {!mobile && <span className="topbar-divider" />}
      <button type="button" className="btn icon" disabled={!canUndo} onClick={actions.undo} title="Undo (⌘Z)" aria-label="Undo">
        <ArrowCounterClockwise size={16} />
      </button>
      <button type="button" className="btn icon" disabled={!canRedo} onClick={actions.redo} title="Redo (⌘⇧Z)" aria-label="Redo">
        <ArrowClockwise size={16} />
      </button>
      {mobile ? (
        <button type="button" className="btn icon" onClick={() => openCommandMenu()} title="Search" aria-label="Search">
          <MagnifyingGlass size={16} />
        </button>
      ) : (
        <button type="button" className="btn ghost search-btn" onClick={() => openCommandMenu()} title="Command menu">
          <MagnifyingGlass size={15} />
          Search
          <kbd className="kbd">⌘K</kbd>
        </button>
      )}
      <button
        type="button"
        className={`btn icon ${(mobile ? drawer === 'inspector' : boardPanel) ? 'on-soft' : ''} ${mobile && hasSelection ? 'dot' : ''}`}
        onClick={() => (mobile ? toggleDrawer('inspector') : toggleBoardPanel())}
        title={mobile ? 'Properties' : 'Board details'}
        aria-label={mobile ? 'Properties' : 'Board details'}
      >
        <SlidersHorizontal size={16} />
      </button>
    </header>
  );
}

/** The compass button: board actions, theme and help. */
function BoardMenu({ onRename }: { onRename: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pref = useTheme((s) => s.pref);
  const agentOn = useBridge((s) => s.enabled);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="board-menu" ref={ref}>
      <button type="button" className={`board-menu-btn ${open ? 'open' : ''}`} onClick={() => setOpen(!open)} aria-label="Board menu" aria-expanded={open}>
        <Compass size={18} weight="fill" className="brand-mark" />
        <CaretDown size={11} weight="bold" />
      </button>
      {open && (
        <div className="popup down" role="menu">
          <MenuItem icon={<PencilSimple size={16} />} label="Rename" onClick={pick(onRename)} />
          <MenuItem icon={<DownloadSimple size={16} />} label="Export board" hint="⌘E" onClick={pick(() => void exportBoard())} />
          <MenuItem icon={<UploadSimple size={16} />} label="Import board…" onClick={pick(importBoard)} />
          <div className="menu-sep" />
          <div className="menu-label">Theme</div>
          <MenuItem icon={<Moon size={16} />} label="Night" checked={pref === 'night'} onClick={pick(() => setThemePref('night'))} />
          <MenuItem icon={<Sun size={16} />} label="Day" checked={pref === 'day'} onClick={pick(() => setThemePref('day'))} />
          <MenuItem icon={<Monitor size={16} />} label="Match system" checked={pref === 'system'} onClick={pick(() => setThemePref('system'))} />
          <div className="menu-sep" />
          <MenuItem icon={<Robot size={16} />} label={agentOn ? 'Disconnect agent' : 'Connect agent'} onClick={pick(() => setAgentBridge(!agentOn))} />
          <MenuItem icon={<Keyboard size={16} />} label="Keyboard shortcuts" hint="?" onClick={pick(() => openShortcuts())} />
        </div>
      )}
    </div>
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
        <span className="status-dot" />
        Connect agent
      </button>
    );
  if (status !== 'connected' && localStorage.getItem('ics.agentBridge') !== 'on') return null;
  if (status !== 'connected')
    return (
      <button type="button" className="btn ghost agent-toggle" title="Looking for a local MCP server. Click to stop." onClick={() => setAgentBridge(false)}>
        <span className="status-dot warn" />
        Waiting for agent…
      </button>
    );
  return (
    <span className={`agent-status ${busy ? 'busy' : ''}`} title="An agent can read and edit this board through MCP. Undo reverts its changes.">
      <span className="status-dot ok" />
      Agent connected
    </span>
  );
}
