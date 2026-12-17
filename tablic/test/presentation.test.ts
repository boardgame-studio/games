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
  it.each([
    [false, 2],
    [false, 3],
    [false, 4],
    [true, 2],
    [true, 4],
  ])('always has room for the cards (wide: %s, %i players)', (isWide, players) => {
    const { middle: table } = getLayout(isWide, players);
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

  it('plays in front of the player, and moves a finished take to the pile', () => {
    const match = start(['7S', '3D'], ['TD', '2S']);
    match.play({ type: 'PLAY_CARD', card: 'TD' });
    const choosing = show(match);
    const { seats } = getLayout(false, 2);
    expect(findNode(choosing.model, 'card-1-TD')).toMatchObject(seats[0]?.play ?? {});

    match.play({ type: 'TAKE', cards: ['3D', '7S'] });
    const { input, model: next } = show(match);
    for (const card of ['TD', '3D', '7S']) expect(findNode(next, `card-1-${card}`)).toBeNull();
    expect(findNode(next, 'pile-0')).toMatchObject({ label: 'Ana: 3 cards taken, 1 tabla' });
    expect(findNode(next, 'last-play')).toMatchObject({
      text: 'Ana played the 10 of diamonds and took 2 cards. Tabla!',
    });
    const effect = adapter.mapEvents?.(match.events, { previous: choosing.model, next, input });
    const { effects } = scheduleEffects(effect ?? { kind: 'sequence', effects: [] });
    for (const card of ['TD', '3D', '7S']) {
      expect(effects.map((scheduled) => scheduled.effect)).toContainEqual({
        kind: 'move',
        nodeId: `card-1-${card}`,
        to: 'pile-0',
      });
    }
    expect(effects.map((scheduled) => scheduled.effect)).toContainEqual(
      expect.objectContaining({ kind: 'highlight', nodeId: 'pile-0' }),
    );
  });

  it('shows the hand of another player as a fan of backs', () => {
    const { model } = show(start(['7S'], ['TD', '2S']));
    const backs = ['player-1-back-0', 'player-1-back-1'].map((id) => findNode(model, id));
    expect(backs).toMatchObject([{ face: null }, { face: null }]);
    expect(findNode(model, 'player-1-back-2')).toBeNull();
    expect(findNode(model, 'player-1')).toMatchObject({
      label: 'Boris: 2 cards in hand, 0 points',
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
