/**
 * The agent's edit operations. These run both in the app (live mode) and on
 * board files, so a bug here corrupts real boards. Tests focus on invariants
 * that keep a board consistent, not on every field.
 */
import { describe, expect, it } from 'vitest';
import { createBoard } from '../../src/model/factory';
import { aabb } from '../../src/model/geometry';
import { OpError, readOps, regionOf, writeOps } from '../../src/agent/ops';
import type { ArrowItem, Board } from '../../src/model/types';

type W = typeof writeOps;
/** Apply a write op and return the next board plus its result. */
function run<K extends keyof W>(b: Board, op: K, p: Parameters<W[K]>[1]) {
  return (writeOps[op] as (b: Board, p: unknown) => { board: Board; result: any })(b, p);
}

function story() {
  let b = createBoard('Test');
  const a = run(b, 'addText', { text: 'Scene 1', title: 'One' });
  b = a.board;
  const c = run(b, 'addText', { text: 'Scene 2', near: a.result.id });
  b = c.board;
  const arrow = run(b, 'connect', { from: a.result.id, to: c.result.id, label: 'then' });
  return { b: arrow.board, a: a.result.id as string, c: c.result.id as string, arrow: arrow.result.id as string };
}

/** Every reference in the board points at something that exists. */
function expectConsistent(b: Board) {
  expect(new Set(b.order).size).toBe(b.order.length);
  expect([...b.order].sort()).toEqual(Object.keys(b.items).sort());
  for (const t of Object.values(b.territories)) for (const id of t.memberIds) expect(b.items[id], `area ${t.name} lists missing ${id}`).toBeDefined();
  for (const it of Object.values(b.items)) {
    if (it.type !== 'arrow') continue;
    for (const end of [it.start, it.end]) if (end.itemId) expect(b.items[end.itemId], `arrow bound to missing ${end.itemId}`).toBeDefined();
  }
}

describe('agent writes keep the board consistent', () => {
  it('connects two items and reports the flow', () => {
    const { b, a, c } = story();
    expectConsistent(b);
    const ov = readOps.overview(b) as any;
    expect(ov.flow.join('\n')).toContain(`[${a}]`);
    expect(ov.flow.join('\n')).toContain(`[${c}] (then)`);
  });

  it('moves arrow ends with the items they connect', () => {
    const { b, a, arrow } = story();
    const moved = run(b, 'updateItem', { id: a, patch: { x: -2000, y: 900 } }).board;
    const after = moved.items[arrow] as ArrowItem;
    expect(after.start.itemId).toBe(a);
    // The stored start point (relative to the arrow's frame) is on or next to the moved item.
    const start = { x: after.x + after.start.point.x, y: after.y + after.start.point.y };
    const box = aabb(moved.items[a]);
    expect(Math.abs(start.x - (box.x + box.w / 2))).toBeLessThan(box.w);
    expect(Math.abs(start.y - (box.y + box.h / 2))).toBeLessThan(box.h);
  });

  it('deleting an item leaves no dangling arrow or area references', () => {
    let { b, a, c } = story();
    b = run(b, 'setArea', { itemIds: [a, c], name: 'Opening' }).board;
    b = run(b, 'deleteItems', { ids: [a] }).board;
    expect(b.items[a]).toBeUndefined();
    expectConsistent(b);
  });

  it('never deletes or edits items the user locked', () => {
    let { b, a } = story();
    b = { ...b, items: { ...b.items, [a]: { ...b.items[a], locked: true } } };
    expect(() => run(b, 'updateItem', { id: a, patch: { title: 'x' } })).toThrow(OpError);
    const r = run(b, 'deleteItems', { ids: [a] });
    expect(r.result.skipped).toEqual([a]);
    expect(r.board.items[a]).toBeDefined();
  });

  it('places new items without overlapping existing ones', () => {
    let b = createBoard('Test');
    const ids: string[] = [];
    for (let i = 0; i < 12; i++) {
      const r = run(b, 'addText', { text: `Note ${i}\n`.repeat(1 + (i % 3)), near: ids[0] });
      b = r.board;
      ids.push(r.result.id);
    }
    const boxes = ids.map((id) => aabb(b.items[id]));
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const p = boxes[i], q = boxes[j];
        const hit = p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
        expect(hit, `notes ${i} and ${j} overlap`).toBe(false);
      }
  });

  it('keeps an item in one manual area at a time', () => {
    let { b, a, c } = story();
    const first = run(b, 'setArea', { itemIds: [a, c], name: 'First' });
    b = first.board;
    const second = run(b, 'setArea', { itemIds: [a], name: 'Second' });
    b = second.board;
    expect(b.territories[first.result.id].memberIds).toEqual([c]);
    expect(b.territories[second.result.id].memberIds).toEqual([a]);
    expectConsistent(b);
  });

  it('adds an image once even if the agent sends the same file twice', () => {
    const meta = { id: 'sha-1', name: 'a.png', mime: 'image/png', width: 800, height: 400, size: 10, sourceUrl: 'https://x.test/a.png' };
    let b = createBoard('Test');
    b = run(b, 'addAssets', { assets: [{ ...meta, place: false }] }).board;
    b = run(b, 'addAssets', { assets: [{ ...meta, tags: ['ref'] }] }).board;
    expect(Object.keys(b.assets)).toEqual(['sha-1']);
    expect(b.assets['sha-1'].tags).toEqual(['ref']);
    const img = Object.values(b.items).find((it) => it.type === 'image')!;
    // Placed at the default max side, keeping the aspect ratio.
    expect([img.w, img.h]).toEqual([360, 180]);
  });

  it('rejects bad input with a message the agent can act on', () => {
    const { b, a, arrow } = story();
    const cases: [keyof W, unknown, RegExp][] = [
      ['updateItem', { id: 'nope', patch: {} }, /No item with id nope/],
      ['connect', { from: a, to: a }, /two different items/],
      ['connect', { from: arrow, to: a }, /No item to connect from/],
      ['addLink', { url: 'not a url' }, /Not a web address/],
      ['setArea', { itemIds: [a], color: 'red' }, /#4fb3b0/],
      ['setArea', {}, /give itemIds/],
      ['renameBoard', { name: '  ' }, /empty/],
      ['addText', { text: 'x', near: 'ghost' }, /No item with id ghost/],
    ];
    for (const [op, p, msg] of cases) expect(() => run(b, op, p as never), String(op)).toThrow(msg);
  });

  it('never mutates the board it was given (undo relies on this)', () => {
    const { b, a } = story();
    const snapshot = JSON.stringify(b);
    run(b, 'updateItem', { id: a, patch: { title: 'Changed', x: 5000, tags: ['t'] } });
    run(b, 'deleteItems', { ids: [a] });
    run(b, 'setArea', { itemIds: [a], name: 'Area' });
    run(b, 'addText', { text: 'more' });
    expect(JSON.stringify(b)).toBe(snapshot);
  });
});

describe('agent reads', () => {
  it('finds items by text, title, tag and source', () => {
    let { b, a } = story();
    b = run(b, 'updateItem', { id: a, patch: { tags: ['dusk'], addSources: [{ url: 'https://ref.test/skyline' }] } }).board;
    for (const q of ['scene 1', 'One', 'dusk', 'ref.test']) {
      const r = readOps.search(b, { query: q }) as any;
      expect(r.results[0]?.item.id, q).toBe(a);
    }
    expect((readOps.search(b, { query: 'zzz' }) as any).total).toBe(0);
  });

  it('frames a snapshot around an area or the whole board', () => {
    const { b, a, c } = story();
    const all = regionOf(b, {})!;
    for (const id of [a, c]) {
      const r = aabb(b.items[id]);
      expect(r.x >= all.x && r.y >= all.y && r.x + r.w <= all.x + all.w && r.y + r.h <= all.y + all.h).toBe(true);
    }
    expect(regionOf(createBoard('Empty'), {})).toBeNull();
    expect(() => regionOf(b, { areaId: 'missing' })).toThrow(/No area/);
  });
});
