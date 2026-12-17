import type { PlayingCard } from '@boardgame-studio/playing-cards/rules';
import {
  findNode,
  listOfferedIntents,
  scheduleEffects,
} from '@boardgame-studio/presentation-contract';
import { buildModel } from '@boardgame-studio/presentation-sdk';
import { checkPresentation, createTestMatch } from '@boardgame-studio/testkit';
import { describe, expect, it } from 'vitest';
import adapter, { type Marked } from '../src/presentation/index.js';
import { fitCards, getLayout } from '../src/presentation/layout.js';
import game, { type State } from '../src/rules/index.js';
import { getHiddenCards } from './privacy.js';

const start = (table: readonly PlayingCard[], hand: readonly PlayingCard[]) =>
  createTestMatch(game, {
    from: (state): State => ({
      ...state,
      current: 'ana',
      table,
      hands: { ana: hand, boris: ['3S', '4S'] },
    }),
  });

function show(match: ReturnType<typeof start>, interaction: Marked = [], playerId = 'ana') {
  const input = {
    playerId,
    view: match.view(playerId),
    actions: match.session.getAvailableActions(playerId),
    interaction,
    pendingCommand: null,
    activePlayers: match.session.activePlayers,
    result: match.session.result,
    names: { ana: 'Ana', boris: 'Boris' },
    screen: { width: 1280, height: 720 },
  };
  return { input, model: buildModel(adapter, input, 0) };
}
const offered = (shown: ReturnType<typeof show>) =>
  listOfferedIntents(shown.model).map(({ nodeId }) => nodeId);

describe('the picture', () => {
  it.each([false, true])('always has room for the cards (wide: %s)', (isWide) => {
    const { table } = getLayout(isWide);
    for (let count = 1; count <= 40; count++) {
      const { places, width, height } = fitCards(count, table);
      expect(places).toHaveLength(count);
      for (const { x, y } of places) {
        expect(x - width / 2).toBeGreaterThanOrEqual(table.x);
        expect(x + width / 2).toBeLessThanOrEqual(table.x + table.width);
        expect(y - height / 2).toBeGreaterThanOrEqual(table.y);
        expect(y + height / 2).toBeLessThanOrEqual(table.y + table.height);
      }
    }
  });

  it('lets the player mark only cards that can become a set', () => {
    const match = start(['7S', '3D', 'TH', 'QC'], ['TD', '2S']);
    expect(offered(show(match))).toEqual(['card-1-2S', 'card-1-TD']);
    match.play({ type: 'PLAY_CARD', card: 'TD' });
    const first = show(match);
    expect(findNode(first.model, 'status')).toMatchObject({ text: 'Take cards that add up to 10' });
    expect(offered(first)).toEqual(['card-1-7S', 'card-1-3D', 'card-1-TH', 'finish']);

    const mark = adapter.mapIntent({ type: 'select', nodeId: 'card-1-7S' }, first.input);
    expect(mark).toEqual({ interaction: ['7S'] });
    expect(offered(show(match, ['7S']))).toEqual(['card-1-7S', 'card-1-3D', 'finish']);

    const ready = show(match, ['7S', '3D']);
    expect(offered(ready)).toContain('take');
    expect(adapter.mapIntent({ type: 'activate', nodeId: 'take' }, ready.input)).toEqual({
      command: { type: 'TAKE', cards: ['3D', '7S'] },
    });
    expect(offered(show(match, [], 'boris'))).toEqual([]);
  });

  it('shows the others where a card comes from', () => {
    const match = start(['7S', '3D'], ['KD', '2S']);
    const previous = show(match, [], 'boris').model;
    match.play({ type: 'PLAY_CARD', card: 'KD' });
    const { input, model: next } = show(match, [], 'boris');
    const effect = adapter.mapEvents?.(match.events, { previous, next, input });
    const { effects } = scheduleEffects(effect ?? { kind: 'sequence', effects: [] });
    expect(effects.map((scheduled) => scheduled.effect)).toContainEqual({
      kind: 'move',
      nodeId: 'card-1-KD',
      from: 'player-0',
    });
    expect(findNode(next, 'last-play')).toMatchObject({
      text: 'Ana played the King of diamonds and took nothing',
    });
  });

  it('is enough to play complete matches, and shows no secrets', { timeout: 60_000 }, () => {
    checkPresentation(game, adapter, {
      matches: 6,
      options: { target: 40 },
      secrets: getHiddenCards,
    });
  });
});
