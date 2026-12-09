/** Geometry of lines with extra points: what must hold for the mouse editing to feel right. */
import { describe, expect, it } from 'vitest';
import { createBoard } from '../../src/model/factory';
import { arrowFromEnds, arrowPoints, arrowViaWorld, pointAlong, resolveArrowEnds, syncArrows } from '../../src/model/curves';
import { hitTestItem } from '../../src/canvas/tools';
import { readOps, writeOps } from '../../src/agent/ops';
import type { ArrowItem, Board } from '../../src/model/types';

const run = (b: Board, op: keyof typeof writeOps, p: unknown) => (writeOps[op] as any)(b, p) as { board: Board; result: any };

/** Two notes 600 apart, a line between them with one extra point above the middle. */
function setup() {
  let b = createBoard('T');
  const a = run(b, 'addText', { text: 'A', x: 0, y: 0, width: 120 });
  b = a.board;
  const c = run(b, 'addText', { text: 'B', x: 600, y: 0, width: 120 });
  b = c.board;
  const l = run(b, 'connect', { from: a.result.id, to: c.result.id, style: 'line' });
  b = l.board;
  const line = b.items[l.result.id] as ArrowItem;
  const withPoint = { ...line, via: [{ x: 360 - line.x, y: -300 - line.y }] };
  const ends = resolveArrowEnds(withPoint, b.items);
  b = { ...b, items: { ...b.items, [line.id]: arrowFromEnds(withPoint, ends.a, ends.b) } };
  return { b, a: a.result.id as string, c: c.result.id as string, id: line.id };
}

describe('line points', () => {
  it('stay put in the world when a connected item moves', () => {
    const { b, a, id } = setup();
    const before = arrowViaWorld(b.items[id] as ArrowItem);
    const items = { ...b.items, [a]: { ...b.items[a], x: -500, y: 400 } };
    const next = syncArrows(items, b.items)[id] as ArrowItem;
    expect(next.x).not.toBe(b.items[id].x);
    expect(arrowViaWorld(next)).toEqual(before);
  });

  it('move with the line when the line itself is dragged', () => {
    const { b, id } = setup();
    const line = b.items[id] as ArrowItem;
    const moved = { ...line, x: line.x + 50, y: line.y + 20, start: { point: line.start.point }, end: { point: line.end.point } };
    expect(arrowViaWorld(moved)).toEqual([{ x: 410, y: -280 }]);
  });

  it('leave connected items toward the nearest point, not straight at each other', () => {
    const { b, id } = setup();
    const line = b.items[id] as ArrowItem;
    const { a } = resolveArrowEnds(line, b.items);
    // A sits at y 0..~54; the line heads up toward the point at y -300, so it leaves through the top edge.
    expect(a.y).toBeLessThan(0);
  });

  it('are what the line is drawn and clicked through', () => {
    const { b, id } = setup();
    const line = b.items[id] as ArrowItem;
    const { a, b: e } = resolveArrowEnds(line, b.items);
    const pts = arrowPoints(line, a, e);
    expect(pts).toContainEqual({ x: 360, y: -300 });
    // The frame grows to contain the point, so the line isn't clipped or unselectable there.
    expect(line.y).toBeLessThanOrEqual(-300);
    expect(hitTestItem(line, { x: 360, y: -298 }, 4)).toBe(true);
    // The old straight route is no longer the line.
    expect(hitTestItem(line, { x: 360, y: 27 }, 4)).toBe(false);
  });

  it('can be curved smoothly through, keeping the points on the curve', () => {
    const { b, id } = setup();
    const line = { ...(b.items[id] as ArrowItem), curved: true };
    const { a, b: e } = resolveArrowEnds(line, b.items);
    const pts = arrowPoints(line, a, e);
    expect(pts.length).toBeGreaterThan(5);
    expect(pts.some((p) => Math.hypot(p.x - 360, p.y + 300) < 1e-6)).toBe(true);
    // The label sits halfway along the actual route.
    const mid = pointAlong(pts, 0.5);
    expect(mid.y).toBeLessThan(-150);
  });

  it('are shown to agents in world space', () => {
    const { b, id } = setup();
    const item = readOps.getItem(b, { id }) as any;
    expect(item.item.points).toEqual([[360, -300]]);
  });
});
