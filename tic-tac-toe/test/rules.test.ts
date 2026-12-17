import { createRandom, isJsonValue, parseManifest } from '@boardgame-studio/game-sdk';
import { describe, expect, it } from 'vitest';
import manifest from '../game.json' with { type: 'json' };
import game, { type State } from '../src/rules/index.js';

const random = createRandom('tic-tac-toe');
const start = () => game.setup({ players: ['ana', 'boris'], options: {}, random });

/** Sends a move for the active player, as the State Engine will do. */
function place(state: State, cell: number) {
  const [playerId] = game.getActivePlayers(state);
  if (playerId === undefined) throw new Error('The match is over.');
  const command = game.commandSchema.parse({ type: 'PLACE_MARK', cell });
  return game.transition(state, command, { playerId, random });
}

function play(...cells: number[]): State {
  return cells.reduce((state, cell) => {
    const result = place(state, cell);
    if (!result.ok) throw new Error(result.error.message);
    return result.state;
  }, start());
}

const openCells = (state: State, playerId: string) =>
  game.getAvailableActions?.(game.getPlayerView(state, playerId), playerId).map(({ cell }) => cell);

describe('tic-tac-toe', () => {
  it('starts with an empty board and the first player', () => {
    expect(start().board).toEqual(Array(9).fill(null));
    expect(game.getActivePlayers(start())).toEqual(['ana']);
    expect(game.getGameResult(start())).toBeNull();
  });

  it('places a mark and passes the turn', () => {
    const before = start();
    const result = place(before, 4);
    expect(result).toEqual({
      ok: true,
      state: { ...before, board: before.board.with(4, 'ana') },
      events: [{ type: 'MARK_PLACED', playerId: 'ana', cell: 4 }],
    });
    expect(before).toEqual(start());
    expect(game.getActivePlayers(play(4))).toEqual(['boris']);
    expect(game.getActivePlayers(play(4, 0))).toEqual(['ana']);
  });

  it('refuses a cell that is taken', () => {
    expect(place(play(4), 4)).toMatchObject({ ok: false, error: { code: 'CELL_OCCUPIED' } });
  });

  it('refuses a command with the wrong shape', () => {
    for (const cell of [-1, 9, 1.5, '4', undefined]) {
      expect(game.commandSchema.safeParse({ type: 'PLACE_MARK', cell }).success).toBe(false);
    }
  });

  it.each([
    [
      [0, 3, 1, 4, 2],
      [0, 1, 2],
    ],
    [
      [3, 0, 4, 1, 5],
      [3, 4, 5],
    ],
    [
      [6, 0, 7, 1, 8],
      [6, 7, 8],
    ],
    [
      [0, 1, 3, 2, 6],
      [0, 3, 6],
    ],
    [
      [1, 0, 4, 2, 7],
      [1, 4, 7],
    ],
    [
      [2, 0, 5, 1, 8],
      [2, 5, 8],
    ],
    [
      [0, 1, 4, 2, 8],
      [0, 4, 8],
    ],
    [
      [2, 0, 4, 1, 6],
      [2, 4, 6],
    ],
  ])('ends after %j with the line %j', (moves, line) => {
    const state = play(...moves);
    expect(game.getGameResult(state)).toEqual({ winners: ['ana'] });
    expect(game.getActivePlayers(state)).toEqual([]);
    expect(game.getPlayerView(state, 'boris')).toMatchObject({
      winningLine: line,
      activePlayer: null,
    });
  });

  it('lets the second player win', () => {
    expect(game.getGameResult(play(0, 3, 1, 4, 8, 5))).toEqual({ winners: ['boris'] });
  });

  it('ends in a draw when the board is full', () => {
    expect(game.getGameResult(play(0, 1, 2, 4, 3, 5, 7, 6, 8))).toEqual({ winners: [] });
  });

  it('counts a win with the last mark as a win', () => {
    expect(game.getGameResult(play(0, 1, 2, 3, 4, 5, 7, 6, 8))).toEqual({ winners: ['ana'] });
  });

  it('lists every legal move for the active player only', () => {
    const state = play(0, 4);
    expect(openCells(state, 'ana')).toEqual([1, 2, 3, 5, 6, 7, 8]);
    expect(openCells(state, 'boris')).toEqual([]);
    expect(openCells(play(0, 3, 1, 4, 2), 'boris')).toEqual([]);
  });

  it('ends every possible match within nine moves, using only listed moves', () => {
    const outcomes = { ana: 0, boris: 0, draw: 0 };
    const explore = (state: State) => {
      const result = game.getGameResult(state);
      if (result) {
        outcomes[(result.winners[0] ?? 'draw') as keyof typeof outcomes]++;
        return;
      }
      const [playerId = ''] = game.getActivePlayers(state);
      for (const cell of openCells(state, playerId) ?? []) {
        const next = place(state, cell);
        if (!next.ok) throw new Error(next.error.message);
        explore(next.state);
      }
    };
    explore(start());
    // The known number of tic-tac-toe matches: 255,168 in total.
    expect(outcomes).toEqual({ ana: 131184, boris: 77904, draw: 46080 });
  });

  it('keeps its state and views in plain JSON', () => {
    const state = play(0, 4);
    expect(isJsonValue(state)).toBe(true);
    expect(isJsonValue(game.getPlayerView(state, 'ana'))).toBe(true);
  });

  it('has a valid manifest', () => {
    expect(parseManifest(manifest)).toMatchObject({ ok: true });
  });
});
