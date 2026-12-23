import { measureMetric, type MetricValue } from '@boardgame-studio/sdk';
import { describe, expect, it } from 'vitest';
import metrics from '../src/metrics/index.js';
import type { BattleRecord, Event, State } from '../src/rules/index.js';
import { startWith } from './helpers.js';

const players = ['ana', 'boris'];

function measure(state: State, events: readonly Event[] = []): Record<string, MetricValue[]> {
  return Object.fromEntries(
    metrics.map((metric) => [metric.id, measureMetric(metric, { state, events, players })]),
  );
}

const battle = (change: Partial<BattleRecord>): BattleRecord => ({
  battle: 1,
  first: 'ana',
  winner: 'ana',
  points: 6,
  how: 'fronts',
  fronts: ['sky', 'ground', 'sea'],
  ...change,
});

describe('the metrics', () => {
  it('count battles, points and withdrawals', () => {
    const history = [
      battle({}),
      battle({ first: 'boris', points: 2, how: 'withdrawal' }),
      battle({ winner: 'boris' }),
      battle({ first: 'boris', winner: 'boris' }),
    ];
    const { state } = startWith({ change: { history } });
    expect(measure(state, [{ type: 'WITHDREW', player: 'boris' }])).toMatchObject({
      battles: [4],
      points: [8, 12],
      withdrawals: [0, 1],
      'withdrawal-share': [25],
      'points-from-withdrawals': [2, 0],
      'first-player-battles': [50],
    });
  });

  it('count the cards that were played face down and destroyed', () => {
    const played = { type: 'PLAYED', player: 'ana', uid: 1, card: 'sky-1', front: 0 } as const;
    const events: Event[] = [
      { ...played, at: 'sky', faceUp: true },
      { ...played, at: 'sky', faceUp: false },
      { type: 'DESTROYED', owner: 'ana', uid: 1, card: null },
    ];
    expect(measure(startWith().state, events)).toMatchObject({
      'face-down': [50, null],
      'cards-destroyed': [1, 0],
    });
  });

  it('have nothing to say of battles before the first one ends', () => {
    expect(measure(startWith().state)).toMatchObject({
      battles: [0],
      'withdrawal-share': [null],
      'first-player-battles': [null],
    });
  });
});
