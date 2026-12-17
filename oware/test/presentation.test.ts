import {
  findNode,
  listOfferedIntents,
  scheduleEffects,
} from '@boardgame-studio/presentation-contract';
import { buildModel } from '@boardgame-studio/presentation-sdk';
import { checkPresentation, createTestMatch, type TestMatch } from '@boardgame-studio/testkit';
import { describe, expect, it } from 'vitest';
import adapter from '../src/presentation/index.js';
import game, { type Command, type Event, type State, type View } from '../src/rules/index.js';

type Match = TestMatch<State, Command, Event, View, Record<string, never>, Event>;
const sow = (house: number): Command => ({ type: 'SOW', house });

function show(match: Match, playerId: string, screen = { width: 1280, height: 720 }) {
  const input = {
    playerId,
    view: match.view(playerId),
    actions: match.session.getAvailableActions(playerId),
    interaction: null,
    pendingCommand: null,
    activePlayers: match.session.activePlayers,
    result: match.session.result,
    names: { ana: 'Ana', boris: 'Boris' },
    screen,
  };
  return { input, model: buildModel(adapter, input, match.session.revision) };
}

/** Plays a move and lists the animation that a player sees. */
function animate(match: Match, house: number, playerId: string) {
  const previous = show(match, playerId).model;
  match.play(sow(house));
  const { model, input } = show(match, playerId);
  const effect = adapter.mapEvents?.(match.events, { previous, next: model, input });
  return effect ? scheduleEffects(effect).effects.map((scheduled) => scheduled.effect) : [];
}

const startWith = (houses: readonly number[]) =>
  createTestMatch(game, { from: (state) => ({ ...state, houses, positions: [] }) });

describe('the oware adapter', () => {
  it('shows seeds, numbers, and captures', () => {
    const { model } = show(createTestMatch(game).play(sow(0)), 'ana');
    expect(findNode(model, 'count-0')).toMatchObject({ text: '0' });
    expect(findNode(model, 'count-4')).toMatchObject({ text: '5' });
    expect(findNode(model, 'seed-4-4')).not.toBeNull();
    expect(findNode(model, 'seed-4-5')).toBeNull();
    expect(findNode(model, 'store-0')).toMatchObject({ label: 'Ana captured 0 seeds' });
    expect(findNode(model, 'status')).toMatchObject({ text: 'Waiting for Boris' });
  });

  it('puts the own houses at the bottom for both players', () => {
    const match = createTestMatch(game);
    const place = (playerId: string, house: number) => {
      const { x, y } = findNode(show(match, playerId).model, `house-${house}`) ?? {};
      return [x, y];
    };
    expect([place('ana', 0), place('ana', 5)]).toEqual([
      [50, 162],
      [610, 162],
    ]);
    // Sowing continues counterclockwise, from the bottom right to the top right.
    expect([place('ana', 6), place('ana', 11)]).toEqual([
      [610, 50],
      [50, 50],
    ]);
    expect([place('boris', 6), place('boris', 0)]).toEqual([
      [50, 162],
      [610, 50],
    ]);
  });

  it('stands upright on a phone, with the same direction', () => {
    const { model } = show(createTestMatch(game), 'ana', { width: 390, height: 844 });
    const place = (id: string) => {
      const { x, y } = findNode(model, id) ?? {};
      return [x, y];
    };
    // From the top left to the bottom left, and then from the bottom right to the top right.
    expect(['house-0', 'house-5', 'house-6', 'house-11'].map(place)).toEqual([
      [-162, 50],
      [-162, 610],
      [-50, 610],
      [-50, 50],
    ]);
    const { bounds, insets } = model.world.camera ?? {};
    const scale = Math.min(
      (390 - 16) / (bounds?.width ?? 0),
      (844 - (insets?.top ?? 0) - 8) / (bounds?.height ?? 0),
    );
    expect(100 * scale).toBeGreaterThanOrEqual(44);
  });

  it('offers only houses that the player may sow', () => {
    const { model, input } = show(startWith([1, 0, 0, 0, 2, 1, 0, 0, 0, 0, 0, 0]), 'ana');
    expect(listOfferedIntents(model).map(({ nodeId }) => nodeId)).toEqual(['house-4', 'house-5']);
    expect(adapter.mapIntent({ type: 'activate', nodeId: 'house-4' }, input)).toEqual({
      command: sow(4),
    });
  });

  it('moves each seed from its old house', () => {
    const effects = animate(startWith([0, 0, 0, 0, 2, 1, 4, 4, 0, 0, 0, 0]), 4, 'ana');
    expect(effects).toMatchObject([
      { kind: 'move', nodeId: 'seed-5-1', from: 'house-4' },
      { kind: 'move', nodeId: 'seed-6-4', from: 'house-4' },
    ]);
  });

  it('moves captured seeds to the store of the player', () => {
    const effects = animate(startWith([1, 0, 0, 0, 0, 2, 4, 2, 0, 0, 0, 0]), 5, 'boris');
    expect(effects).toMatchObject([
      { kind: 'move', nodeId: 'seed-6-4', from: 'house-5' },
      // The last seed is captured at once, so there is no seed to move.
      { kind: 'highlight', nodeId: 'house-7' },
      { kind: 'move', nodeId: 'seed-7-0', to: 'store-0' },
      { kind: 'move', nodeId: 'seed-7-1', to: 'store-0' },
    ]);
  });

  it('is enough to play complete matches', () => {
    checkPresentation(game, adapter, { matches: 10 });
  });
});
