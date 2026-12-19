import { parseManifest } from '@boardgame-studio/sdk';
import { checkGame, createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it } from 'vitest';
import manifest from '../../game.json' with { type: 'json' };
import game, { getField, getSeat, isOnTrack, YARD, type State } from '../src/rules/index.js';

const move = (piece: number) => ({ type: 'MOVE', piece }) as const;
const roll = { type: 'ROLL' } as const;

/** Starts in the middle of a turn of Ana, who must use the given number. */
function startWith(
  pieces: Partial<Record<string, readonly number[]>>,
  value: number | null,
  change: Partial<State> = {},
) {
  const players = ['ana', 'boris', 'ceca', 'dejan'].slice(
    0,
    Math.max(2, Object.keys(pieces).length),
  );
  return createTestMatch(game, {
    players,
    from: (state) => ({
      ...state,
      current: 'ana',
      roll: value,
      rollsLeft: 1,
      pieces: Object.fromEntries(
        players.map((playerId) => [playerId, pieces[playerId] ?? [-1, -1, -1, -1]]),
      ),
      ...change,
    }),
  });
}

/** Finds a seed for which the next roll of Ana has the given number. */
function rollExactly(value: number, start: () => ReturnType<typeof startWith>) {
  for (let seed = 0; seed < 200; seed++) {
    const base = start();
    const match = createTestMatch(game, {
      seed: `roll-${seed}`,
      players: [...base.session.players],
      from: () => base.state,
    }).play(roll);
    if (match.state.lastRoll?.value === value) return match;
  }
  throw new Error(`No seed gives a ${value}.`);
}

describe('the start', () => {
  it('puts all pieces into the yard, and any player can begin', () => {
    const starts = Array.from({ length: 20 }, (_item, seed) =>
      createTestMatch(game, { seed: `${seed}` }).expectState({
        pieces: { ana: [-1, -1, -1, -1], boris: [-1, -1, -1, -1] },
        roll: null,
        rollsLeft: 3,
      }),
    );
    expect(new Set(starts.map(({ state }) => state.current))).toEqual(new Set(['ana', 'boris']));
  });

  it('can put one piece of each player on the track', () => {
    createTestMatch(game, { options: { startWithPiece: true } }).expectState({
      pieces: { ana: [0, -1, -1, -1], boris: [0, -1, -1, -1] },
      rollsLeft: 1,
    });
  });

  it('puts two players opposite each other', () => {
    expect(getSeat(['ana', 'boris'], 'boris')).toBe(2);
    expect(getSeat(['ana', 'boris', 'ceca'], 'boris')).toBe(1);
  });
});

describe('rolling', () => {
  it('comes before the move, and only once', () => {
    startWith({ ana: [5, -1, -1, -1] }, null).expectRefused('ana', move(0), 'ROLL_FIRST');
    startWith({ ana: [5, -1, -1, -1] }, 3).expectRefused('ana', roll, 'ALREADY_ROLLED');
  });

  it('allows three attempts when only a six helps', () => {
    const start = () => startWith({ ana: [43, -1, -1, -1] }, null, { rollsLeft: 3 });
    const match = rollExactly(2, start)
      .expectActive('ana')
      .expectState({ roll: null, rollsLeft: 2 })
      .expectEvents([{ type: 'DIE_ROLLED', value: 2 }]);
    expect(match.state.rollsLeft).toBe(2);
    rollExactly(2, () => startWith({ ana: [43, -1, -1, -1] }, null))
      .expectEvents([{ type: 'DIE_ROLLED' }, { type: 'TURN_LOST', playerId: 'ana' }])
      .expectActive('boris')
      .expectState({ rollsLeft: 3, lastRoll: { playerId: 'ana', value: 2 } });
  });

  it('gives one attempt when a piece can still move in the goal', () => {
    // The piece on the third goal field could move with a 1, as in the example of the rules.
    startWith({ ana: [5, -1, -1, -1], boris: [42, -1, -1, -1] }, 1)
      .play(move(0))
      .expectState({ current: 'boris', rollsLeft: 1 });
    startWith({ ana: [5, -1, -1, -1], boris: [42, 43, -1, -1] }, 1)
      .play(move(0))
      .expectState({ current: 'boris', rollsLeft: 3 });
    startWith({ ana: [5, -1, -1, -1] }, 1, { threeRolls: false })
      .play(move(0))
      .expectState({ current: 'boris', rollsLeft: 1 });
  });

  it('ends the turn after a six that nobody can use', () => {
    rollExactly(6, () => startWith({ ana: [40, 41, 42, 38] }, null))
      .expectEvents([{ type: 'DIE_ROLLED', value: 6 }, { type: 'TURN_LOST' }])
      .expectActive('boris');
  });
});

describe('a six', () => {
  it('brings a piece into the game, and gives another roll', () => {
    startWith({ ana: [7, -1, -1, -1] }, 6)
      .expectRefused('ana', move(0), 'MUST_ENTER')
      .expectActions('ana', [move(1), move(2), move(3)])
      .play(move(2))
      .expectState({ pieces: { ana: [7, -1, 0, -1] }, roll: null, rollsLeft: 1 })
      .expectActive('ana');
  });

  it('first moves the piece on the start field', () => {
    startWith({ ana: [0, 9, -1, -1] }, 6)
      .expectActions('ana', [move(0)])
      .expectRefused('ana', move(2), 'OWN_PIECE')
      .expectRefused('ana', move(1), 'MUST_LEAVE_START')
      .play(move(0))
      .expectState({ pieces: { ana: [6, 9, -1, -1] } });
  });

  it('can move another piece when the one on the start field is blocked', () => {
    startWith({ ana: [0, 6, -1, -1] }, 6).expectActions('ana', [move(1)]);
  });

  it('leaves the choice to the player without the duty to enter', () => {
    startWith({ ana: [7, -1, -1, 0] }, 6, { mustEnter: false })
      .expectActions('ana', [move(0), move(3)])
      .expectRefused('ana', move(1), 'OWN_PIECE');
    startWith({ ana: [7, -1, -1, 12] }, 6, { mustEnter: false })
      .expectActions('ana', [0, 1, 2, 3].map(move))
      .play(move(0))
      .expectState({ pieces: { ana: [13, -1, -1, 12] }, roll: null })
      .expectActive('ana');
    // The start field can stay occupied too.
    startWith({ ana: [0, 9, -1, 12] }, 2, { mustEnter: false }).expectActions(
      'ana',
      [0, 1, 3].map(move),
    );
  });

  it('is the only way out of the yard', () => {
    startWith({ ana: [3, -1, -1, -1] }, 5).expectRefused('ana', move(1), 'NEEDS_SIX');
  });

  it('captures a piece on the start field', () => {
    // Boris sits opposite, so his field 20 is the start field of Ana.
    startWith({ boris: [20, 3, -1, -1] }, 6)
      .play(move(0))
      .expectState({ pieces: { ana: [0, -1, -1, -1], boris: [-1, 3, -1, -1] } });
  });
});

describe('moving', () => {
  it('leaves the start field first while others wait', () => {
    startWith({ ana: [0, 9, -1, 12] }, 2).expectActions('ana', [move(0)]);
    startWith({ ana: [0, 9, 20, 12] }, 2).expectActions('ana', [
      move(0),
      move(1),
      move(2),
      move(3),
    ]);
  });

  it('captures only on the last field, and never an own piece', () => {
    startWith({ ana: [1, 4, 9, 12], boris: [22, 23, -1, -1] }, 3)
      .expectRefused('ana', move(0), 'OWN_PIECE')
      .expectRefused('ana', move(2), 'OWN_PIECE');
    startWith({ ana: [1, 5, 9, 12], boris: [22, 24, -1, -1] }, 3)
      .play(move(0))
      .expectEvents([
        { type: 'PIECE_MOVED', from: 1, to: 4 },
        { type: 'PIECE_CAPTURED', playerId: 'boris', piece: 1, by: 'ana' },
      ])
      .expectState({ pieces: { ana: [4, 5, 9, 12], boris: [22, -1, -1, -1] } })
      .expectActive('boris');
  });

  it('must capture only with the option', () => {
    const pieces = { ana: [1, 5, 9, 14], boris: [24, -1, -1, -1] };
    startWith(pieces, 3).expectActions('ana', [0, 1, 2, 3].map(move));
    startWith(pieces, 3, { mustCapture: true })
      .expectActions('ana', [move(0)])
      .expectRefused('ana', move(1), 'MUST_CAPTURE');
    // A piece that must leave the start field comes first.
    startWith({ ana: [0, 1, -1, 14], boris: [24, -1, -1, -1] }, 3, {
      mustCapture: true,
    }).expectActions('ana', [move(0)]);
  });
});

describe('the goal', () => {
  it('needs an exact roll, and allows jumps', () => {
    startWith({ ana: [39, 40, 41, 12] }, 3)
      .play(move(0))
      .expectState({
        pieces: { ana: [42, 40, 41, 12] },
      });
    startWith({ ana: [39, 40, 41, 12] }, 5).expectRefused('ana', move(0), 'TOO_FAR');
    startWith({ ana: [39, 40, 43, 12] }, 1).expectRefused('ana', move(0), 'OWN_PIECE');
  });

  it('is safe from other players', () => {
    // Both pieces are at the same distance from their own start.
    startWith({ ana: [38, 5, 6, 7], boris: [40, 41, -1, -1] }, 2)
      .play(move(0))
      .expectState({ pieces: { ana: [40, 5, 6, 7], boris: [40, 41, -1, -1] } });
  });

  it('ends a match of two players', () => {
    startWith({ ana: [39, 41, 42, 43] }, 1)
      .play(move(0))
      .expectEvents([{ type: 'PIECE_MOVED' }, { type: 'PLAYER_FINISHED', place: 1 }])
      .expectResult({ winners: ['ana'], ranking: [['ana'], ['boris']] })
      .expectActive();
  });

  it('lets the others play for the next places', () => {
    const last = [34, 41, 42, 43];
    const match = startWith({ ana: last, boris: last, ceca: [1, 2, 3, 4] }, 6)
      .play(move(0))
      // No other roll after the last piece, also after a six.
      .expectActive('boris')
      .expectResult(null);
    const second = createTestMatch(game, {
      players: ['ana', 'boris', 'ceca'],
      from: () => ({ ...match.state, current: 'ceca', roll: 5 }),
    })
      .play(move(3))
      // Ana has finished, so Boris is next.
      .expectActive('boris');
    createTestMatch(game, {
      players: ['ana', 'boris', 'ceca'],
      from: () => ({ ...second.state, roll: 6 }),
    })
      .play(move(0))
      .expectResult({ winners: ['ana'], ranking: [['ana'], ['boris'], ['ceca']] });
  });
});

describe('ne ljuti se čoveče', () => {
  const invariants = {
    'no field has two pieces': ({ players, pieces }: State) => {
      const places = players.flatMap((playerId) =>
        (pieces[playerId] ?? [])
          .filter((steps) => steps !== YARD)
          .map((steps) =>
            isOnTrack(steps) ? getField(getSeat(players, playerId), steps) : `${playerId}-${steps}`,
          ),
      );
      return new Set(places).size === places.length;
    },
    'the current player has not finished, unless the match is over': (state: State) =>
      state.finished.length >= state.players.length - 1 || !state.finished.includes(state.current),
  };

  it.each([
    { threeRolls: true, startWithPiece: false, mustEnter: true, mustCapture: false },
    { threeRolls: false, startWithPiece: true, mustEnter: true, mustCapture: true },
    { threeRolls: true, startWithPiece: false, mustEnter: false, mustCapture: true },
  ])('keeps the rules of the platform with %o', { timeout: 60_000 }, (options) => {
    checkGame(game, { matches: 6, options, invariants });
  });

  it('has a valid manifest', () => {
    expect(parseManifest(manifest)).toMatchObject({ ok: true });
  });
});
