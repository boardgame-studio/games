import { describe, expect, it } from 'vitest';
import manifest from '../../../game.json' with { type: 'json' };
import { getSeatLooks } from '../src/index.js';

describe('the colours of the players', () => {
  it('are the first ones of game.json without a choice', () => {
    const looks = getSeatLooks(['ana', 'boris']);
    const [first, second] = manifest.colors;
    expect([looks.ana?.color, looks.boris?.color]).toEqual([first?.value, second?.value]);
  });

  it('are the chosen ones, with a lighter tone of the same colour', () => {
    const pink = { id: 'pink', name: 'Pink', value: '#d8569b' };
    const looks = getSeatLooks(['ana', 'boris'], { boris: pink });
    expect(looks.boris).toEqual({ color: '#d8569b', tint: '#edb3d2' });
    expect(looks.ana?.color).toBe('#3d7bd9');
  });
});
