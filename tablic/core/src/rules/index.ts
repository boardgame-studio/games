import {
  accept,
  dealCards,
  defineGame,
  drawCards,
  getPlayerAfter,
  reject,
  removeCards,
  resultFromScores,
  viewHands,
  z,
  SPECTATOR_ID,
  type CommandContext,
  type GameResult,
  type Hands,
  type HandView,
  type PlayerId,
  type Random,
  type SetupContext,
  type TransitionResult,
} from '@boardgame-studio/sdk';
import { createPlayingCards, type PlayingCard } from '@boardgame-studio/plugin-playing-cards/core';
import { addsUpTo, findSets, getCardPoints, getValue } from './cards.js';

export { getValue } from './cards.js';

const TABLE_SIZE = 4;
const HAND_SIZE = 6;
const MOST_CARDS_POINTS = 3;

const optionsSchema = z.object({
  target: z
    .int()
    .min(1)
    .max(1000)
    .default(101)
    .describe('The match ends after a deal in which somebody has this many points.')
    .meta({ title: 'Points to end' }),
});
export type Options = z.infer<typeof optionsSchema>;

const cardSchema = z.enum(createPlayingCards());
const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('PLAY_CARD'), card: cardSchema }),
  /** Takes one set of cards that add up to the played card. */
  z.object({ type: z.literal('TAKE'), cards: z.array(cardSchema).min(1) }),
  /** Takes nothing more. */
  z.object({ type: z.literal('FINISH') }),
]);
export type Command = z.infer<typeof commandSchema>;

/** A card that a player played, and what it has taken. */
export interface Play {
  readonly playerId: PlayerId;
  /** The number of the deal. */
  readonly deal: number;
  readonly card: PlayingCard;
  readonly taken: readonly PlayingCard[];
  /** `CHOOSING` while the player can still take cards. `LEFT` when the card stayed on the table. */
  readonly status: 'CHOOSING' | 'TAKEN' | 'TABLA' | 'LEFT';
}

/** What one team got in a deal. */
export interface TeamScore {
  readonly cards: number;
  readonly cardPoints: number;
  /** 3 points for the most cards. */
  readonly mostCards: number;
  readonly tablas: number;
  readonly total: number;
}

export interface State {
  readonly players: readonly PlayerId[];
  readonly target: number;
  /** Starts at 1. */
  readonly deal: number;
  readonly dealer: PlayerId;
  readonly current: PlayerId;
  readonly deck: readonly PlayingCard[];
  readonly hands: Hands<PlayingCard>;
  readonly table: readonly PlayingCard[];
  /** The running play, or the last one until the next card is played. */
  readonly play: Play | null;
  /** The player who was the last to take cards in this deal. */
  readonly lastTaker: PlayerId | null;
  /** The cards that each team has taken in this deal. */
  readonly piles: readonly (readonly PlayingCard[])[];
  /** How many times each team has cleared the table in this deal. */
  readonly tablas: readonly number[];
  /** The points of each team from all complete deals. */
  readonly scores: readonly number[];
  readonly lastDeal: readonly TeamScore[] | null;
  readonly isOver: boolean;
}

export type Event =
  | { readonly type: 'CARD_PLAYED'; readonly playerId: PlayerId; readonly card: PlayingCard }
  | {
      readonly type: 'CARDS_TAKEN';
      readonly playerId: PlayerId;
      readonly cards: readonly PlayingCard[];
    }
  | { readonly type: 'TABLA'; readonly playerId: PlayerId }
  | { readonly type: 'HANDS_DEALT'; readonly count: number }
  /** The cards on the table at the end of a deal go to one player. */
  | {
      readonly type: 'REST_TAKEN';
      readonly playerId: PlayerId;
      readonly cards: readonly PlayingCard[];
    }
  | { readonly type: 'DEAL_SCORED'; readonly teams: readonly TeamScore[] }
  | { readonly type: 'DEAL_STARTED'; readonly dealer: PlayerId };

export interface View {
  readonly players: readonly PlayerId[];
  readonly target: number;
  readonly deal: number;
  readonly dealer: PlayerId;
  readonly activePlayer: PlayerId | null;
  readonly deckCount: number;
  readonly hands: Readonly<Record<PlayerId, HandView<PlayingCard>>>;
  readonly table: readonly PlayingCard[];
  readonly play: Play | null;
  /** Each team by its number. */
  readonly teams: readonly {
    readonly players: readonly PlayerId[];
    readonly score: number;
    readonly cards: number;
    readonly tablas: number;
  }[];
  readonly lastDeal: readonly TeamScore[] | null;
}

/** Four players play in two teams, and partners sit opposite each other. */
export function getTeam(players: readonly PlayerId[], playerId: PlayerId): number {
  const seat = players.indexOf(playerId);
  return players.length === 4 ? seat % 2 : seat;
}

function getTeams(players: readonly PlayerId[]): PlayerId[][] {
  const count = new Set(players.map((playerId) => getTeam(players, playerId))).size;
  return Array.from({ length: count }, (_item, team) =>
    players.filter((playerId) => getTeam(players, playerId) === team),
  );
}

function setup({ players, options, random }: SetupContext<Options>): State {
  const scores = getTeams(players).map(() => 0);
  const base = { players, target: options.target, deal: 0, scores, play: null, lastDeal: null };
  return startDeal(base, random.pick(players), random);
}

function startDeal(
  state: Pick<State, 'players' | 'target' | 'deal' | 'scores' | 'play' | 'lastDeal'>,
  dealer: PlayerId,
  random: Random,
): State {
  const { players, scores } = state;
  const { drawn: table, deck } = drawCards(random.shuffle(createPlayingCards()), TABLE_SIZE);
  return {
    ...state,
    ...dealHands(players, deck),
    deal: state.deal + 1,
    dealer,
    current: getPlayerAfter(players, dealer),
    table,
    lastTaker: null,
    piles: scores.map(() => []),
    tablas: scores.map(() => 0),
    isOver: false,
  };
}

/** The last hands of three players are smaller. */
function dealHands(players: readonly PlayerId[], deck: readonly PlayingCard[]) {
  return dealCards(deck, players, Math.min(HAND_SIZE, deck.length / players.length));
}

function getActivePlayers({ isOver, current }: State): readonly PlayerId[] {
  return isOver ? [] : [current];
}

function transition(
  state: State,
  command: Command,
  { playerId, random }: CommandContext,
): TransitionResult<State, Event> {
  const { play } = state;
  if (command.type === 'PLAY_CARD') {
    if (play?.status === 'CHOOSING') {
      return reject('CARD_ALREADY_PLAYED', 'Take cards from the table, or finish the turn.');
    }
    return playCard(state, playerId, command.card, random);
  }
  if (play?.status !== 'CHOOSING') return reject('PLAY_FIRST', 'Play a card first.');
  if (command.type === 'FINISH') return finishPlay(state, play, [], random);

  const { cards } = command;
  const table = removeCards(state.table, cards);
  if (!table) return reject('NOT_ON_TABLE', 'You can take only cards from the table.');
  const value = getValue(play.card);
  if (!addsUpTo(cards, value)) {
    return reject('WRONG_SUM', `The cards must add up to ${value}.`);
  }
  const taken: Play = { ...play, taken: [...play.taken, ...cards] };
  return continuePlay(
    { ...state, table },
    taken,
    [{ type: 'CARDS_TAKEN', playerId, cards }],
    random,
  );
}

function playCard(
  state: State,
  playerId: PlayerId,
  card: PlayingCard,
  random: Random,
): TransitionResult<State, Event> {
  const hand = removeCards(state.hands[playerId] ?? [], [card]);
  if (!hand) return reject('NOT_IN_HAND', 'You can play only your own cards.');
  const play: Play = { playerId, deal: state.deal, card, taken: [], status: 'CHOOSING' };
  return continuePlay(
    { ...state, hands: { ...state.hands, [playerId]: hand } },
    play,
    [{ type: 'CARD_PLAYED', playerId, card }],
    random,
  );
}

/** Asks the player for a set, as long as there is one. */
function continuePlay(
  state: State,
  play: Play,
  events: readonly Event[],
  random: Random,
): TransitionResult<State, Event> {
  return findSets(state.table, play.card).length > 0
    ? accept({ ...state, play }, events)
    : finishPlay(state, play, events, random);
}

function finishPlay(
  state: State,
  play: Play,
  events: readonly Event[],
  random: Random,
): TransitionResult<State, Event> {
  const { playerId, card, taken } = play;
  const { players } = state;
  const current = getPlayerAfter(players, playerId);
  if (taken.length === 0) {
    const table = [...state.table, card];
    return dealAgain(
      { ...state, current, table, play: { ...play, status: 'LEFT' } },
      events,
      random,
    );
  }
  // Clearing the table with the last card of a deal does not count.
  const isTabla = state.table.length === 0 && !isDealOver(state);
  const team = getTeam(players, playerId);
  const next: State = {
    ...state,
    current,
    play: { ...play, status: isTabla ? 'TABLA' : 'TAKEN' },
    lastTaker: playerId,
    piles: addToPile(state.piles, team, [...taken, card]),
    tablas: state.tablas.map((count, index) => count + Number(isTabla && index === team)),
  };
  return dealAgain(next, isTabla ? [...events, { type: 'TABLA', playerId }] : events, random);
}

function addToPile(piles: State['piles'], team: number, cards: readonly PlayingCard[]) {
  return piles.map((pile, index) => (index === team ? [...pile, ...cards] : pile));
}

const areHandsEmpty = ({ hands }: State) =>
  Object.values(hands).every(({ length }) => length === 0);
const isDealOver = (state: State) => areHandsEmpty(state) && state.deck.length === 0;

/** Deals new hands, or ends the deal, when all cards have been played. */
function dealAgain(
  state: State,
  events: readonly Event[],
  random: Random,
): TransitionResult<State, Event> {
  if (!areHandsEmpty(state)) return accept(state, events);
  if (!isDealOver(state)) {
    const next = { ...state, ...dealHands(state.players, state.deck) };
    const count = next.hands[next.current]?.length ?? 0;
    return accept(next, [...events, { type: 'HANDS_DEALT', count }]);
  }
  return endDeal(state, events, random);
}

function endDeal(
  state: State,
  events: readonly Event[],
  random: Random,
): TransitionResult<State, Event> {
  const { players, table, target } = state;
  const last = state.lastTaker ?? state.dealer;
  const piles = addToPile(state.piles, getTeam(players, last), table);
  const lastDeal = scoreDeal(piles, state.tablas);
  const scores = state.scores.map((score, team) => score + (lastDeal[team]?.total ?? 0));
  const all: Event[] = [...events];
  if (table.length > 0) all.push({ type: 'REST_TAKEN', playerId: last, cards: table });
  all.push({ type: 'DEAL_SCORED', teams: lastDeal });

  const best = Math.max(...scores);
  const hasWinner = scores.filter((score) => score === best).length === 1;
  const next: State = { ...state, table: [], piles, scores, lastDeal };
  if (best >= target && hasWinner) return accept({ ...next, isOver: true }, all);
  const dealer = getPlayerAfter(players, state.dealer);
  return accept(startDeal(next, dealer, random), [...all, { type: 'DEAL_STARTED', dealer }]);
}

/** Nobody gets the points for the most cards when two teams share them. */
function scoreDeal(piles: State['piles'], tablas: State['tablas']): TeamScore[] {
  const most = Math.max(...piles.map(({ length }) => length));
  const isShared = piles.filter(({ length }) => length === most).length > 1;
  return piles.map((pile, team) => {
    const cardPoints = pile.reduce((sum, card) => sum + getCardPoints(card), 0);
    const mostCards = pile.length === most && !isShared ? MOST_CARDS_POINTS : 0;
    const own = tablas[team] ?? 0;
    const total = cardPoints + mostCards + own;
    return { cards: pile.length, cardPoints, mostCards, tablas: own, total };
  });
}

function getPlayerView(state: State, playerId: PlayerId): View {
  const { players, target, deal, dealer, deck, hands, table, play, piles, tablas } = state;
  return {
    players,
    target,
    deal,
    dealer,
    activePlayer: getActivePlayers(state)[0] ?? null,
    deckCount: deck.length,
    hands: viewHands(hands, playerId),
    table,
    play,
    teams: getTeams(players).map((members, team) => ({
      players: members,
      score: state.scores[team] ?? 0,
      cards: piles[team]?.length ?? 0,
      tablas: tablas[team] ?? 0,
    })),
    lastDeal: state.lastDeal,
  };
}

/** Everybody sees the played cards, and the events say nothing about new hands. */
function getPlayerEvent(event: Event): Event {
  return event;
}

function getAvailableActions(
  { activePlayer, hands, table, play }: View,
  playerId: PlayerId,
): readonly Command[] {
  if (activePlayer !== playerId) return [];
  if (play?.status !== 'CHOOSING') {
    return (hands[playerId]?.cards ?? []).map((card) => ({ type: 'PLAY_CARD', card }));
  }
  const sets = findSets(table, play.card);
  return [...sets.map((cards): Command => ({ type: 'TAKE', cards })), { type: 'FINISH' }];
}

/** Partners have the same score, so they win together. */
function getGameResult({ isOver, players, scores }: State): GameResult | null {
  if (!isOver) return null;
  return resultFromScores(
    Object.fromEntries(
      players.map((playerId) => [playerId, scores[getTeam(players, playerId)] ?? 0]),
    ),
  );
}

export default defineGame({
  id: 'tablic',
  version: 1,
  players: { min: 2, max: 4 },
  optionsSchema,
  commandSchema,
  setup,
  getActivePlayers,
  transition,
  getPlayerView,
  getPlayerEvent,
  spectators: {
    getView: (state) => getPlayerView(state, SPECTATOR_ID),
    getEvent: getPlayerEvent,
  },
  getAvailableActions,
  getGameResult,
});
