/** Drawing shapes by dragging: the frame must follow the mouse the way other design tools do. */
import { describe, expect, it } from 'vitest';
import { createShape, dragFrame } from '../../src/model/factory';
import { hitTestItem } from '../../src/canvas/tools';

describe('shape drag frame', () => {
  it('spans from the press to the pointer in any direction', () => {
    expect(dragFrame({ x: 100, y: 100 }, { x: 160, y: 140 })).toEqual({ x: 100, y: 100, w: 60, h: 40 });
    // Dragging up and to the left keeps a positive size and moves the origin.
    expect(dragFrame({ x: 100, y: 100 }, { x: 40, y: 70 })).toEqual({ x: 40, y: 70, w: 60, h: 30 });
  });

  it('keeps equal sides with Shift, on the side of the drag', () => {
    expect(dragFrame({ x: 0, y: 0 }, { x: 80, y: 20 }, { square: true })).toEqual({ x: 0, y: 0, w: 80, h: 80 });
    expect(dragFrame({ x: 0, y: 0 }, { x: -30, y: 90 }, { square: true })).toEqual({ x: -90, y: 0, w: 90, h: 90 });
  });

  it('grows from the centre with Alt', () => {
    expect(dragFrame({ x: 50, y: 50 }, { x: 70, y: 60 }, { fromCenter: true })).toEqual({ x: 30, y: 40, w: 40, h: 20 });
  });
});

describe('shape hit testing', () => {
  const frame = { x: 0, y: 0, w: 100, h: 100 };
  it('ignores the empty corners of ellipses, triangles and diamonds', () => {
    for (const kind of ['ellipse', 'triangle', 'diamond'] as const) {
      const s = createShape(frame, kind);
      expect(hitTestItem(s, { x: 50, y: 60 }, 0), `${kind} centre`).toBe(true);
      expect(hitTestItem(s, { x: 3, y: 3 }, 0), `${kind} corner`).toBe(false);
    }
    expect(hitTestItem(createShape(frame, 'rect'), { x: 3, y: 3 }, 0)).toBe(true);
  });
});
