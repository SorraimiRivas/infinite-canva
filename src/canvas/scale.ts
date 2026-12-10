import { toolPrefs } from '../store/toolPrefs';

/**
 * New items follow the zoom: a size chosen in screen pixels (a 3 px arrow, a
 * 20 px note) is multiplied by a step that undoes the current zoom, so
 * something added while zoomed in fits the detail around it and something
 * added zoomed out fits the overview. Once placed, an item keeps its canvas
 * size and scales with the board like everything else.
 *
 * The step is a power of two (…, 0.25, 0.5, 1, 2, 4, …) rather than exactly
 * 1 / zoom, so items made at 90% and at 110% come out identical instead of
 * almost the same.
 */
export function zoomStep(zoom: number): number {
  return 2 ** Math.round(Math.log2(1 / zoom));
}

/** The step for a new item right now: 1 when "New items follow zoom" is off. */
export function newItemScale(zoom: number): number {
  return toolPrefs.getState().followZoom ? zoomStep(zoom) : 1;
}

/** A screen-pixel size as canvas units for an item created at this zoom. */
export function forZoom(screenPx: number, zoom: number): number {
  return screenPx * newItemScale(zoom);
}
