import { Graphics, type StrokeInput } from 'pixi.js';

/**
 * Graphics that tessellates curves for the current zoom.
 *
 * Pixi turns curves and circles into straight segments once, in local units,
 * so a curve built at zoom 1 looks faceted at zoom 4. VGraphics builds its
 * geometry `k` times larger and scales itself down by 1/k, so segment
 * density follows on-screen size. Views call setDetail(k) when zoom settles.
 */
export class VGraphics extends Graphics {
  k = 1;

  setDetail(k: number) {
    this.k = k;
    this.scale.set(1 / k);
  }

  override moveTo(x: number, y: number) {
    return super.moveTo(x * this.k, y * this.k);
  }
  override lineTo(x: number, y: number) {
    return super.lineTo(x * this.k, y * this.k);
  }
  override bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number, s?: number) {
    const k = this.k;
    return super.bezierCurveTo(a * k, b * k, c * k, d * k, x * k, y * k, s);
  }
  override quadraticCurveTo(a: number, b: number, x: number, y: number, s?: number) {
    const k = this.k;
    return super.quadraticCurveTo(a * k, b * k, x * k, y * k, s);
  }
  override arcTo(x1: number, y1: number, x2: number, y2: number, r: number) {
    const k = this.k;
    return super.arcTo(x1 * k, y1 * k, x2 * k, y2 * k, r * k);
  }
  override circle(x: number, y: number, r: number) {
    const k = this.k;
    return super.circle(x * k, y * k, r * k);
  }
  override ellipse(x: number, y: number, rx: number, ry: number) {
    const k = this.k;
    return super.ellipse(x * k, y * k, rx * k, ry * k);
  }
  override rect(x: number, y: number, w: number, h: number) {
    const k = this.k;
    return super.rect(x * k, y * k, w * k, h * k);
  }
  override roundRect(x: number, y: number, w: number, h: number, r?: number) {
    const k = this.k;
    return super.roundRect(x * k, y * k, w * k, h * k, (r ?? 0) * k);
  }
  override poly(points: number[] | { x: number; y: number }[], close?: boolean) {
    const k = this.k;
    const pts = (points as (number | { x: number; y: number })[]).map((p) =>
      typeof p === 'number' ? p * k : { x: p.x * k, y: p.y * k },
    ) as number[] | { x: number; y: number }[];
    return super.poly(pts, close);
  }
  override stroke(style?: StrokeInput) {
    if (style && typeof style === 'object' && 'width' in style && typeof style.width === 'number') {
      return super.stroke({ ...style, width: style.width * this.k });
    }
    return super.stroke(style);
  }
}
