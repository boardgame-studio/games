import { describe, expect, it } from 'vitest';
import { TERRAIN_IDS } from 'playroom-clash/rules';
import { layoutBoard, outlineOf } from '../src/layout.js';

const tableOf = (terrain: (typeof TERRAIN_IDS)[number]) => ({
  terrain,
  players: ['ana', 'boris'],
});

describe('the outline of the ground', () => {
  it.each(TERRAIN_IDS)('wraps every base of %s, and has no dents', (terrain) => {
    const layout = layoutBoard(tableOf(terrain) as never, 'ana');
    const outline = outlineOf(layout);
    const turns = outline.map((point, index) => {
      const next = outline[(index + 1) % outline.length] ?? point;
      const after = outline[(index + 2) % outline.length] ?? point;
      return (next.x - point.x) * (after.y - next.y) - (next.y - point.y) * (after.x - next.x);
    });
    // Every corner turns the same way: the shape has no dents.
    expect(turns.every((turn) => turn > 0) || turns.every((turn) => turn < 0)).toBe(true);
    for (const place of layout.places) {
      const { x, y } = layout.at(place);
      const inside = outline.every((point, index) => {
        const next = outline[(index + 1) % outline.length] ?? point;
        const side = (next.x - point.x) * (y - point.y) - (next.y - point.y) * (x - point.x);
        return Math.sign(side) === Math.sign(turns[0] ?? 1) || side === 0;
      });
      expect(inside, `${place} is outside the ground.`).toBe(true);
    }
  });

  it('gives the kite slanted sides, and the rug cut corners', () => {
    const slanted = (terrain: (typeof TERRAIN_IDS)[number]) => {
      const outline = outlineOf(layoutBoard(tableOf(terrain) as never, 'ana'));
      return outline.filter((point, index) => {
        const next = outline[(index + 1) % outline.length] ?? point;
        return next.x !== point.x && next.y !== point.y;
      }).length;
    };
    expect(slanted('kite')).toBeGreaterThanOrEqual(4);
    expect(slanted('rug')).toBeGreaterThanOrEqual(2);
    // A full grid slants only from each headquarters out to its row.
    expect(slanted('shelf')).toBe(4);
  });
});
