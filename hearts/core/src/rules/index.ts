import {
  accept,
  addScore,
  createScores,
  dealCards,
  defineGame,
  finishPhaseFor,
  getPlayerAfter,
  isPhaseFinished,
  reject,
  removeCards,
  resultFromScores,
  startPhase,
  viewHands,
  z,
  SPECTATOR_ID,
  type CommandContext,
  type GameResult,
  type Hands,
  type HandView,
  type Phase,
  type PlayerId,
  type Random,
  type Scores,
  type SetupContext,
  type TransitionResult,
} from '@boardgame-studio/sdk';
import {
  createPlayingCards,
  rankOf,
  RANKS,
  suitOf,
  type PlayingCard,
} from '@boardgame-studio/plugin-playing-cards/core';
import { findProblem, getPoints, type PlayedCard } from './cards.js';

export type { PlayedCard } from './cards.js';

const HAND_SIZE = 13;
export const PASS_SIZE = 3;
const ALL_POINTS = 26;
/** How many seats to the left the cards go, round after round. 0 means that nobody passes. */
const PASS_OFFSETS = [1, 3, 2, 0] as const;

const optionsSchema = z.object({
  /** The match ends after a round in which a player reaches this many points. */
  target: z.int().min(1).max(1000).default(100).meta({ title: 'Points to end' }),
});
export type Options = z.infer<typeof optionsSchema>;

const card = z.enum(createPlayingCards());
const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('PASS_CARDS'), cards: z.array(card).length(PASS_SIZE) }),
  z.object({ type: z.literal('PLAY_CARD'), card }),
]);
export type Command = z.infer<typeof commandSchema>;

export type PhaseName = 'PASS' | 'PLAY';

export interface State {
  readonly players: readonly PlayerId[];
  readonly target: number;
  /** Starts at 1. */
  readonly round: number;
  readonly phase: Phase<PhaseName>;
  /** Always sorted. The cards that a player chose to pass stay here until everybody has chosen. */
  readonly hands: Hands<PlayingCard>;
  /** The cards that each player chose to pass in this round. */
  readonly passes: Hands<PlayingCard>;
  readonly trick: readonly PlayedCard[];
  /** It stays until the next trick is finished, also after a new deal. */
  readonly lastTrick: FinishedTrick | null;
  readonly lastRound: FinishedRound | null;
  readonly heartsBroken: boolean;
  /** The cards that each player took in this round. */
  readonly taken: Hands<PlayingCard>;
  readonly scores: Scores;
}

export interface FinishedTrick {
  readonly cards: readonly PlayedCard[];
  readonly winner: PlayerId;
}

export interface FinishedRound {
  /** What each player got for the round. */
  readonly points: Scores;
  /** The player who took all points, if anybody did. */
  readonly moonShooter: PlayerId | null;
}

export type Event =
  | { readonly type: 'PASS_CHOSEN'; readonly playerId: PlayerId }
  | {
      readonly type: 'CARDS_PASSED';
      readonly from: PlayerId;
      readonly to: PlayerId;
      readonly count: number;
      /** `null` for the players who neither gave nor received the cards. */
      readonly cards: readonly PlayingCard[] | null;
    }
  | { readonly type: 'CARD_PLAYED'; readonly playerId: PlayerId; readonly card: PlayingCard }
  | { readonly type: 'TRICK_TAKEN'; readonly playerId: PlayerId; readonly points: number }
  | (FinishedRound & { readonly type: 'ROUND_SCORED' })
  | { readonly type: 'ROUND_STARTED'; readonly round: number };

export interface View {
  readonly players: readonly PlayerId[];
  readonly target: number;
  readonly round: number;
  readonly phase: PhaseName;
  readonly activePlayers: readonly PlayerId[];
  readonly hands: Readonly<Record<PlayerId, HandView<PlayingCard>>>;
  /**
   * Who receives the player's cards in this round, and the cards if they are chosen. It is `null` in
   * a round without passing, and for people who watch.
   */
  readonly passing: {
    readonly to: PlayerId;
    readonly cards: readonly PlayingCard[] | null;
  } | null;
  /** The cards that the player received in this round. */
  readonly received: {
    readonly from: PlayerId;
    readonly cards: readonly PlayingCard[];
  } | null;
  readonly trick: readonly PlayedCard[];
  readonly lastTrick: FinishedTrick | null;
  readonly lastRound: FinishedRound | null;
  readonly heartsBroken: boolean;
  /** The points that each player took in this round so far. */
  readonly roundPoints: Scores;
  readonly scores: Scores;
}

function setup({ players, options, random }: SetupContext<Options>): State {
  return startRound(
    {
      players,
      target: options.target,
      scores: createScores(players),
      round: 1,
      lastTrick: null,
      lastRound: null,
    },
    random,
  );
}

function startRound(
  match: Pick<State, 'players' | 'target' | 'scores' | 'round' | 'lastTrick' | 'lastRound'>,
  random: Random,
): State {
  const { players, round } = match;
  const dealt = dealCards(random.shuffle(createPlayingCards()), players, HAND_SIZE).hands;
  const hands = mapHands(dealt, sortCards);
  return {
    ...match,
    phase: getPassOffset(round) === 0 ? startPlaying(hands) : startPhase('PASS', players),
    hands,
    passes: {},
    trick: [],
    heartsBroken: false,
    taken: mapHands(hands, () => []),
  };
}

function startPlaying(hands: Hands<PlayingCard>): Phase<PhaseName> {
  const leaders = Object.keys(hands).filter((playerId) => hands[playerId]?.includes('2C'));
  return startPhase('PLAY', leaders);
}

function getActivePlayers(state: State): readonly PlayerId[] {
  return getGameResult(state) === null ? state.phase.waitingFor : [];
}

function transition(
  state: State,
  command: Command,
  { playerId, random }: CommandContext,
): TransitionResult<State, Event> {
  if (command.type === 'PASS_CARDS') return passCards(state, command.cards, playerId);
  return playCard(state, command.card, playerId, random);
}

function passCards(
  state: State,
  cards: readonly PlayingCard[],
  playerId: PlayerId,
): TransitionResult<State, Event> {
  if (state.phase.name !== 'PASS') return reject('WRONG_PHASE', 'You cannot pass cards now.');
  if (!removeCards(state.hands[playerId] ?? [], cards)) {
    return reject('NOT_IN_HAND', 'Choose three different cards from your hand.');
  }

  const passes = { ...state.passes, [playerId]: sortCards(cards) };
  const phase = finishPhaseFor(state.phase, playerId);
  const events: Event[] = [{ type: 'PASS_CHOSEN', playerId }];
  if (!isPhaseFinished(phase)) return accept({ ...state, phase, passes }, events);

  // Everybody has chosen, so all cards change hands at the same moment.
  const { players, round } = state;
  const hands = mapHands(state.hands, (hand, owner) => {
    const kept = removeCards(hand, passes[owner] ?? []) ?? [];
    return sortCards([...kept, ...(passes[getPassSource(players, round, owner)] ?? [])]);
  });
  for (const from of players) {
    const passed = passes[from] ?? [];
    const to = getPassTarget(players, round, from);
    events.push({ type: 'CARDS_PASSED', from, to, count: passed.length, cards: passed });
  }
  return accept({ ...state, hands, passes, phase: startPlaying(hands) }, events);
}

function playCard(
  state: State,
  played: PlayingCard,
  playerId: PlayerId,
  random: Random,
): TransitionResult<State, Event> {
  if (state.phase.name !== 'PLAY')
    return reject('WRONG_PHASE', 'Choose three cards to pass first.');
  const { players, heartsBroken } = state;
  const hand = state.hands[playerId] ?? [];
  const remaining = removeCards(hand, [played]);
  if (!remaining) return reject('NOT_IN_HAND', 'You do not have this card.');
  const problem = findProblem(played, { hand, trick: state.trick, heartsBroken });
  if (problem) return reject(problem.code, problem.message);

  const trick = [...state.trick, { playerId, card: played }];
  const next: State = {
    ...state,
    hands: { ...state.hands, [playerId]: remaining },
    trick,
    heartsBroken: heartsBroken || suitOf(played) === 'H',
  };
  const events: Event[] = [{ type: 'CARD_PLAYED', playerId, card: played }];
  if (trick.length < players.length) {
    const phase = startPhase('PLAY', [getPlayerAfter(players, playerId)]);
    return accept({ ...next, phase }, events);
  }

  const winner = getTrickWinner(trick);
  const cards = trick.map((entry) => entry.card);
  const taken = { ...state.taken, [winner]: [...(state.taken[winner] ?? []), ...cards] };
  const points = getPoints(cards);
  events.push({ type: 'TRICK_TAKEN', playerId: winner, points });
  const afterTrick: State = {
    ...next,
    phase: startPhase('PLAY', [winner]),
    trick: [],
    lastTrick: { cards: trick, winner },
    taken,
  };
  return remaining.length > 0
    ? accept(afterTrick, events)
    : finishRound(afterTrick, events, random);
}

function finishRound(
  state: State,
  events: readonly Event[],
  random: Random,
): TransitionResult<State, Event> {
  const { players } = state;
  const collected = getRoundPoints(state);
  const moonShooter = players.find((playerId) => collected[playerId] === ALL_POINTS) ?? null;
  const points: Scores = moonShooter
    ? Object.fromEntries(
        players.map((playerId) => [playerId, playerId === moonShooter ? 0 : ALL_POINTS]),
      )
    : collected;
  const scores = players.reduce(
    (total, playerId) => addScore(total, playerId, points[playerId] ?? 0),
    state.scores,
  );
  const lastRound: FinishedRound = { points, moonShooter };
  const scored: Event = { type: 'ROUND_SCORED', ...lastRound };
  const finished: State = { ...state, scores, lastRound };
  if (getGameResult(finished)) return accept(finished, [...events, scored]);

  const { target, lastTrick } = finished;
  const round = state.round + 1;
  return accept(startRound({ players, target, scores, round, lastTrick, lastRound }, random), [
    ...events,
    scored,
    { type: 'ROUND_STARTED', round },
  ]);
}

/** What everybody sees: the table without the cards in the hands, and without who passed what. */
function getPublicView(state: State): View {
  const { players, target, round, phase, trick, lastTrick, heartsBroken, scores } = state;
  return {
    players,
    target,
    round,
    phase: phase.name,
    activePlayers: getActivePlayers(state),
    hands: viewHands(state.hands, SPECTATOR_ID),
    passing: null,
    received: null,
    trick,
    lastTrick,
    lastRound: state.lastRound,
    heartsBroken,
    roundPoints: getRoundPoints(state),
    scores,
  };
}

function getPlayerView(state: State, playerId: PlayerId): View {
  const { players, round, phase, passes } = state;
  const from = getPassSource(players, round, playerId);
  const received = passes[from];
  return {
    ...getPublicView(state),
    hands: viewHands(state.hands, playerId),
    passing:
      getPassOffset(round) === 0
        ? null
        : { to: getPassTarget(players, round, playerId), cards: passes[playerId] ?? null },
    // Nobody may see the cards before everybody has chosen.
    received: phase.name === 'PLAY' && received ? { from, cards: received } : null,
  };
}

function getPlayerEvent(event: Event, playerId: PlayerId): Event {
  if (event.type !== 'CARDS_PASSED') return event;
  return event.from === playerId || event.to === playerId ? event : { ...event, cards: null };
}

function getAvailableActions(view: View, playerId: PlayerId): readonly Command[] {
  if (!view.activePlayers.includes(playerId)) return [];
  const hand = view.hands[playerId]?.cards ?? [];
  if (view.phase === 'PASS') {
    return chooseThree(hand).map((cards) => ({ type: 'PASS_CARDS', cards }));
  }
  const { trick, heartsBroken } = view;
  return hand
    .filter((own) => findProblem(own, { hand, trick, heartsBroken }) === null)
    .map((own) => ({ type: 'PLAY_CARD', card: own }));
}

function getGameResult({ phase, trick, hands, scores, target }: State): GameResult | null {
  const isRoundOver = trick.length === 0 && Object.values(hands).every((hand) => hand.length === 0);
  if (phase.name !== 'PLAY' || !isRoundOver) return null;
  const isOver = Object.values(scores).some((score) => score >= target);
  return isOver ? resultFromScores(scores, 'lowest') : null;
}

function getRoundPoints({ taken }: State): Scores {
  return Object.fromEntries(
    Object.entries(taken).map(([playerId, cards]) => [playerId, getPoints(cards)]),
  );
}

function getTrickWinner(trick: readonly PlayedCard[]): PlayerId {
  const [lead] = trick;
  if (!lead) throw new Error('A trick needs at least one card.');
  const strength = ({ card: played }: PlayedCard) =>
    suitOf(played) === suitOf(lead.card) ? RANKS.indexOf(rankOf(played)) : -1;
  return trick.reduce((best, entry) => (strength(entry) > strength(best) ? entry : best)).playerId;
}

function getPassOffset(round: number): number {
  return PASS_OFFSETS[(round - 1) % PASS_OFFSETS.length] ?? 0;
}

function getPassTarget(players: readonly PlayerId[], round: number, from: PlayerId): PlayerId {
  return getPlayerAfter(players, from, getPassOffset(round));
}

function getPassSource(players: readonly PlayerId[], round: number, to: PlayerId): PlayerId {
  return getPlayerAfter(players, to, -getPassOffset(round));
}

const ORDER = createPlayingCards();

function sortCards(cards: readonly PlayingCard[]): readonly PlayingCard[] {
  return [...cards].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
}

function mapHands(
  hands: Hands<PlayingCard>,
  change: (cards: readonly PlayingCard[], playerId: PlayerId) => readonly PlayingCard[],
): Hands<PlayingCard> {
  return Object.fromEntries(
    Object.entries(hands).map(([playerId, cards]) => [playerId, change(cards, playerId)]),
  );
}

/** Returns every way to choose three cards. The cards stay in order. */
function chooseThree(hand: readonly PlayingCard[]): PlayingCard[][] {
  return hand.flatMap((first, a) =>
    hand
      .slice(a + 1)
      .flatMap((second, b) => hand.slice(a + b + 2).map((third) => [first, second, third])),
  );
}

export default defineGame({
  id: 'hearts',
  version: 1,
  players: { min: 4, max: 4 },
  optionsSchema,
  commandSchema,
  setup,
  getActivePlayers,
  transition,
  getPlayerView,
  getPlayerEvent,
  spectators: {
    getView: getPublicView,
    getEvent: (event) => getPlayerEvent(event, SPECTATOR_ID),
  },
  getAvailableActions,
  getGameResult,
});
