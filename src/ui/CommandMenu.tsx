import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowsOut,
  ArrowUpRight,
  Circle,
  Square,
  Cursor,
  DownloadSimple,
  Hand,
  Keyboard,
  MagnifyingGlass,
  Monitor,
  Moon,
  PenNib,
  Robot,
  Scribble,
  Selection,
  SidebarSimple,
  SlidersHorizontal,
  Sun,
  TextT,
  UploadSimple,
} from '@phosphor-icons/react';
import { actions, editor, useEditor, type Tool } from '../store/store';
import { canvasApi } from '../canvas/CanvasView';
import { groupingOf, territoryShape } from '../model/territories';
import { openCommandMenu, openShortcuts, toggleBoardPanel, toggleFocusMode, toggleLibrary, useShell } from '../store/uiState';
import { setThemePref } from '../theme/theme';
import { setToolPrefs } from '../store/toolPrefs';
import { exportBoard, importBoard } from './boardActions';
import { bridgeState, setAgentBridge } from '../agent/host';

type Command = { id: string; group: string; label: string; hint?: string; icon?: ReactNode; keywords?: string; run: () => void };

const I = { size: 16 } as const;

function toolCommand(tool: Tool, label: string, key: string, icon: ReactNode): Command {
  return { id: `tool:${tool}`, group: 'Tools', label, hint: key, icon, run: () => actions.setTool(tool) };
}

function staticCommands(): Command[] {
  const zoomFit = () => canvasApi.interaction?.zoomToFit();
  return [
    toolCommand('select', 'Select', 'V', <Cursor {...I} />),
    toolCommand('hand', 'Pan', 'H', <Hand {...I} />),
    toolCommand('text', 'Text note', 'T', <TextT {...I} />),
    { id: 'tool:rect', group: 'Tools', label: 'Rectangle', hint: 'R', icon: <Square {...I} />, run: () => (setToolPrefs({ shapeKind: 'rect' }), actions.setTool('shape')) },
    { id: 'tool:ellipse', group: 'Tools', label: 'Ellipse', hint: 'O', icon: <Circle {...I} />, run: () => (setToolPrefs({ shapeKind: 'ellipse' }), actions.setTool('shape')) },
    toolCommand('arrow', 'Arrow', 'A', <ArrowUpRight {...I} />),
    toolCommand('draw', 'Draw', 'D', <Scribble {...I} />),
    toolCommand('pen', 'Pen', 'P', <PenNib {...I} />),
    { id: 'fit', group: 'View', label: 'Zoom to fit everything', hint: '⇧1', icon: <ArrowsOut {...I} />, run: zoomFit },
    { id: 'fit-sel', group: 'View', label: 'Zoom to selection', hint: '⇧2', icon: <ArrowsOut {...I} />, run: () => canvasApi.interaction?.zoomToFit(true) },
    { id: 'library', group: 'View', label: 'Show or hide the library', hint: '⌘⇧L', icon: <SidebarSimple {...I} />, run: toggleLibrary },
    { id: 'board', group: 'View', label: 'Show or hide board details', icon: <SlidersHorizontal {...I} />, run: toggleBoardPanel },
    { id: 'focus', group: 'View', label: 'Hide all panels', hint: '⌘\\', keywords: 'focus clean ui', icon: <SidebarSimple {...I} />, run: toggleFocusMode },
    { id: 'theme-night', group: 'View', label: 'Use Night theme', keywords: 'dark', icon: <Moon {...I} />, run: () => setThemePref('night') },
    { id: 'theme-day', group: 'View', label: 'Use Day theme', keywords: 'light', icon: <Sun {...I} />, run: () => setThemePref('day') },
    { id: 'theme-system', group: 'View', label: 'Match system theme', icon: <Monitor {...I} />, run: () => setThemePref('system') },
    { id: 'select-all', group: 'Edit', label: 'Select all', hint: '⌘A', icon: <Selection {...I} />, run: () => actions.select([...editor.getState().board.order]) },
    { id: 'undo', group: 'Edit', label: 'Undo', hint: '⌘Z', icon: <ArrowCounterClockwise {...I} />, run: actions.undo },
    { id: 'redo', group: 'Edit', label: 'Redo', hint: '⌘⇧Z', icon: <ArrowClockwise {...I} />, run: actions.redo },
    { id: 'export', group: 'Board', label: 'Export board', hint: '⌘E', keywords: 'download save file', icon: <DownloadSimple {...I} />, run: () => void exportBoard() },
    { id: 'import', group: 'Board', label: 'Import board…', keywords: 'open file', icon: <UploadSimple {...I} />, run: importBoard },
    {
      id: 'agent',
      group: 'Board',
      label: bridgeState.getState().enabled ? 'Disconnect agent' : 'Connect agent',
      keywords: 'mcp ai claude',
      icon: <Robot {...I} />,
      run: () => setAgentBridge(!bridgeState.getState().enabled),
    },
    { id: 'shortcuts', group: 'Help', label: 'Keyboard shortcuts', hint: '?', icon: <Keyboard {...I} />, run: () => openShortcuts() },
  ];
}

/** Subsequence match, scored so word starts and contiguous runs rank first. */
function score(q: string, text: string): number {
  if (!q) return 1;
  const t = text.toLowerCase();
  const idx = t.indexOf(q);
  if (idx === 0) return 100;
  if (idx > 0) return (t[idx - 1] === ' ' ? 80 : 60) - idx * 0.1;
  let ti = 0;
  let s = 0;
  for (const ch of q) {
    const f = t.indexOf(ch, ti);
    if (f < 0) return 0;
    s += f === ti ? 2 : 1;
    ti = f + 1;
  }
  return s;
}

/** ⌘K: every tool, action and area in one searchable list. */
export function CommandMenu() {
  const open = useShell((s) => s.commandMenu);
  if (!open) return null;
  return <CommandMenuInner />;
}

function CommandMenuInner() {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const territories = useEditor((s) => s.board.territories);

  const all = useMemo<Command[]>(() => {
    const areas: Command[] = Object.values(territories).map((t) => ({
      id: `area:${t.id}`,
      group: 'Areas',
      label: `Go to ${t.name || 'Untitled area'}`,
      keywords: t.description,
      icon: <span className="cmd-swatch" style={{ background: t.color }} />,
      run: () => {
        const { board } = editor.getState();
        const shape = territoryShape(t, board.items, groupingOf(board).gap);
        if (shape) canvasApi.interaction?.flyTo(shape.bounds, { pad: 60, maxZoom: 1 });
      },
    }));
    return [...areas, ...staticCommands()];
  }, [territories]);

  const results = useMemo(() => {
    const query = q.trim().toLowerCase();
    return all
      .map((c) => ({ c, s: Math.max(score(query, c.label), c.keywords ? score(query, c.keywords) * 0.8 : 0) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => (query ? b.s - a.s : 0))
      .map((r) => r.c);
  }, [all, q]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    listRef.current?.querySelector('.cmd-item.on')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (c: Command | undefined) => {
    if (!c) return;
    openCommandMenu(false);
    c.run();
  };

  // Group in result order, keeping each group's first appearance.
  const groups: { name: string; items: { c: Command; i: number }[] }[] = [];
  results.forEach((c, i) => {
    let g = groups.find((x) => x.name === c.group);
    if (!g) groups.push((g = { name: c.group, items: [] }));
    g.items.push({ c, i });
  });
  const flat = groups.flatMap((g) => g.items);

  return (
    <div className="overlay" onPointerDown={(e) => e.target === e.currentTarget && openCommandMenu(false)}>
      <div className="cmd" role="dialog" aria-label="Command menu">
        <div className="cmd-input">
          <MagnifyingGlass size={18} />
          <input
            ref={inputRef}
            value={q}
            placeholder="Type a command or an area name…"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, flat.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(flat[active]?.c);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                openCommandMenu(false);
              }
            }}
          />
          <kbd className="kbd">esc</kbd>
        </div>
        <div className="cmd-list" ref={listRef}>
          {!flat.length && <p className="cmd-empty">No command or area matches “{q}”.</p>}
          {groups.map((g) => (
            <div key={g.name} className="cmd-group">
              <div className="cmd-group-name">{g.name}</div>
              {g.items.map(({ c }) => {
                const pos = flat.findIndex((f) => f.c === c);
                return (
                  <button
                    type="button"
                    key={c.id}
                    className={`cmd-item ${pos === active ? 'on' : ''}`}
                    onPointerMove={() => setActive(pos)}
                    onClick={() => run(c)}
                  >
                    <span className="cmd-icon">{c.icon}</span>
                    <span className="cmd-label">{c.label}</span>
                    {c.hint && <span className="cmd-hint">{c.hint}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="cmd-foot">
          <span>↑↓ to move</span>
          <span>↵ to run</span>
        </div>
      </div>
    </div>
  );
}

const SHORTCUTS: [string, [string, string][]][] = [
  [
    'Tools',
    [
      ['Select', 'V'],
      ['Pan (or hold Space)', 'H'],
      ['Text note', 'T'],
      ['Rectangle / Ellipse', 'R / O'],
      ['Arrow', 'A'],
      ['Draw', 'D'],
      ['Pen', 'P'],
      ['Tool options', 'Click the active tool'],
    ],
  ],
  [
    'Canvas',
    [
      ['Command menu', '⌘K'],
      ['Zoom to fit everything', '⇧1'],
      ['Zoom to selection', '⇧2'],
      ['Zoom in / out', '⌘+  ⌘−'],
      ['Zoom to 100%', '⌘0'],
      ['Hide all panels', '⌘\\'],
      ['Show or hide the library', '⌘⇧L'],
    ],
  ],
  [
    'Editing',
    [
      ['Undo / redo', '⌘Z  ⌘⇧Z'],
      ['Duplicate', '⌘D'],
      ['Select all', '⌘A'],
      ['Bring to front / send to back', ']  ['],
      ['Nudge', 'Arrow keys, ⇧ for 10px'],
      ['Edit text or path', 'Enter'],
      ['Export board', '⌘E'],
    ],
  ],
  [
    'Adding things',
    [
      ['Images, GIFs, videos', 'Drop or paste them'],
      ['Link card', 'Paste a URL'],
      ['Text note', 'Double-click empty space'],
      ['Free aspect ratio while resizing', 'Hold ⇧'],
    ],
  ],
];

/** "?" sheet listing every shortcut. Replaces the old tips list. */
export function ShortcutsSheet() {
  const open = useShell((s) => s.shortcuts);
  if (!open) return null;
  return (
    <div className="overlay" onPointerDown={(e) => e.target === e.currentTarget && openShortcuts(false)}>
      <div className="sheet" role="dialog" aria-label="Keyboard shortcuts">
        <header className="sheet-head">
          <Keyboard size={18} />
          <span>Keyboard shortcuts</span>
          <span className="spacer" />
          <button type="button" className="btn ghost" onClick={() => openShortcuts(false)}>
            Close <kbd className="kbd">esc</kbd>
          </button>
        </header>
        <div className="sheet-grid">
          {SHORTCUTS.map(([group, rows]) => (
            <section key={group}>
              <h3>{group}</h3>
              {rows.map(([label, keys]) => (
                <div className="shortcut" key={label}>
                  <span>{label}</span>
                  <span className="shortcut-keys">{keys}</span>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Global shell shortcuts that are not canvas tools. */
export function useShellShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'k') {
        e.preventDefault();
        openCommandMenu(true);
      } else if (mod && k === 'e') {
        e.preventDefault();
        void exportBoard();
      } else if (mod && e.key === '\\') {
        e.preventDefault();
        toggleFocusMode();
      } else if (mod && e.shiftKey && k === 'l') {
        e.preventDefault();
        toggleLibrary();
      } else if (!typing && !mod && e.key === '?') {
        e.preventDefault();
        openShortcuts(true);
      } else if (e.key === 'Escape') {
        openShortcuts(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
