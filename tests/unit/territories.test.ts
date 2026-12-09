import { describe, expect, it } from 'vitest';
import { createBoard } from '../../src/model/factory';
import { aabb } from '../../src/model/geometry';
import { territoryShape } from '../../src/model/territories';
import { writeOps } from '../../src/agent/ops';
import type { Board } from '../../src/model/types';

const run = (b: Board, op: keyof typeof writeOps, p: unknown) => (writeOps[op] as any)(b, p) as { board: Board; result: any };

describe('area map labels', () => {
  // Regression: the label sat in the middle of the area, on top of the first note.
  it('sit on the area border, clear of the items inside', () => {
    let b = createBoard('T');
    const ids: string[] = [];
    for (const text of ['Opening shot', 'Close-up', 'Wide']) {
      const r = run(b, 'addText', { text, near: ids.at(-1) });
      b = r.board;
      ids.push(r.result.id);
    }
    b = run(b, 'setArea', { itemIds: ids, name: 'Opening' }).board;
    for (const t of Object.values(b.territories)) {
      const shape = territoryShape(t, b.items, 160)!;
      const top = Math.min(...t.memberIds.map((id) => aabb(b.items[id]).y));
      // A 24px label at the most zoomed-out map level (0.42) is ~57 world units tall.
      expect(shape.labelAt.y + 57 / 2, `label of ${t.name} overlaps its items`).toBeLessThanOrEqual(top);
    }
  });
});
