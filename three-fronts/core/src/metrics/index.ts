import { defineMetrics, type PlayerId } from '@boardgame-studio/sdk';
import type { BattleRecord, Event, State } from '../rules/index.js';

/** The points of the battles that `player` won and that fit. */
const pointsOf = (
  { history }: State,
  player: PlayerId,
  fits: (record: BattleRecord) => boolean = () => true,
) =>
  history
    .filter((record) => record.winner === player && fits(record))
    .reduce((sum, { points }) => sum + points, 0);

/** What a match report keeps of the game. `analytics.json` says how the reports show it. */
export default defineMetrics<State, Event>([
  {
    id: 'battles',
    name: 'Battles',
    description: 'The battles that were played to their end.',
    measure: ({ state }) => state.history.length,
  },
  {
    id: 'points',
    name: 'Points',
    description: 'The points of a player from all battles so far.',
    perPlayer: true,
    timeline: true,
    best: 'highest',
    measure: ({ state }, player) => pointsOf(state, player),
  },
  {
    id: 'withdrawals',
    name: 'Withdrawals',
    description: 'How often a player withdrew from a battle.',
    perPlayer: true,
    measure: ({ events }, player) =>
      events.filter((event) => event.type === 'WITHDREW' && event.player === player).length,
  },
  {
    id: 'withdrawal-share',
    name: 'Battles that end in a withdrawal',
    description: 'The percentage of the battles of a match that a withdrawal ended.',
    measure: ({ state: { history } }) =>
      history.length === 0
        ? null
        : (100 * history.filter(({ how }) => how === 'withdrawal').length) / history.length,
  },
  {
    id: 'points-from-withdrawals',
    name: 'Points from withdrawals',
    description: 'The points that a player got because the other player withdrew.',
    perPlayer: true,
    measure: ({ state }, player) => pointsOf(state, player, ({ how }) => how === 'withdrawal'),
  },
  {
    id: 'first-player-battles',
    name: 'Battles won by their first player',
    description:
      'The percentage of the battles of a match that the first player won. The first player wins ties.',
    measure: ({ state: { history } }) =>
      history.length === 0
        ? null
        : (100 * history.filter(({ winner, first }) => winner === first).length) / history.length,
  },
  {
    id: 'face-down',
    name: 'Cards played face down',
    description: 'The percentage of the cards that a player played face down, as a bluff.',
    perPlayer: true,
    measure: ({ events }, player) => {
      const played = events.filter((event) => event.type === 'PLAYED' && event.player === player);
      return played.length === 0
        ? null
        : (100 * played.filter((event) => event.type === 'PLAYED' && !event.faceUp).length) /
            played.length;
    },
  },
  {
    id: 'cards-destroyed',
    name: 'Cards destroyed',
    description: 'The cards of a player that were destroyed.',
    perPlayer: true,
    measure: ({ events }, player) =>
      events.filter((event) => event.type === 'DESTROYED' && event.owner === player).length,
  },
]);
