import {
  accept,
  defineGame,
  getPlayerAfter,
  noOptions,
  reject,
  z,
  SPECTATOR_ID,
  type CommandContext,
  type GameResult,
  type PlayerId,
  type Random,
  type SetupContext,
  type TransitionResult,
} from '@boardgame-studio/sdk';
import { findLines, isLine, SPIRAL, type Board } from './board.js';
import {
  CARDS,
  COLORS,
  GEMS,
  getCard,
  getRoyal,
  LEVELS,
  ROYALS,
  TOKEN_COUNTS,
  TOKENS,
  type CardId,
  type Color,
  type Gem,
  type JewelCard,
  type Level,
  type RoyalId,
  type Token,
} from './cards.js';

export * from './board.js';
export * from './cards.js';

export const PRIVILEGES = 3;
export const MAX_TOKENS = 10;
export const MAX_RESERVED = 3;
/** How many cards of each level lie open. */
export const PYRAMID: Readonly<Record<Level, number>> = { 1: 5, 2: 4, 3: 3 };
/** A player takes a royal card on reaching each of these numbers of crowns. */
export const ROYAL_CROWNS = [3, 6] as const;
export const GOALS = { points: 20, crowns: 10, color: 10 } as const;

const tokenSchema = z.enum(TOKENS);
const colorSchema = z.enum(COLORS);
const gemSchema = z.enum(['white', 'blue', 'green', 'red', 'black', 'pearl']);
const cardSchema = z.enum(CARDS.map(({ id }) => id) as [CardId, ...CardId[]]);
const spaceSchema = z.int().min(0).max(24);
const levelSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

const commandSchema = z.discriminatedUnion('type', [
  /** Before anything else: a privilege takes one gem or pearl from the board. */
  z.object({ type: z.literal('USE_PRIVILEGE'), space: spaceSchema }),
  /** Puts the bag on the board. The other player gets a privilege. */
  z.object({ type: z.literal('REFILL') }),
  /** Takes 1 to 3 tokens in a line. The spaces are sorted. */
  z.object({ type: z.literal('TAKE'), spaces: z.array(spaceSchema).min(1).max(3) }),
  /** Takes a gold token, and an open card. */
  z.object({ type: z.literal('RESERVE'), gold: spaceSchema, card: cardSchema }),
  /** Takes a gold token, and the top card of a deck. */
  z.object({ type: z.literal('RESERVE_FROM_DECK'), gold: spaceSchema, level: levelSchema }),
  /** A joker needs the color of another card of the player. */
  z.object({ type: z.literal('BUY'), card: cardSchema, color: colorSchema.optional() }),
  /** After a card with the ability `token`. */
  z.object({ type: z.literal('TAKE_TOKEN'), space: spaceSchema }),
  /** After a card with the ability `steal`. */
  z.object({ type: z.literal('STEAL'), token: gemSchema }),
  z.object({ type: z.literal('CHOOSE_ROYAL'), royal: z.enum(ROYALS.map(({ id }) => id)) }),
  /** A player with more than 10 tokens returns one to the bag. */
  z.object({ type: z.literal('DISCARD'), token: tokenSchema }),
  /** Only when the player can do nothing else, not even refill the board. */
  z.object({ type: z.literal('PASS') }),
]);
export type Command = z.infer<typeof commandSchema>;

export type Tokens = Readonly<Record<Token, number>>;

/** A card that a player has bought. A joker has the color that the player chose for it. */
export interface Owned {
  readonly id: CardId;
  readonly color: Color | null;
}

export interface Reserved {
  readonly id: CardId;
  /** A card from the open cards. The other player does not see cards from a deck. */
  readonly isPublic: boolean;
}

export interface Seat {
  readonly tokens: Tokens;
  readonly cards: readonly Owned[];
  readonly reserved: readonly Reserved[];
  readonly royals: readonly RoyalId[];
  readonly privileges: number;
}

/** Something that the player must still do in this turn. */
export type Step =
  | { readonly type: 'TAKE_TOKEN'; readonly color: Color }
  | { readonly type: 'STEAL' }
  | { readonly type: 'CHOOSE_ROYAL' }
  | { readonly type: 'DISCARD' };

/**
 * - `START`: the player can use privileges, refill the board, and must do a main action.
 * - `REFILLED`: after a refill, only the main action is left.
 * - `AFTER`: after the main action, the player finishes the steps.
 */
export type Stage = 'START' | 'REFILLED' | 'AFTER';

/** The main action of the last turn, to tell the other player. */
export type LastAction =
  | { readonly type: 'TAKE'; readonly playerId: PlayerId; readonly tokens: readonly Token[] }
  | {
      readonly type: 'RESERVE';
      readonly playerId: PlayerId;
      /** `null` for the other player when the card came from a deck. */
      readonly card: CardId | null;
      readonly level: Level;
    }
  | { readonly type: 'BUY'; readonly playerId: PlayerId; readonly card: CardId }
  | { readonly type: 'PASS'; readonly playerId: PlayerId };

export type WinReason = 'points' | 'crowns' | 'color';

export interface State {
  readonly players: readonly PlayerId[];
  readonly current: PlayerId;
  readonly board: Board;
  /** The order in the bag does not matter: a refill shuffles it. */
  readonly bag: Tokens;
  /** By level, the top card first. */
  readonly decks: Readonly<Record<Level, readonly CardId[]>>;
  /** The open cards by level. A place stays empty when the deck is empty. */
  readonly pyramid: Readonly<Record<Level, readonly (CardId | null)[]>>;
  readonly royals: readonly RoyalId[];
  /** The privileges that nobody has. */
  readonly privileges: number;
  readonly seats: Readonly<Record<PlayerId, Seat>>;
  readonly stage: Stage;
  readonly steps: readonly Step[];
  readonly extraTurn: boolean;
  readonly lastAction: LastAction | null;
  readonly winner: { readonly playerId: PlayerId; readonly reason: WinReason } | null;
}

export type Event =
  | {
      readonly type: 'PRIVILEGE_USED';
      readonly playerId: PlayerId;
      readonly space: number;
      readonly token: Token;
    }
  | { readonly type: 'BOARD_REFILLED'; readonly playerId: PlayerId; readonly spaces: number[] }
  /** `from` is the other player when no privilege was left. */
  | {
      readonly type: 'PRIVILEGE_GIVEN';
      readonly playerId: PlayerId;
      readonly from: PlayerId | null;
    }
  | {
      readonly type: 'TOKENS_TAKEN';
      readonly playerId: PlayerId;
      readonly spaces: readonly number[];
      readonly tokens: readonly Token[];
    }
  | {
      readonly type: 'CARD_RESERVED';
      readonly playerId: PlayerId;
      /** `null` for the other player when the card came from a deck. */
      readonly card: CardId | null;
      readonly level: Level;
      readonly gold: number;
    }
  | {
      readonly type: 'CARD_BOUGHT';
      readonly playerId: PlayerId;
      readonly card: CardId;
      readonly paid: Partial<Tokens>;
    }
  | {
      readonly type: 'TOKEN_STOLEN';
      readonly playerId: PlayerId;
      readonly from: PlayerId;
      readonly token: Gem;
    }
  | { readonly type: 'ROYAL_TAKEN'; readonly playerId: PlayerId; readonly royal: RoyalId }
  | { readonly type: 'TOKEN_RETURNED'; readonly playerId: PlayerId; readonly token: Token }
  | { readonly type: 'EXTRA_TURN'; readonly playerId: PlayerId }
  | { readonly type: 'GAME_WON'; readonly playerId: PlayerId; readonly reason: WinReason };

export interface ReservedView {
  /** `null` when the other player reserved it from a deck. */
  readonly id: CardId | null;
  readonly level: Level;
  readonly isPublic: boolean;
}

export interface SeatView {
  readonly tokens: Tokens;
  readonly tokenCount: number;
  readonly cards: readonly Owned[];
  readonly reserved: readonly ReservedView[];
  readonly royals: readonly RoyalId[];
  readonly privileges: number;
  readonly points: number;
  readonly crowns: number;
  readonly bonuses: Readonly<Record<Color, number>>;
  /** The points of the cards of each color. Jokers count for their color. */
  readonly colorPoints: Readonly<Record<Color, number>>;
}

export interface View {
  readonly players: readonly PlayerId[];
  readonly activePlayer: PlayerId | null;
  readonly board: Board;
  readonly bagCount: number;
  readonly deckCounts: Readonly<Record<Level, number>>;
  readonly pyramid: State['pyramid'];
  readonly royals: readonly RoyalId[];
  readonly privileges: number;
  readonly seats: Readonly<Record<PlayerId, SeatView>>;
  readonly stage: Stage;
  /** What the active player must do now, after the main action. */
  readonly step: Step | null;
  readonly extraTurn: boolean;
  readonly lastAction: LastAction | null;
  readonly winner: State['winner'];
}

const NO_TOKENS: Tokens = { white: 0, blue: 0, green: 0, red: 0, black: 0, pearl: 0, gold: 0 };

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
export const countTokens = (tokens: Tokens) => sum(TOKENS.map((token) => tokens[token]));
const add = (tokens: Tokens, token: Token, amount = 1): Tokens => ({
  ...tokens,
  [token]: tokens[token] + amount,
});
const otherOf = ({ players }: Pick<State, 'players'>, playerId: PlayerId) =>
  getPlayerAfter(players, playerId);

function getSeat(state: Pick<State, 'seats'>, playerId: PlayerId): Seat {
  const seat = state.seats[playerId];
  if (!seat) throw new Error(`"${playerId}" does not play.`);
  return seat;
}

const withSeat = (state: State, playerId: PlayerId, change: (seat: Seat) => Seat): State => ({
  ...state,
  seats: { ...state.seats, [playerId]: change(getSeat(state, playerId)) },
});

/** The bonuses of each color, from bought cards. */
export function getBonuses(cards: readonly Owned[]): Record<Color, number> {
  const bonuses: Record<Color, number> = { white: 0, blue: 0, green: 0, red: 0, black: 0 };
  for (const { id, color } of cards) if (color) bonuses[color] += getCard(id).bonus;
  return bonuses;
}

export function getColorPoints(cards: readonly Owned[]): Record<Color, number> {
  const points: Record<Color, number> = { white: 0, blue: 0, green: 0, red: 0, black: 0 };
  for (const { id, color } of cards) if (color) points[color] += getCard(id).points;
  return points;
}

export const getCrowns = ({ cards }: Pick<Seat, 'cards'>) =>
  sum(cards.map(({ id }) => getCard(id).crowns));

export const getPoints = ({ cards, royals }: Pick<Seat, 'cards' | 'royals'>) =>
  sum(cards.map(({ id }) => getCard(id).points)) + sum(royals.map((id) => getRoyal(id).points));

/**
 * Returns the tokens that pay for a card, or `null` when the player cannot pay. Bonuses lower the
 * cost, then the player pays with gems and pearls, and gold pays for the rest.
 */
export function getPayment(
  card: JewelCard,
  { tokens, cards }: Pick<Seat, 'tokens' | 'cards'>,
): Partial<Tokens> | null {
  const bonuses = getBonuses(cards);
  const paid: Partial<Record<Token, number>> = {};
  let gold = 0;
  for (const gem of GEMS) {
    const bonus = gem === 'pearl' ? 0 : bonuses[gem];
    const need = Math.max(0, (card.cost[gem] ?? 0) - bonus);
    const own = Math.min(need, tokens[gem]);
    if (own > 0) paid[gem] = own;
    gold += need - own;
  }
  if (gold > tokens.gold) return null;
  if (gold > 0) paid.gold = gold;
  return paid;
}

/** The colors that a joker can join: those of cards with a bonus. */
export function getJokerColors(cards: readonly Owned[]): Color[] {
  const bonuses = getBonuses(cards);
  return COLORS.filter((color) => bonuses[color] > 0);
}

function createBag(): Tokens {
  return { ...TOKEN_COUNTS };
}

/** Takes all tokens from the bag in a random order, and puts them on the empty spaces. */
function refill(board: Board, bag: Tokens, random: Random) {
  const tokens = random.shuffle(TOKENS.flatMap((token) => Array<Token>(bag[token]).fill(token)));
  const next = [...board];
  const spaces: number[] = [];
  for (const space of SPIRAL) {
    if (next[space] !== null) continue;
    const token = tokens[spaces.length];
    if (token === undefined) break;
    next[space] = token;
    spaces.push(space);
  }
  return { board: next, bag: NO_TOKENS, spaces };
}

function setup({ players, random }: SetupContext<unknown>): State {
  const first = random.pick(players);
  const { board } = refill(Array<Token | null>(25).fill(null), createBag(), random);
  const decks = Object.fromEntries(
    LEVELS.map((level) => [
      level,
      random.shuffle(CARDS.filter((card) => card.level === level).map(({ id }) => id)),
    ]),
  ) as Record<Level, CardId[]>;
  const pyramid = Object.fromEntries(
    LEVELS.map((level) => [level, decks[level].splice(0, PYRAMID[level])]),
  ) as Record<Level, CardId[]>;
  const seats = Object.fromEntries(
    players.map((playerId) => [
      playerId,
      {
        tokens: NO_TOKENS,
        cards: [],
        reserved: [],
        royals: [],
        // The second player starts with a privilege.
        privileges: playerId === first ? 0 : 1,
      } satisfies Seat,
    ]),
  );
  return {
    players,
    current: first,
    board,
    bag: NO_TOKENS,
    decks,
    pyramid,
    royals: ROYALS.map(({ id }) => id),
    privileges: PRIVILEGES - 1,
    seats,
    stage: 'START',
    steps: [],
    extraTurn: false,
    lastAction: null,
    winner: null,
  };
}

const getActivePlayers = ({ winner, current }: State): readonly PlayerId[] =>
  winner ? [] : [current];

/** A player takes a privilege from the supply, or else from the other player. */
function givePrivilege(state: State, playerId: PlayerId): { state: State; events: Event[] } {
  if (state.privileges > 0) {
    const next = withSeat({ ...state, privileges: state.privileges - 1 }, playerId, (seat) => ({
      ...seat,
      privileges: seat.privileges + 1,
    }));
    return { state: next, events: [{ type: 'PRIVILEGE_GIVEN', playerId, from: null }] };
  }
  const other = otherOf(state, playerId);
  if (getSeat(state, other).privileges === 0) return { state, events: [] };
  const taken = withSeat(state, other, (seat) => ({ ...seat, privileges: seat.privileges - 1 }));
  return {
    state: withSeat(taken, playerId, (seat) => ({ ...seat, privileges: seat.privileges + 1 })),
    events: [{ type: 'PRIVILEGE_GIVEN', playerId, from: other }],
  };
}

const openCards = ({ pyramid }: Pick<State, 'pyramid'>): CardId[] =>
  LEVELS.flatMap((level) => pyramid[level].filter((id): id is CardId => id !== null));

/** The cards that a player can buy, with the colors that a joker can take. */
function listPurchases(state: State, playerId: PlayerId): Command[] {
  const seat = getSeat(state, playerId);
  const ids = [...openCards(state), ...seat.reserved.map(({ id }) => id)];
  return ids.flatMap((id): Command[] => {
    const card = getCard(id);
    if (!getPayment(card, seat)) return [];
    if (card.color !== 'joker') return [{ type: 'BUY', card: id }];
    return getJokerColors(seat.cards).map((color) => ({ type: 'BUY', card: id, color }));
  });
}

function listReserves(state: State, playerId: PlayerId): Command[] {
  if (getSeat(state, playerId).reserved.length >= MAX_RESERVED) return [];
  const golds = state.board.flatMap((token, space) => (token === 'gold' ? [space] : []));
  return golds.flatMap((gold): Command[] => [
    ...openCards(state).map((card): Command => ({ type: 'RESERVE', gold, card })),
    ...LEVELS.filter((level) => state.decks[level].length > 0).map((level): Command => ({
      type: 'RESERVE_FROM_DECK',
      gold,
      level,
    })),
  ]);
}

function listMainActions(state: State, playerId: PlayerId): Command[] {
  return [
    ...findLines(state.board).map((spaces): Command => ({ type: 'TAKE', spaces })),
    ...listReserves(state, playerId),
    ...listPurchases(state, playerId),
  ];
}

const bagCount = (state: Pick<State, 'bag'>) => countTokens(state.bag);

/** Lists every legal command. The view of the player has everything that this needs. */
function listCommands(state: State, playerId: PlayerId): Command[] {
  if (state.winner || state.current !== playerId) return [];
  const seat = getSeat(state, playerId);
  const [step] = state.steps;
  if (step) {
    switch (step.type) {
      case 'TAKE_TOKEN':
        return state.board.flatMap((token, space): Command[] =>
          token === step.color ? [{ type: 'TAKE_TOKEN', space }] : [],
        );
      case 'STEAL': {
        const { tokens } = getSeat(state, otherOf(state, playerId));
        return GEMS.filter((gem) => tokens[gem] > 0).map((token) => ({ type: 'STEAL', token }));
      }
      case 'CHOOSE_ROYAL':
        return state.royals.map((royal) => ({ type: 'CHOOSE_ROYAL', royal }));
      case 'DISCARD':
        return TOKENS.filter((token) => seat.tokens[token] > 0).map((token) => ({
          type: 'DISCARD',
          token,
        }));
    }
  }
  const main = listMainActions(state, playerId);
  const privileges: Command[] =
    state.stage === 'START' && seat.privileges > 0
      ? state.board.flatMap((token, space): Command[] =>
          token !== null && token !== 'gold' ? [{ type: 'USE_PRIVILEGE', space }] : [],
        )
      : [];
  const canRefill = state.stage === 'START' && bagCount(state) > 0;
  const others: Command[] = [...privileges, ...(canRefill ? [{ type: 'REFILL' } as const] : [])];
  // Without a main action, the player must refill first, and passes only when that is not possible.
  if (main.length === 0) return canRefill ? [{ type: 'REFILL' }] : [{ type: 'PASS' }];
  return [...others, ...main];
}

const sameCommand = (a: Command, b: Command) => JSON.stringify(a) === JSON.stringify(b);

function transition(
  state: State,
  command: Command,
  { playerId, random }: CommandContext,
): TransitionResult<State, Event> {
  if (state.winner) return reject('MATCH_OVER', 'The match is over.');
  if (state.current !== playerId) return reject('NOT_YOUR_TURN', 'Wait for your turn.');
  const legal = listCommands(state, playerId);
  if (!legal.some((option) => sameCommand(option, command))) {
    return reject('NOT_ALLOWED', describeRefusal(state, command));
  }
  switch (command.type) {
    case 'USE_PRIVILEGE': {
      const token = state.board[command.space] ?? 'gold';
      const next = withSeat(takeFromBoard(state, playerId, [command.space]), playerId, (seat) => ({
        ...seat,
        privileges: seat.privileges - 1,
      }));
      return accept({ ...next, privileges: next.privileges + 1 }, [
        { type: 'PRIVILEGE_USED', playerId, space: command.space, token },
      ]);
    }
    case 'REFILL': {
      const { board, bag, spaces } = refill(state.board, state.bag, random);
      const given = givePrivilege(
        { ...state, board, bag, stage: 'REFILLED' },
        otherOf(state, playerId),
      );
      return accept(given.state, [{ type: 'BOARD_REFILLED', playerId, spaces }, ...given.events]);
    }
    case 'TAKE':
      return takeTokens(state, playerId, command.spaces);
    case 'RESERVE':
    case 'RESERVE_FROM_DECK':
      return reserve(state, playerId, command);
    case 'BUY':
      return buy(state, playerId, command.card, command.color ?? null);
    case 'TAKE_TOKEN': {
      const token = state.board[command.space] ?? 'gold';
      const next = takeFromBoard(state, playerId, [command.space]);
      return proceed({ ...next, steps: next.steps.slice(1) }, [
        { type: 'TOKENS_TAKEN', playerId, spaces: [command.space], tokens: [token] },
      ]);
    }
    case 'STEAL': {
      const from = otherOf(state, playerId);
      const { token } = command;
      const taken = withSeat(state, from, (seat) => ({
        ...seat,
        tokens: add(seat.tokens, token, -1),
      }));
      const next = withSeat(taken, playerId, (seat) => ({
        ...seat,
        tokens: add(seat.tokens, token),
      }));
      return proceed({ ...next, steps: next.steps.slice(1) }, [
        { type: 'TOKEN_STOLEN', playerId, from, token },
      ]);
    }
    case 'CHOOSE_ROYAL':
      return chooseRoyal(state, playerId, command.royal);
    case 'DISCARD': {
      const next = withSeat(state, playerId, (seat) => ({
        ...seat,
        tokens: add(seat.tokens, command.token, -1),
      }));
      return proceed({ ...next, bag: add(next.bag, command.token), steps: next.steps.slice(1) }, [
        { type: 'TOKEN_RETURNED', playerId, token: command.token },
      ]);
    }
    case 'PASS':
      return proceed({ ...state, stage: 'AFTER', lastAction: { type: 'PASS', playerId } }, []);
  }
}

/** Explains why a command is not allowed now. */
function describeRefusal(state: State, command: Command): string {
  const [step] = state.steps;
  if (step) {
    const tasks: Record<Step['type'], string> = {
      TAKE_TOKEN: `Take a ${step.type === 'TAKE_TOKEN' ? step.color : ''} token from the board.`,
      STEAL: 'Take a gem or a pearl from the other player.',
      CHOOSE_ROYAL: 'Choose a royal card.',
      DISCARD: `Return tokens to the bag until you have ${MAX_TOKENS}.`,
    };
    return tasks[step.type];
  }
  switch (command.type) {
    case 'USE_PRIVILEGE':
      return 'Use a privilege before anything else, on a gem or a pearl.';
    case 'REFILL':
      return 'You can refill the board once, before your main action, when the bag is not empty.';
    case 'TAKE':
      return 'Take 1 to 3 gems or pearls in one line, without gaps and without gold.';
    case 'RESERVE':
    case 'RESERVE_FROM_DECK':
      return `Reserve with a gold token from the board. You can hold ${MAX_RESERVED} reserved cards.`;
    case 'BUY':
      return 'You cannot pay for this card. A joker also needs a card with a bonus.';
    case 'PASS':
      return 'You can pass only when you can do nothing else.';
    default:
      return 'This is not possible now.';
  }
}

function takeFromBoard(state: State, playerId: PlayerId, spaces: readonly number[]): State {
  const board = [...state.board];
  let next = state;
  for (const space of spaces) {
    const token = board[space];
    if (!token) continue;
    board[space] = null;
    next = withSeat(next, playerId, (seat) => ({ ...seat, tokens: add(seat.tokens, token) }));
  }
  return { ...next, board };
}

function takeTokens(
  state: State,
  playerId: PlayerId,
  spaces: readonly number[],
): TransitionResult<State, Event> {
  if (!isLine(state.board, spaces))
    return reject('NOT_A_LINE', describeRefusal(state, { type: 'TAKE', spaces: [...spaces] }));
  const tokens = spaces.map((space) => state.board[space] ?? 'gold');
  let next: State = {
    ...takeFromBoard(state, playerId, spaces),
    stage: 'AFTER',
    lastAction: { type: 'TAKE', playerId, tokens },
  };
  const events: Event[] = [{ type: 'TOKENS_TAKEN', playerId, spaces, tokens }];
  // Three of a color, or both pearls, give the other player a privilege.
  const isSame = tokens.length === 3 && tokens.every((token) => token === tokens[0]);
  const pearls = tokens.filter((token) => token === 'pearl').length;
  if (isSame || pearls === 2) {
    const given = givePrivilege(next, otherOf(state, playerId));
    next = given.state;
    events.push(...given.events);
  }
  return proceed(next, events);
}

/** Takes an open card, and puts the top card of its deck in its place. */
function takeOpenCard(state: State, id: CardId): State {
  const { level } = getCard(id);
  const [top = null, ...rest] = state.decks[level];
  return {
    ...state,
    decks: { ...state.decks, [level]: top === null ? [] : rest },
    pyramid: {
      ...state.pyramid,
      [level]: state.pyramid[level].map((open) => (open === id ? top : open)),
    },
  };
}

function reserve(
  state: State,
  playerId: PlayerId,
  command: Extract<Command, { type: 'RESERVE' | 'RESERVE_FROM_DECK' }>,
): TransitionResult<State, Event> {
  const { gold } = command;
  let next = takeFromBoard(state, playerId, [gold]);
  let reserved: Reserved;
  if (command.type === 'RESERVE') {
    next = takeOpenCard(next, command.card);
    reserved = { id: command.card, isPublic: true };
  } else {
    const [top, ...rest] = next.decks[command.level];
    if (!top) return reject('EMPTY_DECK', 'This deck is empty.');
    next = { ...next, decks: { ...next.decks, [command.level]: rest } };
    reserved = { id: top, isPublic: false };
  }
  const { level } = getCard(reserved.id);
  next = withSeat(next, playerId, (seat) => ({ ...seat, reserved: [...seat.reserved, reserved] }));
  return proceed(
    {
      ...next,
      stage: 'AFTER',
      lastAction: { type: 'RESERVE', playerId, card: reserved.id, level },
    },
    [{ type: 'CARD_RESERVED', playerId, card: reserved.id, level, gold }],
  );
}

function buy(
  state: State,
  playerId: PlayerId,
  id: CardId,
  color: Color | null,
): TransitionResult<State, Event> {
  const seat = getSeat(state, playerId);
  const card = getCard(id);
  const paid = getPayment(card, seat);
  if (!paid) return reject('CANNOT_PAY', describeRefusal(state, { type: 'BUY', card: id }));
  const isReserved = seat.reserved.some((reserved) => reserved.id === id);
  let next = isReserved ? state : takeOpenCard(state, id);
  let bag = next.bag;
  let tokens = seat.tokens;
  for (const token of TOKENS) {
    const amount = paid[token] ?? 0;
    tokens = add(tokens, token, -amount);
    bag = add(bag, token, amount);
  }
  const owned: Owned = { id, color: card.color === 'joker' ? color : card.color };
  next = withSeat({ ...next, bag }, playerId, (current) => ({
    ...current,
    tokens,
    cards: [...current.cards, owned],
    reserved: current.reserved.filter((reserved) => reserved.id !== id),
  }));
  next = { ...next, stage: 'AFTER', lastAction: { type: 'BUY', playerId, card: id } };
  const events: Event[] = [{ type: 'CARD_BOUGHT', playerId, card: id, paid }];

  const steps: Step[] = [];
  const applied = applyAbility(next, playerId, card.ability, card.color);
  next = applied.state;
  events.push(...applied.events);
  steps.push(...applied.steps);
  // A crown limit that the player passes gives a royal card.
  const before = getCrowns(seat);
  const after = before + card.crowns;
  for (const limit of ROYAL_CROWNS) {
    if (before < limit && after >= limit) steps.push({ type: 'CHOOSE_ROYAL' });
  }
  return proceed({ ...next, steps }, events);
}

function applyAbility(
  state: State,
  playerId: PlayerId,
  ability: JewelCard['ability'],
  color: JewelCard['color'],
): { state: State; events: Event[]; steps: Step[] } {
  switch (ability) {
    case 'turn':
      return {
        state: { ...state, extraTurn: true },
        events: [{ type: 'EXTRA_TURN', playerId }],
        steps: [],
      };
    case 'privilege':
      return { ...givePrivilege(state, playerId), steps: [] };
    case 'token':
      return {
        state,
        events: [],
        steps: color && color !== 'joker' ? [{ type: 'TAKE_TOKEN', color }] : [],
      };
    case 'steal':
      return { state, events: [], steps: [{ type: 'STEAL' }] };
    case null:
      return { state, events: [], steps: [] };
  }
}

function chooseRoyal(
  state: State,
  playerId: PlayerId,
  royal: RoyalId,
): TransitionResult<State, Event> {
  const card = getRoyal(royal);
  const taken = withSeat(
    { ...state, royals: state.royals.filter((id) => id !== royal), steps: state.steps.slice(1) },
    playerId,
    (seat) => ({ ...seat, royals: [...seat.royals, royal] }),
  );
  const applied = applyAbility(taken, playerId, card.ability, null);
  return proceed({ ...applied.state, steps: [...applied.steps, ...applied.state.steps] }, [
    { type: 'ROYAL_TAKEN', playerId, royal },
    ...applied.events,
  ]);
}

/** Says whether a step can be done. A step that cannot is skipped. */
function canDo(state: State, playerId: PlayerId, step: Step): boolean {
  switch (step.type) {
    case 'TAKE_TOKEN':
      return state.board.includes(step.color);
    case 'STEAL': {
      const { tokens } = getSeat(state, otherOf(state, playerId));
      return GEMS.some((gem) => tokens[gem] > 0);
    }
    case 'CHOOSE_ROYAL':
      return state.royals.length > 0;
    case 'DISCARD':
      return countTokens(getSeat(state, playerId).tokens) > MAX_TOKENS;
  }
}

/** Waits for the next step of the turn, or ends the turn. */
function proceed(state: State, events: readonly Event[]): TransitionResult<State, Event> {
  const playerId = state.current;
  if (state.stage !== 'AFTER') return accept(state, events);
  const steps = [...state.steps];
  while (steps.length > 0 && steps[0] && !canDo(state, playerId, steps[0])) steps.shift();
  if (steps.length > 0) return accept({ ...state, steps }, events);
  if (countTokens(getSeat(state, playerId).tokens) > MAX_TOKENS) {
    return accept({ ...state, steps: [{ type: 'DISCARD' }] }, events);
  }
  return endTurn({ ...state, steps: [] }, events);
}

/** Returns why the player has won, or `null`. */
export function findWin(seat: Pick<Seat, 'cards' | 'royals'>): WinReason | null {
  if (getPoints(seat) >= GOALS.points) return 'points';
  if (getCrowns(seat) >= GOALS.crowns) return 'crowns';
  const colors = getColorPoints(seat.cards);
  if (COLORS.some((color) => colors[color] >= GOALS.color)) return 'color';
  return null;
}

function endTurn(state: State, events: readonly Event[]): TransitionResult<State, Event> {
  const playerId = state.current;
  const reason = findWin(getSeat(state, playerId));
  if (reason) {
    return accept({ ...state, winner: { playerId, reason } }, [
      ...events,
      { type: 'GAME_WON', playerId, reason },
    ]);
  }
  return accept(
    {
      ...state,
      current: state.extraTurn ? playerId : otherOf(state, playerId),
      stage: 'START',
      extraTurn: false,
    },
    events,
  );
}

function viewSeat(seat: Seat, isOwn: boolean): SeatView {
  return {
    tokens: seat.tokens,
    tokenCount: countTokens(seat.tokens),
    cards: seat.cards,
    reserved: seat.reserved.map(({ id, isPublic }) => ({
      id: isOwn || isPublic ? id : null,
      level: getCard(id).level,
      isPublic,
    })),
    royals: seat.royals,
    privileges: seat.privileges,
    points: getPoints(seat),
    crowns: getCrowns(seat),
    bonuses: getBonuses(seat.cards),
    colorPoints: getColorPoints(seat.cards),
  };
}

function getPlayerView(state: State, playerId: PlayerId): View {
  const { lastAction } = state;
  const isHidden =
    lastAction?.type === 'RESERVE' &&
    lastAction.playerId !== playerId &&
    !getSeat(state, lastAction.playerId).reserved.some(
      ({ id, isPublic }) => id === lastAction.card && isPublic,
    ) &&
    // A card that was bought since then is public.
    !getSeat(state, lastAction.playerId).cards.some(({ id }) => id === lastAction.card);
  return {
    players: state.players,
    activePlayer: getActivePlayers(state)[0] ?? null,
    board: state.board,
    bagCount: bagCount(state),
    deckCounts: { 1: state.decks[1].length, 2: state.decks[2].length, 3: state.decks[3].length },
    pyramid: state.pyramid,
    royals: state.royals,
    privileges: state.privileges,
    seats: Object.fromEntries(
      state.players.map((id) => [id, viewSeat(getSeat(state, id), id === playerId)]),
    ),
    stage: state.stage,
    step: state.steps[0] ?? null,
    extraTurn: state.extraTurn,
    lastAction: isHidden ? { ...lastAction, card: null } : lastAction,
    winner: state.winner,
  };
}

/** The other player does not learn which card came from a deck. */
function getPlayerEvent(event: Event, playerId: PlayerId): Event {
  if (event.type === 'CARD_RESERVED' && event.playerId !== playerId) {
    return { ...event, card: null };
  }
  return event;
}

/** The view has the own reserved cards and everything open, so it is enough for the commands. */
function getAvailableActions(view: View, playerId: PlayerId): readonly Command[] {
  return listCommands(fromView(view), playerId);
}

/**
 * Builds a state from a view, with only what the commands need. Hidden cards of the other player
 * stay out, and the decks have only their size.
 */
function fromView(view: View): State {
  const placeholder = CARDS[0]?.id ?? 'L1-01';
  return {
    players: view.players,
    current: view.activePlayer ?? view.players[0] ?? '',
    board: view.board,
    bag: { ...NO_TOKENS, white: view.bagCount },
    decks: {
      1: Array<CardId>(view.deckCounts[1]).fill(placeholder),
      2: Array<CardId>(view.deckCounts[2]).fill(placeholder),
      3: Array<CardId>(view.deckCounts[3]).fill(placeholder),
    },
    pyramid: view.pyramid,
    royals: view.royals,
    privileges: view.privileges,
    seats: Object.fromEntries(
      Object.entries(view.seats).map(([id, seat]) => [
        id,
        {
          tokens: seat.tokens,
          cards: seat.cards,
          reserved: seat.reserved.flatMap(({ id: card, isPublic }) =>
            card === null ? [] : [{ id: card, isPublic }],
          ),
          royals: seat.royals,
          privileges: seat.privileges,
        },
      ]),
    ),
    stage: view.stage,
    steps: view.step ? [view.step] : [],
    extraTurn: view.extraTurn,
    lastAction: view.lastAction,
    winner: view.winner,
  };
}

function getGameResult({ winner, players, seats }: State): GameResult | null {
  if (!winner) return null;
  const other = players.find((id) => id !== winner.playerId) ?? '';
  return {
    winners: [winner.playerId],
    ranking: [[winner.playerId], [other]],
    scores: Object.fromEntries(players.map((id) => [id, getPoints(getSeat({ seats }, id))])),
  };
}

export default defineGame({
  id: 'gem-rivals',
  version: 1,
  players: { min: 2, max: 2 },
  optionsSchema: noOptions,
  commandSchema,
  setup,
  getActivePlayers,
  transition,
  getPlayerView,
  getPlayerEvent,
  spectators: {
    getView: (state) => getPlayerView(state, SPECTATOR_ID),
    getEvent: (event) => getPlayerEvent(event, SPECTATOR_ID),
  },
  getAvailableActions,
  getGameResult,
});
