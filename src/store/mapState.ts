import { createStore, useStore } from 'zustand';
import type { Id } from '../model/types';
import { isMobile } from './uiState';

interface MapState {
  hoverTerritoryId: Id | null;
  /** Whether the map card is showing. Phones and narrow windows start with it folded. */
  open: boolean;
}

/** UI-only map state shared by the view bar, legend, minimap and renderer. */
export const mapState = createStore<MapState>(() => ({ hoverTerritoryId: null, open: !isMobile() && window.innerWidth > 1180 }));
export const useMapState = <T>(sel: (s: MapState) => T) => useStore(mapState, sel);
export const toggleMap = () => mapState.setState((s) => ({ open: !s.open }));
