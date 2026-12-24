import { describe, expect, it } from 'vitest';
import manifest from '../../../game.json' with { type: 'json' };
import { getSeatColors } from '../src/colors.js';

const idsOf = (...parameters: Parameters<typeof getSeatColors>) =>
  getSeatColors(...parameters).map(({ id }) => id);
const colorOf = (wanted: string) => {
  const color = manifest.colors.find(({ id }) => id === wanted);
  if (!color) throw new Error(`game.json has no color "${wanted}".`);
  return color;
};

describe('the colors of the board', () => {
  it('are the first ones of game.json without a choice', () => {
    expect(getSeatColors(['ana', 'boris'])).toEqual(manifest.colors.slice(0, 4));
  });

  it('follow the players, and no empty side has the color of a player', () => {
    const colors = { ana: colorOf('green'), boris: colorOf('red') };
    // Two players sit opposite each other.
    expect(idsOf(['ana', 'boris'], colors)).toEqual(['green', 'blue', 'red', 'yellow']);
  });

  it('can be other ones for everybody', () => {
    const players = ['ana', 'boris', 'ceca', 'dejan'];
    const wanted = ['black', 'pink', 'red', 'purple'];
    const colors = Object.fromEntries(players.map((id, at) => [id, colorOf(wanted[at] ?? '')]));
    expect(idsOf(players, colors)).toEqual(wanted);
  });
});
