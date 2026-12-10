/** Placing pictures: readable size for long thin ones, and full-resolution tiles for huge ones. */
import { describe, expect, it } from 'vitest';
import { placeSize, stepZoom, tileRects, TILE } from '../../src/model/geometry';

describe('placed picture size', () => {
  it('fits ordinary pictures by their longest side', () => {
    expect(placeSize(4000, 3000, 420)).toEqual({ w: 420, h: 315 });
    expect(placeSize(300, 200, 420)).toEqual({ w: 300, h: 200 }); // never blown up
  });

  it('keeps a full-page screenshot wide enough to read', () => {
    // 1440×9000 used to land 67px wide; now its width fills the chosen size.
    expect(placeSize(1440, 9000, 420)).toEqual({ w: 420, h: 2625 });
    expect(placeSize(9000, 1440, 420)).toEqual({ w: 2625, h: 420 });
  });

  it('still bounds absurdly long strips', () => {
    const s = placeSize(500, 100000, 420);
    expect(s.h).toBeLessThanOrEqual(420 * 16);
    expect(s.w / s.h).toBeCloseTo(500 / 100000, 3);
  });
});

describe('picture tiles', () => {
  it('cover every pixel exactly once with no piece over the GPU limit', () => {
    for (const [w, h] of [
      [1440, 9000],
      [TILE, TILE + 1],
      [10000, 12345],
    ]) {
      const rects = tileRects(w, h);
      expect(Math.max(...rects.map((r) => Math.max(r.w, r.h)))).toBeLessThanOrEqual(TILE);
      expect(rects.reduce((a, r) => a + r.w * r.h, 0)).toBe(w * h);
      // No overlaps: every tile starts on the grid and ends at the next line or the edge.
      for (const r of rects) {
        expect(r.x % TILE).toBe(0);
        expect(r.y % TILE).toBe(0);
        expect(r.x + r.w === w || r.w === TILE).toBe(true);
        expect(r.y + r.h === h || r.h === TILE).toBe(true);
      }
    }
  });
});

describe('zoom steps', () => {
  it('move to the next whole ten percent in either direction', () => {
    expect(stepZoom(1, 1)).toBeCloseTo(1.1);
    expect(stepZoom(1, -1)).toBeCloseTo(0.9);
    expect(stepZoom(0.87, 1)).toBeCloseTo(0.9);
    expect(stepZoom(0.87, -1)).toBeCloseTo(0.8);
    // Repeated steps never drift off the tens.
    let z = 0.33;
    for (let i = 0; i < 12; i++) z = stepZoom(z, 1);
    expect(Math.round(z * 100)).toBe(150);
  });

  it('keep stepping below 10% and stop at the limits', () => {
    expect(stepZoom(0.1, -1)).toBeCloseTo(0.09);
    expect(stepZoom(0.07, 1)).toBeCloseTo(0.08);
    expect(stepZoom(0.02, -1)).toBe(0.02);
    expect(stepZoom(8, 1)).toBe(8);
  });
});
