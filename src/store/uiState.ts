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
