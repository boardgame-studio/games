import { createRandom, parseManifest } from '@boardgame-studio/sdk';
import { checkGame, createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it } from 'vitest';
import manifest from '../../game.json' with { type: 'json' };
import game, { type Command, type State } from '../src/rules/index.js';

const at = (cell: number): Command => ({ type: 'PLACE_MARK', cell });
const play = (...cells: number[]) => createTestMatch(game).play(...cells.map(at));

describe('tic-tac-toe', () => {
  it('starts with an empty board and the first player', () => {
    play()
      .expectState({ board: Array<null>(9).fill(null) })
      .expectActive('ana')
      .expectResult(null);
  });

  it('places a mark and passes the turn', () => {
    play(4)
      .expectState({ board: [null, null, null, null, 'ana', null, null, null, null] })
      .expectEvents([{ type: 'MARK_PLACED', playerId: 'ana', cell: 4 }])
      .expectActive('boris')
      .play(at(0))
      .expectActive('ana');
  });

  it('refuses a cell that is taken', () => {
    play(4).expectRefused('boris', at(4), 'CELL_OCCUPIED');
  });

  it('refuses a command with the wrong shape', () => {
    for (const cell of [-1, 9, 1.5, '4', undefined]) {
      play().expectRefused('ana', { type: 'PLACE_MARK', cell }, 'INVALID_COMMAND');
    }
  });

  it.each([
    { moves: [0, 3, 1, 4, 2], line: [0, 1, 2] },
    { moves: [3, 0, 4, 1, 5], line: [3, 4, 5] },
    { moves: [6, 0, 7, 1, 8], line: [6, 7, 8] },
    { moves: [0, 1, 3, 2, 6], line: [0, 3, 6] },
    { moves: [1, 0, 4, 2, 7], line: [1, 4, 7] },
    { moves: [2, 0, 5, 1, 8], line: [2, 5, 8] },
    { moves: [0, 1, 4, 2, 8], line: [0, 4, 8] },
    { moves: [2, 0, 4, 1, 6], line: [2, 4, 6] },
  ])('ends after $moves with the line $line', ({ moves, line }) => {
    play(...moves)
      .expectResult({ winners: ['ana'] })
      .expectActive()
      .expectView('boris', { winningLine: line, activePlayer: null });
  });

  it('lets the second player win', () => {
    play(0, 3, 1, 4, 8, 5).expectResult({ winners: ['boris'] });
  });

  it('ends in a draw when the board is full', () => {
    play(0, 1, 2, 4, 3, 5, 7, 6, 8).expectResult({ winners: [] });
  });

  it('counts a win with the last mark as a win', () => {
    play(0, 1, 2, 3, 4, 5, 7, 6, 8).expectResult({ winners: ['ana'] });
  });

  it('lists every legal move for the active player only', () => {
    play(0, 4).expectActions('ana', [1, 2, 3, 5, 6, 7, 8].map(at)).expectActions('boris', []);
    // The rules give no actions after the end either.
    const { state } = play(0, 3, 1, 4, 2);
    expect(game.getAvailableActions?.(game.getPlayerView(state, 'boris'), 'boris')).toEqual([]);
  });

  it('ends every possible match within nine moves, using only listed moves', () => {
    const outcomes = { ana: 0, boris: 0, draw: 0 };
    // It calls the rules directly, because a session for each of these matches would be slow.
    const random = createRandom('unused');
    const explore = (state: State) => {
      const result = game.getGameResult(state);
      if (result) {
        outcomes[(result.winners[0] ?? 'draw') as keyof typeof outcomes]++;
        return;
      }
      const [playerId = ''] = game.getActivePlayers(state);
      const view = game.getPlayerView(state, playerId);
      for (const command of game.getAvailableActions?.(view, playerId) ?? []) {
        const next = game.transition(state, command, { playerId, random });
        if (!next.ok) throw new Error(next.error.message);
        explore(next.state);
      }
    };
    explore(play().state);
    // The known number of tic-tac-toe matches: 255,168 in total.
    expect(outcomes).toEqual({ ana: 131184, boris: 77904, draw: 46080 });
  });

  it('keeps the rules of the platform', () => {
    checkGame(game, {
      matches: 100,
      invariants: {
        'the first player is at most one mark ahead': ({ board, players: [first, second] }) => {
          const count = (player?: string) => board.filter((owner) => owner === player).length;
          return [0, 1].includes(count(first) - count(second));
        },
      },
    });
  });

  it('has a valid manifest', () => {
    expect(parseManifest(manifest)).toMatchObject({ ok: true });
  });
});
