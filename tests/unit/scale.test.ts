import { describe, expect, it } from 'vitest';
import { zoomStep } from '../../src/canvas/scale';

describe('zoom step for new items', () => {
  it('undoes the zoom at round levels', () => {
    expect([0.25, 0.5, 1, 2, 4].map(zoomStep)).toEqual([4, 2, 1, 0.5, 0.25]);
  });
  it('gives nearby zoom levels the same step', () => {
    expect([0.8, 0.9, 1.1, 1.3].map(zoomStep)).toEqual([1, 1, 1, 1]);
    expect([1.5, 1.6, 2.6].map(zoomStep)).toEqual([0.5, 0.5, 0.5]);
  });
  it('never lets a new item look more than about 1.5x off its nominal screen size', () => {
    for (let z = 0.02; z <= 8; z *= 1.07) {
      const onScreen = zoomStep(z) * z;
      expect(onScreen).toBeGreaterThan(0.7);
      expect(onScreen).toBeLessThan(1.42);
    }
  });
});
