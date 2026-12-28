import { defineMetrics, type PlayerId } from '@boardgame-studio/sdk';
import {
  getColorPoints,
  getCrowns,
  getPoints,
  type Event,
  type Seat,
  type State,
} from '../rules/index.js';

const EMPTY: Pick<Seat, 'cards' | 'royals'> = { cards: [], royals: [] };
const seatOf = ({ seats }: State, player: PlayerId) => seats[player] ?? EMPTY;

const count = (events: readonly Event[], type: Event['type'], player: PlayerId) =>
  events.filter((event) => event.type === type && event.playerId === player).length;

/** What a match report keeps of the game. `analytics.json` says how the reports show it. */
export default defineMetrics<State, Event>([
  {
    id: 'points',
    name: 'Points',
    description: 'The points of the cards and the royal cards of a player. 20 win.',
    perPlayer: true,
    timeline: true,
    best: 'highest',
    measure: ({ state }, player) => getPoints(seatOf(state, player)),
  },
  {
    id: 'crowns',
    name: 'Crowns',
    description: 'The crowns on the cards of a player. 10 win.',
    perPlayer: true,
    timeline: true,
    best: 'highest',
    measure: ({ state }, player) => getCrowns(seatOf(state, player)),
  },
  {
    id: 'best-color',
    name: 'Points of the best color',
    description: 'The points of the cards of one color, for the color with the most. 10 win.',
    perPlayer: true,
    timeline: true,
    best: 'highest',
    measure: ({ state }, player) =>
      Math.max(...Object.values(getColorPoints(seatOf(state, player).cards))),
  },
  {
    id: 'win-reason',
    name: 'How the match was won',
    description: 'What the winner had enough of: points, crowns, or points of one color.',
    kind: 'word',
    words: ['points', 'crowns', 'color'],
    measure: ({ state }) => state.winner?.reason ?? null,
  },
  {
    id: 'first-player-won',
    name: 'First player won',
    description:
      'Whether the player with the first turn won. The other player starts with a privilege.',
    kind: 'flag',
    // The first player is random, and the first event is always theirs.
    measure: ({ state: { winner }, events: [first] }) =>
      winner && first ? winner.playerId === first.playerId : null,
  },
  {
    id: 'cards-bought',
    name: 'Cards bought',
    description: 'The jewel cards that a player bought.',
    perPlayer: true,
    measure: ({ events }, player) => count(events, 'CARD_BOUGHT', player),
  },
  {
    id: 'cards-reserved',
    name: 'Cards reserved',
    description: 'The cards that a player reserved, from the open cards or from a deck.',
    perPlayer: true,
    measure: ({ events }, player) => count(events, 'CARD_RESERVED', player),
  },
  {
    id: 'gold-spent',
    name: 'Gold spent',
    description: 'The gold tokens that a player paid for cards.',
    perPlayer: true,
    measure: ({ events }, player) =>
      events.reduce(
        (sum, event) =>
          event.type === 'CARD_BOUGHT' && event.playerId === player
            ? sum + (event.paid.gold ?? 0)
            : sum,
        0,
      ),
  },
  {
    id: 'privileges-used',
    name: 'Privileges used',
    description: 'How often a player used a privilege to take a token.',
    perPlayer: true,
    measure: ({ events }, player) => count(events, 'PRIVILEGE_USED', player),
  },
  {
    id: 'refills',
    name: 'Refills',
    description: 'How often a player refilled the board, which gives the other player a privilege.',
    perPlayer: true,
    measure: ({ events }, player) => count(events, 'BOARD_REFILLED', player),
  },
  {
    id: 'tokens-stolen',
    name: 'Tokens stolen',
    description: 'The gems and pearls that a player took from the other player.',
    perPlayer: true,
    measure: ({ events }, player) => count(events, 'TOKEN_STOLEN', player),
  },
  {
    id: 'extra-turns',
    name: 'Extra turns',
    description: 'The extra turns that a player got from cards.',
    perPlayer: true,
    measure: ({ events }, player) => count(events, 'EXTRA_TURN', player),
  },
]);
