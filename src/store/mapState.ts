import { createStore, useStore } from 'zustand';
import type { Id } from '../model/types';

/** UI-only map state shared by the legend, minimap and renderer. */
export const mapState = createStore<{ hoverTerritoryId: Id | null }>(() => ({ hoverTerritoryId: null }));
export const useMapState = <T>(sel: (s: { hoverTerritoryId: Id | null }) => T) => useStore(mapState, sel);
