import { Box3, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { TERRAINS } from 'playroom-clash/rules';
import { createScenery } from '../../src/scenery.js';

const fort = TERRAINS.fort;
/** Where a place is in the world, as the table puts it for the first player. */
const worldOf = (place: string) => {
  const { x, y } = fort.positions[place] ?? { x: 0, y: 0 };
  return new Vector3(x - fort.width / 2, 0, y - fort.height / 2);
};
const specials = Object.entries(fort.specials).map(([place, special]) => ({ place, special }));
const input = {
  terrain: 'fort' as const,
  width: fort.width,
  height: fort.height,
  worldOf,
  specials,
  holes: [new Vector3(0, 0, 0)],
};

describe('the scenery of the pillow fort', () => {
  it('keeps every base clear, so that no troop stands in a pillow', () => {
    const scenery = createScenery(input);
    if (!scenery) throw new Error('The fort has no scenery.');
    scenery.group.updateMatrixWorld(true);
    const parts: Box3[] = [];
    scenery.group.traverse((child) => {
      if (child instanceof Mesh) parts.push(new Box3().setFromObject(child));
    });
    // The quilt lies under everything; all else must stay off the squares of the bases.
    const standing = parts.filter((box) => box.max.y > 0.01);
    for (const place of fort.board.places) {
      const at = worldOf(place);
      const square = new Box3(
        new Vector3(at.x - 0.3, 0, at.z - 0.3),
        new Vector3(at.x + 0.3, 1, at.z + 0.3),
      );
      const blocking = standing.filter((box) => box.intersectsBox(square));
      expect(blocking, `Something stands on ${place}.`).toEqual([]);
    }
  });

  it('puts the sleeping cat in the hole, and lets it breathe', () => {
    const scenery = createScenery({ ...input, holes: [new Vector3(0.5, 0, -0.5)] });
    if (!scenery) throw new Error('The fort has no scenery.');
    const cat = scenery.group.children.find(
      (child) => child.position.x === 0.5 && child.position.z === -0.5,
    );
    expect(cat).toBeDefined();
    const body = cat?.children[0];
    scenery.animate(0);
    const before = body?.scale.y;
    scenery.animate(0.75);
    expect(body?.scale.y).not.toBe(before);
  });

  it('is only for the fort; the other terrains keep the plain board', () => {
    for (const terrain of ['rug', 'shelf', 'sandbox'] as const) {
      expect(createScenery({ ...input, terrain })).toBeNull();
    }
  });
});
