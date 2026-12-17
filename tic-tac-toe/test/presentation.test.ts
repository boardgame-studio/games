import {
  findNode,
  listOfferedIntents,
  scheduleEffects,
} from '@boardgame-studio/presentation-contract';
import { buildModel } from '@boardgame-studio/presentation-sdk';
import { checkPresentation, createTestMatch } from '@boardgame-studio/testkit';
import { describe, expect, it } from 'vitest';
import adapter from '../src/presentation/index.js';
import game, { type Command } from '../src/rules/index.js';

const at = (cell: number): Command => ({ type: 'PLACE_MARK', cell });

/** Plays the moves and returns what a player sees. */
function show(cells: readonly number[], playerId: string, pendingCommand: Command | null = null) {
  const match = createTestMatch(game).play(...cells.map(at));
  const input = {
    playerId,
    view: match.view(playerId),
    actions: match.session.getAvailableActions(playerId),
    interaction: null,
    pendingCommand,
    activePlayers: match.session.activePlayers,
    result: match.session.result,
    names: { ana: 'Ana', boris: 'Boris' },
    screen: { width: 1280, height: 720 },
  };
  return { match, input, model: buildModel(adapter, input, match.session.revision) };
}

describe('the tic-tac-toe adapter', () => {
  it('shows the marks, the turn, and the players', () => {
    const { model } = show([4, 0], 'ana');
    expect(findNode(model, 'mark-4')).toMatchObject({ kind: 'group', x: 158, y: 158 });
    expect(findNode(model, 'mark-0')).toMatchObject({ kind: 'shape', x: 50, y: 50 });
    expect(findNode(model, 'mark-1')).toBeNull();
    expect(findNode(model, 'status')).toMatchObject({ text: 'Your turn, Ana' });
    expect(findNode(model, 'player-1')).toMatchObject({ text: 'O  Boris', opacity: 0.5 });
    expect(findNode(model, 'cell-0')).toMatchObject({ label: 'Row 1, column 1, O of Boris' });
  });

  it('offers only free cells, and only to the active player', () => {
    const { model, input } = show([4, 0], 'ana');
    expect(listOfferedIntents(model).map(({ nodeId }) => nodeId)).toEqual(
      [1, 2, 3, 5, 6, 7, 8].map((cell) => `cell-${cell}`),
    );
    expect(adapter.mapIntent({ type: 'activate', nodeId: 'cell-1' }, input)).toEqual({
      command: at(1),
    });
    expect(listOfferedIntents(show([4, 0], 'boris').model)).toEqual([]);
  });

  it('shows a mark that waits for its answer', () => {
    const { model } = show([4], 'boris', at(0));
    expect(findNode(model, 'mark-0')).toMatchObject({ kind: 'shape', opacity: 0.4 });
    expect(findNode(model, 'mark-4')).toMatchObject({ opacity: 1 });
  });

  it('shows the result and animates the winning line', () => {
    const before = show([0, 3, 1, 4], 'boris');
    const { model, match, input } = show([0, 3, 1, 4, 2], 'boris');
    expect(findNode(model, 'status')).toMatchObject({ text: 'Ana wins' });
    expect(findNode(model, 'cell-1')).toMatchObject({ fill: '#54705a' });
    const effect = adapter.mapEvents?.(match.events, {
      previous: before.model,
      next: model,
      input,
    });
    expect(
      effect &&
        scheduleEffects(effect).effects.map(({ effect: { kind, nodeId } }) => [kind, nodeId]),
    ).toEqual([
      ['fade', 'mark-2'],
      ['highlight', 'cell-0'],
      ['highlight', 'cell-1'],
      ['highlight', 'cell-2'],
    ]);
  });

  it('is enough to play complete matches', () => {
    checkPresentation(game, adapter, { matches: 20 });
  });
});
