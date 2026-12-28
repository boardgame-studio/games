import { measureMetric, type MetricValue } from '@boardgame-studio/sdk';
import { createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it } from 'vitest';
import metrics from '../src/metrics/index.js';
import game, { CARDS, ROYALS, type Event, type Owned, type State } from '../src/rules/index.js';

const players = ['ana', 'boris'];

const measure = (state: State, events: readonly Event[] = []): Record<string, MetricValue[]> =>
  Object.fromEntries(
    metrics.map((metric) => [metric.id, measureMetric(metric, { state, events, players })]),
  );

const ofColor = (color: 'red' | 'blue'): Owned[] =>
  CARDS.filter((card) => card.color === color).map(({ id }) => ({ id, color }));
const pointsIn = (color: 'red' | 'blue') =>
  CARDS.filter((card) => card.color === color).reduce((sum, { points }) => sum + points, 0);

describe('the metrics', () => {
  it('follow the three races', () => {
    const royal = ROYALS[0];
    if (!royal) throw new Error('The game has royal cards.');
    const { state } = createTestMatch(game, {
      players,
      from: (start) => ({
        ...start,
        seats: Object.fromEntries(
          Object.entries(start.seats).map(([id, seat]) => [
            id,
            id === 'ana'
              ? {
                  ...seat,
                  cards: [...ofColor('red'), ...ofColor('blue')],
                  royals: [royal.id],
                }
              : seat,
          ]),
        ),
      }),
    });
    const crowns = CARDS.filter(({ color }) => color === 'red' || color === 'blue').reduce(
      (sum, card) => sum + card.crowns,
      0,
    );
    expect(measure(state)).toMatchObject({
      points: [pointsIn('red') + pointsIn('blue') + royal.points, 0],
      crowns: [crowns, 0],
      'best-color': [Math.max(pointsIn('red'), pointsIn('blue')), 0],
      'win-reason': [null],
      'first-player-won': [null],
    });
  });

  it('say how the match was won, and by which player', () => {
    const { state } = createTestMatch(game, {
      players,
      from: (start): State => ({
        ...start,
        winner: { playerId: 'ana', reason: 'crowns' },
      }),
    });
    const startBy = (playerId: string): Event[] => [
      { type: 'TOKENS_TAKEN', playerId, spaces: [0], tokens: ['red'] },
      { type: 'TOKENS_TAKEN', playerId: 'boris', spaces: [1], tokens: ['red'] },
    ];
    expect(measure(state, startBy('ana'))).toMatchObject({
      'win-reason': ['crowns'],
      'first-player-won': [true],
    });
    expect(measure(state, startBy('boris'))['first-player-won']).toEqual([false]);
  });

  it('count what each player did', () => {
    const card = CARDS[0]?.id ?? 'L1-01';
    const events: Event[] = [
      { type: 'CARD_BOUGHT', playerId: 'ana', card, paid: { gold: 2, red: 1 } },
      { type: 'CARD_BOUGHT', playerId: 'ana', card, paid: {} },
      { type: 'CARD_RESERVED', playerId: 'boris', card, level: 1, gold: 3 },
      { type: 'PRIVILEGE_USED', playerId: 'boris', space: 1, token: 'red' },
      { type: 'BOARD_REFILLED', playerId: 'ana', spaces: [1] },
      { type: 'TOKEN_STOLEN', playerId: 'ana', from: 'boris', token: 'red' },
      { type: 'EXTRA_TURN', playerId: 'boris' },
    ];
    expect(measure(createTestMatch(game, { players }).state, events)).toMatchObject({
      'cards-bought': [2, 0],
      'gold-spent': [2, 0],
      'cards-reserved': [0, 1],
      'privileges-used': [0, 1],
      refills: [1, 0],
      'tokens-stolen': [1, 0],
      'extra-turns': [0, 1],
    });
  });
});
