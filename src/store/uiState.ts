import { useEffect, useState } from 'react';
import { createStore, useStore } from 'zustand';

/** Which side panel is open as a drawer on small screens. */
export type Drawer = 'library' | 'inspector' | null;
export const uiState = createStore<{ drawer: Drawer }>(() => ({ drawer: null }));
export const useUi = <T>(sel: (s: { drawer: Drawer }) => T) => useStore(uiState, sel);
export const toggleDrawer = (d: Exclude<Drawer, null>) => uiState.setState((s) => ({ drawer: s.drawer === d ? null : d }));
export const closeDrawer = () => uiState.setState({ drawer: null });

export const MOBILE_QUERY = '(max-width: 760px)';
export const isMobile = () => window.matchMedia(MOBILE_QUERY).matches;

/** Phone-sized layout: the canvas fills the screen and panels slide over it. */
export function useIsMobile() {
  const [m, setM] = useState(isMobile);
  useEffect(() => {
    const q = window.matchMedia(MOBILE_QUERY);
    const on = () => setM(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return m;
}

/** Desktop shell state: panels, command menu and the shortcuts sheet. */
type Shell = {
  /** Left library panel. */
  libraryOpen: boolean;
  /** Board panel on the right when nothing is selected (the inspector opens by itself on selection). */
  boardPanel: boolean;
  /** Every panel hidden (⌘\), like Figma's "hide UI" for a clean canvas. */
  focusMode: boolean;
  commandMenu: boolean;
  shortcuts: boolean;
  /** Side panel widths in px; the user drags the panel edges to change them. */
  libraryW: number;
  inspectorW: number;
};
const SHELL_KEY = 'ics.shell';
export const PANEL_W = { min: 220, max: 520, initial: 256 };
export const clampPanelW = (w: unknown) => (typeof w === 'number' && Number.isFinite(w) ? Math.round(Math.min(PANEL_W.max, Math.max(PANEL_W.min, w))) : PANEL_W.initial);
function readShell(): Pick<Shell, 'libraryOpen' | 'libraryW' | 'inspectorW'> {
  try {
    const v = JSON.parse(localStorage.getItem(SHELL_KEY) || '{}');
    return { libraryOpen: v.libraryOpen !== false, libraryW: clampPanelW(v.libraryW), inspectorW: clampPanelW(v.inspectorW) };
  } catch {
    return { libraryOpen: true, libraryW: PANEL_W.initial, inspectorW: PANEL_W.initial };
  }
}
export const shellState = createStore<Shell>(() => ({ ...readShell(), boardPanel: false, focusMode: false, commandMenu: false, shortcuts: false }));
shellState.subscribe((s) => localStorage.setItem(SHELL_KEY, JSON.stringify({ libraryOpen: s.libraryOpen, libraryW: s.libraryW, inspectorW: s.inspectorW })));
export const setPanelWidth = (panel: 'library' | 'inspector', w: number) =>
  shellState.setState(panel === 'library' ? { libraryW: clampPanelW(w) } : { inspectorW: clampPanelW(w) });
export const useShell = <T>(sel: (s: Shell) => T) => useStore(shellState, sel);
export const toggleLibrary = () => shellState.setState((s) => ({ libraryOpen: !s.libraryOpen, focusMode: false }));
export const toggleBoardPanel = () => shellState.setState((s) => ({ boardPanel: !s.boardPanel, focusMode: false }));
export const toggleFocusMode = () => shellState.setState((s) => ({ focusMode: !s.focusMode }));
export const openCommandMenu = (open = true) => shellState.setState({ commandMenu: open, shortcuts: false });
export const openShortcuts = (open = true) => shellState.setState({ shortcuts: open, commandMenu: false });
