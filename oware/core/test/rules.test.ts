import { parseManifest } from '@boardgame-studio/sdk';
import { checkGame, createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it } from 'vitest';
import manifest from '../../game.json' with { type: 'json' };
import game, { type Command, type State } from '../src/rules/index.js';

const sow = (house: number): Command => ({ type: 'SOW', house });

/** Starts with the given seeds in the houses 0 to 11. `ana` owns the first six and is next. */
function startWith(houses: readonly number[], captured = { ana: 0, boris: 0 }) {
  return createTestMatch(game, {
    from: (state) => ({ ...state, houses, captured, positions: [] }),
  });
}

describe('sowing', () => {
  it('puts one seed into each following house', () => {
    createTestMatch(game)
      .expectActions('ana', [0, 1, 2, 3, 4, 5].map(sow))
      .play(sow(4))
      .expectState({ houses: [4, 4, 4, 4, 0, 5, 5, 5, 5, 4, 4, 4], current: 'boris' })
      .expectEvents([{ type: 'SEEDS_SOWN', playerId: 'ana', house: 4, path: [5, 6, 7, 8] }])
      .play(sow(10))
      .expectState({ houses: [5, 5, 5, 4, 0, 5, 5, 5, 5, 4, 0, 5], current: 'ana' });
  });

  it('skips the house of origin with 12 or more seeds', () => {
    startWith([0, 0, 0, 0, 0, 13, 0, 3, 0, 0, 0, 1])
      .play(sow(5))
      .expectState({ houses: [1, 1, 1, 1, 1, 0, 2, 5, 1, 1, 1, 2] });
  });

  it('refuses the houses of the opponent and empty houses', () => {
    startWith([0, 4, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0])
      .expectRefused('ana', sow(6), 'NOT_YOUR_HOUSE')
      .expectRefused('ana', sow(0), 'EMPTY_HOUSE')
      .expectRefused('ana', sow(12), 'INVALID_COMMAND')
      .expectActions('ana', [sow(1)]);
  });
});

describe('capturing', () => {
  it('takes 2 or 3 seeds, and continues backwards', () => {
    // The last seed reaches house 8. House 6 gets 5 seeds, so the capture stops there.
    startWith([0, 0, 0, 0, 0, 3, 4, 1, 2, 0, 0, 6])
      .play(sow(5))
      .expectState({ houses: [0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 0, 6], captured: { ana: 5 } })
      .expectEvents([
        { type: 'SEEDS_SOWN' },
        { type: 'SEEDS_CAPTURED', playerId: 'ana', houses: [8, 7], count: 5 },
      ]);
  });

  it('takes nothing when the last house has another number of seeds', () => {
    startWith([1, 0, 0, 0, 0, 2, 1, 3, 0, 0, 0, 0])
      .play(sow(5))
      .expectState({ houses: [1, 0, 0, 0, 0, 0, 2, 4, 0, 0, 0, 0], captured: { ana: 0 } });
  });

  it('never takes seeds from the own houses', () => {
    startWith([1, 1, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0])
      .play(sow(0))
      .expectState({ houses: [0, 2, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0], captured: { ana: 0 } });
  });

  it('stops at the own houses', () => {
    startWith([0, 0, 0, 0, 1, 2, 1, 1, 0, 0, 0, 5])
      .play(sow(5))
      .expectState({ houses: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 5], captured: { ana: 4 } });
  });

  it('works the same for the second player', () => {
    startWith([1, 2, 0, 1, 0, 1, 0, 0, 0, 0, 0, 2])
      .play(sow(5), sow(11))
      .expectEvents([{ type: 'SEEDS_SOWN' }, { houses: [1, 0], count: 5, playerId: 'boris' }]);
  });

  it('takes nothing with a grand slam', () => {
    startWith([0, 3, 0, 0, 0, 2, 1, 1, 0, 0, 0, 0])
      .play(sow(5))
      .expectState({ houses: [0, 3, 0, 0, 0, 0, 2, 2, 0, 0, 0, 0], captured: { ana: 0 } })
      .expectEvents([{ type: 'SEEDS_SOWN' }]);
  });
});

describe('feeding', () => {
  it('forces a move that gives seeds to an opponent without seeds', () => {
    startWith([1, 0, 0, 0, 2, 1, 0, 0, 0, 0, 0, 0])
      .expectActions('ana', [sow(4), sow(5)])
      .expectRefused('ana', sow(0), 'MUST_FEED')
      .play(sow(5))
      .expectState({ houses: [1, 0, 0, 0, 2, 0, 1, 0, 0, 0, 0, 0] });
  });

  it('ends the match when it is impossible', () => {
    // boris moves the last seed out of reach, and cannot be fed afterwards.
    startWith([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1], { ana: 23, boris: 23 })
      .play(sow(0), sow(11))
      .expectEvents([
        { type: 'SEEDS_SOWN' },
        { type: 'SEEDS_COLLECTED', reason: 'CANNOT_FEED', counts: { ana: 2, boris: 0 } },
      ])
      .expectResult({ winners: ['ana'], scores: { ana: 25, boris: 23 } })
      .expectActive();
  });
});

describe('the end', () => {
  it('comes as soon as a player has more than half of the seeds', () => {
    startWith([0, 0, 0, 0, 0, 1, 1, 0, 0, 5, 0, 0], { ana: 23, boris: 18 })
      .play(sow(5))
      .expectResult({ winners: ['ana'], scores: { ana: 25, boris: 18 } });
  });

  it('comes when a position occurs for the third time, here with a draw', () => {
    const match = startWith([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0], { ana: 23, boris: 23 });
    const next = () => {
      const [playerId = ''] = match.session.activePlayers;
      const [command] = match.session.getAvailableActions(playerId);
      if (command) match.play(command);
    };
    // Both seeds run around the board, so the position repeats after 24 moves.
    while (match.session.status === 'active' && match.session.revision < 100) next();
    match
      .expectEvents([{ type: 'SEEDS_SOWN' }, { type: 'SEEDS_COLLECTED', reason: 'REPETITION' }])
      .expectResult({ winners: [], scores: { ana: 24, boris: 24 } });
  });
});

describe('oware', () => {
  it('keeps the rules of the platform', () => {
    const count = ({ houses, captured }: State) =>
      [...houses, ...Object.values(captured)].reduce((sum, seeds) => sum + seeds, 0);
    checkGame(game, {
      matches: 100,
      invariants: {
        'there are 48 seeds': (state) => count(state) === 48,
        'no house has a negative number of seeds': ({ houses }) =>
          houses.every((seeds) => seeds >= 0),
      },
    });
  });

  it('has a valid manifest', () => {
    expect(parseManifest(manifest)).toMatchObject({ ok: true });
  });
});
