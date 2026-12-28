import { defineMetrics, type PlayerId } from '@boardgame-studio/sdk';
import type { PlayingCard } from '@boardgame-studio/plugin-playing-cards/core';
import { getPoints } from '../rules/cards.js';
import type { Event, FinishedRound, State } from '../rules/index.js';

/** The points of the finished rounds, and those that the player took in this round so far. */
function pointsOf({ hands, trick, scores, taken }: State, player: PlayerId): number {
  const total = scores[player] ?? 0;
  // After the last round, its cards are still there, but the scores have them already.
  const isCounted = trick.length === 0 && Object.values(hands).every((hand) => hand.length === 0);
  return isCounted ? total : total + getPoints(taken[player] ?? []);
}

const roundsOf = (events: readonly Event[]): FinishedRound[] =>
  events.filter((event) => event.type === 'ROUND_SCORED');

const tricksOf = (events: readonly Event[], player: PlayerId): number =>
  events.filter((event) => event.type === 'TRICK_TAKEN' && event.playerId === player).length;

/** How often a player took a card. The cards of a trick are those that were played since the last. */
function timesTaken(events: readonly Event[], player: PlayerId, card: PlayingCard): number {
  let times = 0;
  let isInTrick = false;
  for (const event of events) {
    if (event.type === 'CARD_PLAYED' && event.card === card) isInTrick = true;
    if (event.type !== 'TRICK_TAKEN') continue;
    if (isInTrick && event.playerId === player) times++;
    isInTrick = false;
  }
  return times;
}

/** What a match report keeps of the game. `analytics.json` says how the reports show it. */
export default defineMetrics<State, Event>([
  {
    id: 'points',
    name: 'Points',
    description:
      'The points of a player, with those of the round that is played. A player who shoots the moon loses the points of that round again.',
    perPlayer: true,
    timeline: true,
    best: 'lowest',
    measure: ({ state }, player) => pointsOf(state, player),
  },
  {
    id: 'rounds',
    name: 'Rounds',
    description: 'The rounds that were played to their end.',
    measure: ({ events }) => roundsOf(events).length,
  },
  {
    id: 'queens',
    name: 'Queens of spades',
    description: 'How often a player took the queen of spades, which is worth 13 points.',
    perPlayer: true,
    measure: ({ events }, player) => timesTaken(events, player, 'QS'),
  },
  {
    id: 'tricks',
    name: 'Tricks',
    description: 'The tricks that a player took, with or without points.',
    perPlayer: true,
    measure: ({ events }, player) => tricksOf(events, player),
  },
  {
    id: 'clean-rounds',
    name: 'Clean rounds',
    description:
      'The percentage of the finished rounds in which a player took no points. A moon does not count.',
    perPlayer: true,
    measure: ({ events }, player) => {
      const rounds = roundsOf(events);
      const clean = rounds.filter(
        ({ points, moonShooter }) => points[player] === 0 && moonShooter !== player,
      );
      return rounds.length === 0 ? null : (100 * clean.length) / rounds.length;
    },
  },
  {
    id: 'moons',
    name: 'Moons',
    description:
      'How often a player took all 26 points of a round, which gives them to the others.',
    perPlayer: true,
    measure: ({ events }, player) =>
      roundsOf(events).filter(({ moonShooter }) => moonShooter === player).length,
  },
]);
