import { describe, expect, it } from 'vitest';
import game, { describeEvent } from '../src/rules/index.js';
import { startWith } from './helpers.js';

describe('the log of moves', () => {
  it('writes the log of moves without secrets', () => {
    const match = startWith({ hands: { ana: ['sky-6', 'sea-5'], boris: ['ground-6'] } });
    match.send('ana', { type: 'IMPROVISE', card: 'sky-6', front: 1 });
    const context = { playerId: 'boris', names: { ana: 'Ana', boris: 'Boris' } };
    const [played] = match.events;
    if (!played) throw new Error('The card was not played.');
    expect(describeEvent(played, context)).toBe('Ana played Squadron (Sky 6) face down in Ground');
    const seen = game.getPlayerEvent(played, 'boris');
    expect(seen && describeEvent(seen, context)).toBe('Ana played a card face down in Ground');
  });
});
