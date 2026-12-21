import { Box3, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { KINDS } from 'playroom-clash/rules';
import { animateToy, createToy, disposeToy } from '../../src/models.js';

describe('the toy models', () => {
  it('stand on the table at about the size of a pedestal, and move without growing out of it', () => {
    for (const kind of KINDS) {
      const toy = createToy(kind, '#3d7bd9');
      for (const t of [0, 0.4, 1.3, 2.9]) {
        animateToy(toy, kind, t);
        toy.updateMatrixWorld(true);
        const size = new Box3().setFromObject(toy).getSize(new Vector3());
        expect(size.x, `width of toy ${String(kind)}`).toBeLessThan(0.6);
        expect(size.z, `depth of toy ${String(kind)}`).toBeLessThan(0.65);
        expect(size.y, `height of toy ${String(kind)}`).toBeLessThan(0.75);
        expect(size.y, `height of toy ${String(kind)}`).toBeGreaterThan(0.15);
      }
      disposeToy(toy);
    }
  });

  it('wears the colour of its player, and is dim when it cannot be used', () => {
    const toy = createToy(5, '#e8663d', true);
    const materials: { opacity: number; color: { getHexString(): string } }[] = [];
    toy.traverse((child) => {
      if (child instanceof Mesh) materials.push(child.material);
    });
    expect(materials.some((material) => material.color.getHexString() === 'e8663d')).toBe(true);
    expect(materials.every((material) => material.opacity < 1)).toBe(true);
    disposeToy(toy);
  });
});
