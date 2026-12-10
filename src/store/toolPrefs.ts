import { createStore, useStore } from 'zustand';
import type { ShapeKind, TextItem } from '../model/types';

/** Options chosen in the dock's tool popups. Applied to newly created items. */
export interface ToolPrefs {
  textPreset: TextPresetId;
  textSize: number;
  textColor: string | null; // null = preset's own color
  /** How big added pictures and videos land. Named `mediaPlace` since sizes became canvas units (was `mediaSize`, screen px). */
  mediaPlace: MediaSizeId;
  arrowHeads: 'arrow' | 'line' | 'both';
  arrowColor: string;
  arrowWidth: number;
  arrowDash: 'solid' | 'dashed' | 'dotted';
  arrowCurved: boolean;
  drawColor: string;
  drawWidth: number;
  drawSmoothing: number;
  penColor: string;
  penWidth: number;
  penFill: string;
  shapeKind: ShapeKind;
  shapeFill: string;
  shapeStroke: string;
  /** New items are sized for the zoom you are working at (see canvas/scale.ts). Off = one fixed canvas size. */
  followZoom: boolean;
  /** Colours picked lately in any tool's colour card, newest first. */
  recentColors: string[];
}

export type TextPresetId = 'sticky' | 'plain' | 'card' | 'dark';
export type MediaSizeId = 'original' | 'small' | 'medium' | 'large';

export const TEXT_PRESETS: Record<
  TextPresetId,
  { label: string } & Pick<TextItem, 'fill' | 'color' | 'padding' | 'radius'>
> = {
  sticky: { label: 'Sticky note', fill: '#fff6c9', color: '#1f1d1a', padding: 14, radius: 6 },
  plain: { label: 'Plain text', fill: 'transparent', color: '#1f1d1a', padding: 4, radius: 0 },
  card: { label: 'Card', fill: '#ffffff', color: '#1f1d1a', padding: 16, radius: 10 },
  dark: { label: 'Dark card', fill: '#1f1d1a', color: '#f4f2ee', padding: 16, radius: 10 },
};

export const TEXT_SIZES = [
  { label: 'S', value: 14 },
  { label: 'M', value: 20 },
  { label: 'L', value: 32 },
  { label: 'XL', value: 56 },
];

export const TEXT_COLORS = ['#1f1d1a', '#5b5750', '#c8412f', '#e0812b', '#2f8f5b', '#3a6ee8', '#7a4fd6', '#ffffff'];

/**
 * Size of newly added media. "Original" is the picture's own pixels (1 px =
 * 1 canvas unit) whatever the zoom, capped only for very large files. The
 * other sizes are screen pixels at the zoom step you are working at.
 */
export const MEDIA_SIZES: Record<MediaSizeId, { label: string; px: number }> = {
  original: { label: 'Original', px: 1600 },
  small: { label: 'Small', px: 240 },
  medium: { label: 'Medium', px: 420 },
  large: { label: 'Large', px: 720 },
};

/** Side of a shape dropped with a click instead of a drag, before the zoom step is applied. */
export const CLICK_SHAPE_SIDE = 120;

const KEY = 'ics:toolPrefs';
const defaults: ToolPrefs = {
  textPreset: 'sticky',
  textSize: 20,
  textColor: null,
  mediaPlace: 'original',
  arrowHeads: 'arrow',
  arrowColor: '#1f1d1a',
  arrowWidth: 3,
  arrowDash: 'solid',
  arrowCurved: false,
  drawColor: '#1f1d1a',
  drawWidth: 6,
  drawSmoothing: 0.5,
  penColor: '#1f1d1a',
  penWidth: 3,
  penFill: 'transparent',
  shapeKind: 'rect',
  shapeFill: '#dbe6ff',
  shapeStroke: '#3a6ee8',
  followZoom: true,
  recentColors: [],
};

export const SHAPE_FILLS = ['transparent', '#dbe6ff', '#fff6c9', '#ffd9d2', '#d8f0e2', '#ece3ff', '#1f1d1a'];
export const SHAPE_STROKES = ['transparent', '#1f1d1a', '#c8412f', '#e0812b', '#2f8f5b', '#3a6ee8', '#7a4fd6'];

export const STROKE_COLORS = ['#1f1d1a', '#5b5750', '#c8412f', '#e0812b', '#e6c02e', '#2f8f5b', '#3a6ee8', '#7a4fd6'];
export const STROKE_WIDTHS = [
  { label: 'Thin', value: 2 },
  { label: 'Regular', value: 4 },
  { label: 'Bold', value: 8 },
  { label: 'Heavy', value: 16 },
];

function load(): ToolPrefs {
  try {
    const prefs = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    if (!(prefs.mediaPlace in MEDIA_SIZES)) prefs.mediaPlace = defaults.mediaPlace;
    if (!Array.isArray(prefs.recentColors)) prefs.recentColors = [];
    return prefs;
  } catch {
    return defaults;
  }
}

export const toolPrefs = createStore<ToolPrefs>(load);
toolPrefs.subscribe((s) => localStorage.setItem(KEY, JSON.stringify(s)));

export const useToolPrefs = <T>(sel: (s: ToolPrefs) => T) => useStore(toolPrefs, sel);
export const setToolPrefs = (p: Partial<ToolPrefs>) => toolPrefs.setState(p);

export const RECENT_COLORS_MAX = 8;

/** Remember a colour as just used: newest first, no repeats, "none" is not a colour. */
export function rememberColor(color: string) {
  if (color === 'transparent') return;
  const c = color.toLowerCase();
  const rest = toolPrefs.getState().recentColors.filter((x) => x !== c);
  toolPrefs.setState({ recentColors: [c, ...rest].slice(0, RECENT_COLORS_MAX) });
}

/** Style fields for a new text note from the current text tool options. */
export function textStyleFromPrefs(): Pick<TextItem, 'fill' | 'color' | 'padding' | 'radius' | 'fontSize'> {
  const s = toolPrefs.getState();
  const p = TEXT_PRESETS[s.textPreset];
  return { fill: p.fill, color: s.textColor ?? p.color, padding: p.padding, radius: p.radius, fontSize: s.textSize };
}
