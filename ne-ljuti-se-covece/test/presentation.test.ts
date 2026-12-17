import {
  findNode,
  listOfferedIntents,
  scheduleEffects,
} from '@boardgame-studio/presentation-contract';
import { buildModel } from '@boardgame-studio/presentation-sdk';
import { checkPresentation, createTestMatch } from '@boardgame-studio/testkit';
import { describe, expect, it } from 'vitest';
import { goals, track, yards } from '../src/presentation/layout.js';
import adapter from '../src/presentation/index.js';
import game, { type State } from '../src/rules/index.js';

function start(change: Partial<State>) {
  return createTestMatch(game, {
    from: (state) => ({ ...state, current: 'ana', rollsLeft: 1, ...change }),
  });
}

function show(match: ReturnType<typeof start>, playerId = 'ana') {
  const input = {
    playerId,
    view: match.view(playerId),
    actions: match.session.getAvailableActions(playerId),
    interaction: null,
    pendingCommand: null,
    activePlayers: match.session.activePlayers,
    result: match.session.result,
    names: { ana: 'Ana', boris: 'Boris' },
    screen: { width: 1280, height: 720 },
  };
  return { input, model: buildModel(adapter, input, 0) };
}

describe('the picture', () => {
  it('has a closed track, and every place only once', () => {
    track.forEach((place, index) => {
      const next = track[(index + 1) % track.length];
      const distance = Math.hypot((next?.x ?? 0) - place.x, (next?.y ?? 0) - place.y);
      expect(distance).toBe(60);
    });
    const all = [...track, ...goals.flat(), ...yards.flatMap(({ places }) => places)];
    expect(new Set(all.map(({ x, y }) => `${x},${y}`)).size).toBe(40 + 16 + 16);
    // Each goal continues the track after its last field.
    goals.forEach(([first], seat) => {
      const last = track[(seat * 10 + 39) % 40];
      expect(Math.hypot((first?.x ?? 0) - (last?.x ?? 0), (first?.y ?? 0) - (last?.y ?? 0))).toBe(
        60,
      );
    });
  });

  it('offers the die before a roll, and then only pieces that can move', () => {
    const before = show(start({ roll: null }));
    expect(listOfferedIntents(before.model).map(({ nodeId }) => nodeId)).toEqual(['die', 'roll']);
    expect(adapter.mapIntent({ type: 'activate', nodeId: 'die' }, before.input)).toEqual({
      command: { type: 'ROLL' },
    });
    const match = start({ roll: 2, pieces: { ana: [0, 9, -1, -1], boris: [5, -1, -1, -1] } });
    const { input, model } = show(match);
    expect(listOfferedIntents(model).map(({ nodeId }) => nodeId)).toEqual(['piece-0-0']);
    expect(findNode(model, 'status')).toMatchObject({ text: 'Move a piece, Ana' });
    expect(adapter.mapIntent({ type: 'activate', nodeId: 'piece-0-0' }, input)).toEqual({
      command: { type: 'MOVE', piece: 0 },
    });
    expect(listOfferedIntents(show(match, 'boris').model)).toEqual([]);
  });

  it('moves a piece field by field, and then sends the captured one back', () => {
    const match = start({ roll: 3, pieces: { ana: [1, -1, -1, -1], boris: [24, -1, -1, -1] } });
    const previous = show(match).model;
    match.play({ type: 'MOVE', piece: 0 });
    const { input, model: next } = show(match);
    const effect = adapter.mapEvents?.(match.events, { previous, next, input });
    const { effects } = scheduleEffects(effect ?? { kind: 'sequence', effects: [] });
    expect(effects.map(({ effect: current }) => current)).toMatchObject([
      { nodeId: 'piece-0-0', from: 'field-1', to: 'field-2' },
      { nodeId: 'piece-0-0', from: 'field-2', to: 'field-3' },
      { nodeId: 'piece-0-0', from: 'field-3', to: 'field-4' },
      { kind: 'move', nodeId: 'piece-2-0' },
    ]);
  });

  it('is enough to play complete matches', { timeout: 60_000 }, () => {
    checkPresentation(game, adapter, { matches: 6 });
  });
});
