import { checkTutorial } from '@boardgame-studio/core-testkit';
import { describe, expect, it } from 'vitest';
import game from '../src/rules/index.js';
import tutorial from '../src/tutorial/index.js';

describe('the tutorial', () => {
  const matches = checkTutorial(game, tutorial, { matches: 20 });

  it('plays the prepared tricks as its texts say', () => {
    for (const moves of matches) {
      const tricks = moves.flatMap(({ step, before, after }) => {
        const trick = after.lastTrick;
        return trick && trick !== before.lastTrick && before.trick.length === 3
          ? [
              {
                step,
                winner: after.players.indexOf(trick.winner),
                broken: after.heartsBroken,
              },
            ]
          : [];
      });
      // The left takes the first one, the learner the king of diamonds, and so on.
      expect(tricks.slice(0, 6).map(({ winner }) => winner)).toEqual([1, 0, 1, 3, 2, 1]);
      expect(tricks.slice(0, 6).map(({ broken }) => broken)).toEqual([
        false,
        false,
        false,
        false,
        true,
        true,
      ]);
    }
  });

  it('gives the learner no point in the guided tricks, and the queen to the right', () => {
    for (const moves of matches) {
      const last = moves.findLast(({ step }) => step === 7)?.after;
      const points = last?.players.map((id) => last.roundPoints[id]);
      expect(points).toEqual([0, expect.any(Number), 1, 13]);
    }
  });

  it('is one round', () => {
    for (const moves of matches) expect(moves).toHaveLength(4 + 52);
  });
});
