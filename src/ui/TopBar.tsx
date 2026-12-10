import { useEffect, useRef, useState } from 'react';
import { BarSeparator, Button, IconButton, Kbd, MenuItem, MenuLabel, MenuSeparator, Popover, StatusDot, useDismiss } from './kit';
import { actions, useEditor } from '../store/store';
import {
  ArrowClockwise,
  ArrowCounterClockwise,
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
      <IconButton
        label="Components and assets"
        title={mobile ? 'Components and assets' : 'Show or hide the library (⌘⇧L)'}
        on={mobile ? drawer === 'library' : libraryOpen}
        onClick={() => (mobile ? toggleDrawer('library') : toggleLibrary())}
      >
        <SidebarSimple size={16} />
      </IconButton>
      <BoardMenu onRename={() => nameRef.current?.select()} />
      <input ref={nameRef} className="board-name" value={name} onChange={(e) => actions.renameBoard(e.target.value)} aria-label="Board name" />
      {!mobile && (
        <span className={`save-status ${saveStatus}`}>
          {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'error' ? 'Save failed' : saveStatus === 'saved' ? 'Saved' : ''}
        </span>
      )}
      <span className="ui-spacer" />
      {!mobile && <AgentStatus />}
      {!mobile && <BarSeparator />}
      <IconButton label="Undo" title="Undo (⌘Z)" disabled={!canUndo} onClick={actions.undo}>
        <ArrowCounterClockwise size={16} />
      </IconButton>
      <IconButton label="Redo" title="Redo (⌘⇧Z)" disabled={!canRedo} onClick={actions.redo}>
        <ArrowClockwise size={16} />
      </IconButton>
      {mobile ? (
        <IconButton label="Search" onClick={() => openCommandMenu()}>
          <MagnifyingGlass size={16} />
        </IconButton>
      ) : (
        <Button variant="ghost" icon={<MagnifyingGlass size={15} />} onClick={() => openCommandMenu()} title="Command menu">
          Search
          <Kbd>⌘K</Kbd>
        </Button>
      )}
      <IconButton
        label={mobile ? 'Properties' : 'Board details'}
        on={mobile ? drawer === 'inspector' : boardPanel}
        dot={mobile && hasSelection}
        onClick={() => (mobile ? toggleDrawer('inspector') : toggleBoardPanel())}
      >
        <SlidersHorizontal size={16} />
      </IconButton>
    </header>
  );
}

/** The compass button: board actions, theme and help. */
function BoardMenu({ onRename }: { onRename: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pref = useTheme((s) => s.pref);
  const agentOn = useBridge((s) => s.enabled);
  useDismiss(ref, open, () => setOpen(false));
  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="board-menu" ref={ref}>
      <IconButton label="Board menu" on={open} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Compass size={18} weight="fill" className="brand-mark" />
      </IconButton>
      {open && (
        <Popover side="down" align="start" role="menu">
          <MenuItem icon={<PencilSimple size={16} />} label="Rename" onClick={pick(onRename)} />
          <MenuItem icon={<DownloadSimple size={16} />} label="Export board" hint="⌘E" onClick={pick(() => void exportBoard())} />
          <MenuItem icon={<UploadSimple size={16} />} label="Import board…" onClick={pick(importBoard)} />
          <MenuSeparator />
          <MenuLabel>Theme</MenuLabel>
          <MenuItem icon={<Moon size={16} />} label="Night" checked={pref === 'night'} onClick={pick(() => setThemePref('night'))} />
          <MenuItem icon={<Sun size={16} />} label="Day" checked={pref === 'day'} onClick={pick(() => setThemePref('day'))} />
          <MenuItem icon={<Monitor size={16} />} label="Match system" checked={pref === 'system'} onClick={pick(() => setThemePref('system'))} />
          <MenuSeparator />
          <MenuItem icon={<Robot size={16} />} label={agentOn ? 'Disconnect agent' : 'Connect agent'} onClick={pick(() => setAgentBridge(!agentOn))} />
          <MenuItem icon={<Keyboard size={16} />} label="Keyboard shortcuts" hint="?" onClick={pick(() => openShortcuts())} />
        </Popover>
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
      <Button
        variant="ghost"
        icon={<StatusDot />}
        title="Let an AI agent on this computer read and edit the board through the local MCP server (see docs/agents.md). Your browser may ask to allow access to local devices."
        onClick={() => setAgentBridge(true)}
      >
        Connect agent
      </Button>
    );
  if (status !== 'connected' && localStorage.getItem('ics.agentBridge') !== 'on') return null;
  if (status !== 'connected')
    return (
      <Button variant="ghost" icon={<StatusDot tone="warn" />} title="Looking for a local MCP server. Click to stop." onClick={() => setAgentBridge(false)}>
        Waiting for agent…
      </Button>
    );
  return (
    <span className={`agent-status ${busy ? 'busy' : ''}`} title="An agent can read and edit this board through MCP. Undo reverts its changes.">
      <StatusDot tone="ok" />
      Agent connected
    </span>
  );
}
