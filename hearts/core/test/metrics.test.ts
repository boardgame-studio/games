import { measureMetric, startPhase, type MetricValue } from '@boardgame-studio/sdk';
import { createTestMatch } from '@boardgame-studio/core-testkit';
import type { PlayingCard } from '@boardgame-studio/plugin-playing-cards/core';
import { describe, expect, it } from 'vitest';
import metrics from '../src/metrics/index.js';
import game, { type Event, type State } from '../src/rules/index.js';

const players = ['ana', 'boris', 'ceca', 'dejan'];

const measure = (state: State, events: readonly Event[] = []): Record<string, MetricValue[]> =>
  Object.fromEntries(
    metrics.map((metric) => [metric.id, measureMetric(metric, { state, events, players })]),
  );

const play = (playerId: string, card: PlayingCard): Event => ({
  type: 'CARD_PLAYED',
  playerId,
  card,
});
const take = (playerId: string, points: number): Event => ({
  type: 'TRICK_TAKEN',
  playerId,
  points,
});
const score = (points: readonly number[], moonShooter: string | null = null): Event => ({
  type: 'ROUND_SCORED',
  points: Object.fromEntries(players.map((id, seat) => [id, points[seat] ?? 0])),
  moonShooter,
});

describe('the metrics', () => {
  it('count the points of a round while it is played, and only once at its end', () => {
    const match = createTestMatch(game, {
      options: { target: 10 },
      from: (state): State => ({
        ...state,
        phase: startPhase('PLAY', ['ana']),
        hands: { ana: ['AS'], boris: ['QS'], ceca: ['2H'], dejan: ['3S'] },
        taken: { ana: ['5H'], boris: ['6H', '7H'], ceca: [], dejan: [] },
        scores: { ana: 4, boris: 0, ceca: 2, dejan: 0 },
      }),
    });
    expect(measure(match.state).points).toEqual([5, 2, 2, 0]);
    for (const [id, card] of [
      ['ana', 'AS'],
      ['boris', 'QS'],
      ['ceca', '2H'],
      ['dejan', '3S'],
    ] as const) {
      match.send(id, { type: 'PLAY_CARD', card });
    }
    expect(match.state.scores).toEqual({
      ana: 19,
      boris: 2,
      ceca: 2,
      dejan: 0,
    });
    expect(measure(match.state).points).toEqual([19, 2, 2, 0]);
  });

  it('count tricks and queens of spades', () => {
    const events = [
      play('ana', '2S'),
      play('boris', 'QS'),
      take('boris', 13),
      play('boris', '3C'),
      take('ana', 0),
      take('boris', 0),
    ];
    expect(measure(createTestMatch(game).state, events)).toMatchObject({
      queens: [0, 1, 0, 0],
      tricks: [1, 2, 0, 0],
    });
  });

  it('do not take a moon for a clean round', () => {
    const events = [score([0, 26, 26, 26], 'ana'), score([0, 0, 13, 13])];
    expect(measure(createTestMatch(game).state, events)).toMatchObject({
      rounds: [2],
      moons: [1, 0, 0, 0],
      'clean-rounds': [50, 50, 0, 0],
    });
  });

  it('have nothing to say of rounds before the first one ends', () => {
    expect(measure(createTestMatch(game).state)).toMatchObject({
      points: [0, 0, 0, 0],
      rounds: [0],
      'clean-rounds': [null, null, null, null],
    });
  });
});
