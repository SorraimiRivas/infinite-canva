import { CanvasTextMetrics, TextStyle } from 'pixi.js';
import type { LinkItem, TextItem } from '../model/types';

export const FONT_FAMILY = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const LINE_HEIGHT = 1.3;

export function textStyleFor(item: Pick<TextItem, 'fontSize' | 'color' | 'align' | 'w' | 'padding'>): TextStyle {
  return new TextStyle({
    fontFamily: FONT_FAMILY,
    fontSize: item.fontSize,
    lineHeight: Math.round(item.fontSize * LINE_HEIGHT),
    fill: item.color,
    align: item.align,
    wordWrap: true,
    breakWords: true,
    wordWrapWidth: Math.max(10, item.w - item.padding * 2),
    whiteSpace: 'pre-line',
  });
}

/** Height a text card needs to show all its text at its current width. */
export function measureTextHeight(item: Pick<TextItem, 'text' | 'fontSize' | 'color' | 'align' | 'w' | 'padding'>): number {
  const m = CanvasTextMetrics.measureText(item.text || ' ', textStyleFor(item));
  return Math.ceil(m.height + item.padding * 2);
}

export const LINK_CARD = { w: 320, h: 96 };

export function linkTitleStyle(item: LinkItem) {
  return new TextStyle({
    fontFamily: FONT_FAMILY,
    fontSize: 16,
    fontWeight: '600',
    fill: item.color,
    wordWrap: true,
    breakWords: true,
    wordWrapWidth: Math.max(10, item.w - 72),
    lineHeight: 21,
  });
}

export function linkMetaStyle(item: LinkItem) {
  return new TextStyle({
    fontFamily: FONT_FAMILY,
    fontSize: 13,
    fill: item.color,
    wordWrap: false,
  });
}
