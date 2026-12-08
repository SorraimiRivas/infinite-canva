import { create } from 'zustand';

export type ThemePref = 'night' | 'day' | 'system';
export type Theme = 'night' | 'day';

const KEY = 'ics.theme';
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;

function resolve(pref: ThemePref): Theme {
  if (pref === 'system') return media?.matches ? 'day' : 'night';
  return pref;
}

function readPref(): ThemePref {
  const v = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
  return v === 'night' || v === 'day' || v === 'system' ? v : 'system';
}

/** Colours the Pixi canvas needs, read from the CSS tokens of the active theme. */
export const canvasTheme = { selection: 0x7c88ff, ink: '#ecedef', ground: '#0e0f11', mapInk: 0xd9cfb6, mapGround: 0x0d1317, mapGold: 0xd4af5a, shapeFill: '#262b46', shapeStroke: '#7c88ff' };

function cssColor(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
}
function hexNum(c: string, fallback: number): number {
  const m = /^#([0-9a-f]{6})/i.exec(c);
  return m ? parseInt(m[1], 16) : fallback;
}

const listeners = new Set<() => void>();
/** Called after the theme changes, once the new tokens apply. */
export function onThemeChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  canvasTheme.selection = hexNum(cssColor('selection'), canvasTheme.selection);
  canvasTheme.ground = cssColor('ground') || canvasTheme.ground;
  canvasTheme.ink = cssColor('ink') || canvasTheme.ink;
  canvasTheme.mapInk = hexNum(cssColor('map-ink'), canvasTheme.mapInk);
  canvasTheme.mapGround = hexNum(cssColor('map-ground'), canvasTheme.mapGround);
  canvasTheme.mapGold = hexNum(cssColor('map-gold'), canvasTheme.mapGold);
  canvasTheme.shapeFill = cssColor('shape-fill') || canvasTheme.shapeFill;
  canvasTheme.shapeStroke = cssColor('shape-stroke') || canvasTheme.shapeStroke;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', cssColor('surface'));
  listeners.forEach((fn) => fn());
}

export const useTheme = create<{ pref: ThemePref; theme: Theme }>(() => {
  const pref = readPref();
  return { pref, theme: resolve(pref) };
});

export function setThemePref(pref: ThemePref) {
  localStorage.setItem(KEY, pref);
  const theme = resolve(pref);
  useTheme.setState({ pref, theme });
  apply(theme);
}

/** Next theme in the Night → Day → System cycle, for a one-button switch. */
export function cycleTheme() {
  const order: ThemePref[] = ['night', 'day', 'system'];
  const { pref } = useTheme.getState();
  setThemePref(order[(order.indexOf(pref) + 1) % order.length]);
}

export function initTheme() {
  apply(useTheme.getState().theme);
  media?.addEventListener('change', () => {
    const { pref } = useTheme.getState();
    if (pref !== 'system') return;
    const theme = resolve(pref);
    useTheme.setState({ theme });
    apply(theme);
  });
}

/** The default near-black ink of strokes, arrows and loose text. */
export const DEFAULT_INK = '#1f1d1a';
/** Ink on the bare canvas follows the theme, so default-black strokes stay visible on the Night ground. */
export function canvasInk(c: string): string {
  return c.toLowerCase() === DEFAULT_INK ? canvasTheme.ink : c;
}

/** Default colours of new shapes; like ink, they follow the theme at render time. */
export const DEFAULT_SHAPE_FILL = '#dbe6ff';
export const DEFAULT_SHAPE_STROKE = '#3a6ee8';
export function canvasShapeFill(c: string): string {
  return c.toLowerCase() === DEFAULT_SHAPE_FILL ? canvasTheme.shapeFill : c;
}
export function canvasShapeStroke(c: string): string {
  return c.toLowerCase() === DEFAULT_SHAPE_STROKE ? canvasTheme.shapeStroke : c;
}
