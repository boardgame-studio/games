import {
  accept,
  addScore,
  createScores,
  defineGame,
  getPlayerAfter,
  noOptions,
  reject,
  resultFromScores,
  z,
  type CommandContext,
  type GameResult,
  type NoOptions,
  type PlayerId,
  type Scores,
  type SetupContext,
  type TransitionResult,
} from '@boardgame-studio/sdk';

/** Each player owns this many houses: the first player 0 to 5, and the second player 6 to 11. */
export const HOUSES_PER_PLAYER = 6;
const HOUSES = 2 * HOUSES_PER_PLAYER;
const SEEDS = 4 * HOUSES;
/** The match ends when a position occurs this often without a capture. */
const MAX_REPETITIONS = 3;

export interface State {
  readonly players: readonly PlayerId[];
  readonly current: PlayerId;
  /** The number of seeds in each house, counterclockwise. */
  readonly houses: readonly number[];
  readonly captured: Scores;
  /** The positions since the last capture, to notice an endless cycle. */
  readonly positions: readonly string[];
}

const commandSchema = z.object({
  type: z.literal('SOW'),
  house: z
    .int()
    .min(0)
    .max(HOUSES - 1),
});
export type Command = z.infer<typeof commandSchema>;

export type Event =
  | {
      readonly type: 'SEEDS_SOWN';
      readonly playerId: PlayerId;
      readonly house: number;
      /** The house of each seed, in the order of sowing. */
      readonly path: readonly number[];
    }
  | {
      readonly type: 'SEEDS_CAPTURED';
      readonly playerId: PlayerId;
      /** From the last house that received a seed, backwards. */
      readonly houses: readonly number[];
      readonly count: number;
    }
  | {
      /** The match ended, and each player took the seeds in their own houses. */
      readonly type: 'SEEDS_COLLECTED';
      readonly reason: 'CANNOT_FEED' | 'REPETITION';
      readonly counts: Scores;
    };

export interface View {
  readonly players: readonly PlayerId[];
  readonly activePlayer: PlayerId | null;
  readonly houses: readonly number[];
  readonly captured: Scores;
}

function setup({ players }: SetupContext<NoOptions>): State {
  const [first = ''] = players;
  const houses = Array<number>(HOUSES).fill(SEEDS / HOUSES);
  return {
    players,
    current: first,
    houses,
    captured: createScores(players),
    positions: [describePosition(first, houses)],
  };
}

function getActivePlayers(state: State): readonly PlayerId[] {
  return getGameResult(state) === null ? [state.current] : [];
}

function transition(
  state: State,
  { house }: Command,
  { playerId }: CommandContext,
): TransitionResult<State, Event> {
  const { players, houses } = state;
  const opponent = getPlayerAfter(players, playerId);
  if (!getHousesOf(players, playerId).includes(house)) {
    return reject('NOT_YOUR_HOUSE', 'Choose one of your own houses.');
  }
  if (houses[house] === 0) return reject('EMPTY_HOUSE', 'This house has no seeds.');
  if (!getLegalHouses(players, houses, playerId).includes(house)) {
    return reject('MUST_FEED', 'Your opponent has no seeds. Choose a house that gives them some.');
  }

  const path = getPath(houses, house);
  const sown = sow(houses, house, path);
  const events: Event[] = [{ type: 'SEEDS_SOWN', playerId, house, path }];
  const capturedHouses = getCapturedHouses(sown, path, getHousesOf(players, opponent));
  const count = countSeeds(sown, capturedHouses);
  if (count > 0) {
    events.push({ type: 'SEEDS_CAPTURED', playerId, houses: capturedHouses, count });
  }

  const nextHouses = sown.map((seeds, index) => (capturedHouses.includes(index) ? 0 : seeds));
  const position = describePosition(opponent, nextHouses);
  const next: State = {
    players,
    current: opponent,
    houses: nextHouses,
    captured: addScore(state.captured, playerId, count),
    // A captured seed never returns, so earlier positions cannot occur again.
    positions: count > 0 ? [position] : [...state.positions, position],
  };
  if (getGameResult(next)) return accept(next, events);
  if (getLegalHouses(players, nextHouses, opponent).length === 0) {
    return collectSeeds(next, events, 'CANNOT_FEED');
  }
  if (next.positions.filter((earlier) => earlier === position).length === MAX_REPETITIONS) {
    return collectSeeds(next, events, 'REPETITION');
  }
  return accept(next, events);
}

/** Ends the match: each player captures the seeds in their own houses. */
function collectSeeds(
  state: State,
  events: readonly Event[],
  reason: 'CANNOT_FEED' | 'REPETITION',
): TransitionResult<State, Event> {
  const { players, houses } = state;
  const counts = Object.fromEntries(
    players.map((playerId) => [playerId, countSeeds(houses, getHousesOf(players, playerId))]),
  );
  const captured = players.reduce(
    (scores, playerId) => addScore(scores, playerId, counts[playerId] ?? 0),
    state.captured,
  );
  return accept({ ...state, houses: houses.map(() => 0), captured }, [
    ...events,
    { type: 'SEEDS_COLLECTED', reason, counts },
  ]);
}

/** Oware has no secrets. The earlier positions are left out, because only the rules need them. */
function getPlayerView(state: State): View {
  const { players, houses, captured } = state;
  return { players, activePlayer: getActivePlayers(state)[0] ?? null, houses, captured };
}

function getPlayerEvent(event: Event): Event {
  return event;
}

function getAvailableActions(
  { players, houses, activePlayer }: View,
  playerId: PlayerId,
): readonly Command[] {
  if (activePlayer !== playerId) return [];
  return getLegalHouses(players, houses, playerId).map((house) => ({ type: 'SOW', house }));
}

function getGameResult({ captured }: State): GameResult | null {
  const counts = Object.values(captured);
  const isOver =
    counts.some((count) => count > SEEDS / 2) ||
    counts.reduce((sum, count) => sum + count, 0) === SEEDS;
  if (!isOver) return null;
  const result = resultFromScores(captured);
  return result.winners.length === 1 ? result : { ...result, winners: [] };
}

export function getHousesOf(players: readonly PlayerId[], playerId: PlayerId): readonly number[] {
  const start = players.indexOf(playerId) * HOUSES_PER_PLAYER;
  return Array.from({ length: HOUSES_PER_PLAYER }, (_item, index) => start + index);
}

/** Returns the houses that the player may sow now. */
function getLegalHouses(
  players: readonly PlayerId[],
  houses: readonly number[],
  playerId: PlayerId,
): readonly number[] {
  const own = getHousesOf(players, playerId);
  const filled = own.filter((house) => (houses[house] ?? 0) > 0);
  if (countSeeds(houses, own) < countSeeds(houses)) return filled;
  // The opponent has no seeds, so the move must give them some.
  return filled.filter((house) => getPath(houses, house).some((reached) => !own.includes(reached)));
}

/** Returns the house that each seed lands in. */
function getPath(houses: readonly number[], start: number): readonly number[] {
  const others = Array.from({ length: HOUSES - 1 }, (_item, step) => (start + step + 1) % HOUSES);
  return Array.from(
    { length: houses[start] ?? 0 },
    (_item, seed) => others[seed % others.length] ?? 0,
  );
}

function sow(houses: readonly number[], start: number, path: readonly number[]): number[] {
  return houses.map(
    (seeds, house) =>
      (house === start ? 0 : seeds) + path.filter((reached) => reached === house).length,
  );
}

function getCapturedHouses(
  houses: readonly number[],
  path: readonly number[],
  opponentHouses: readonly number[],
): readonly number[] {
  const captured: number[] = [];
  let house = path.at(-1) ?? 0;
  while (opponentHouses.includes(house) && [2, 3].includes(houses[house] ?? 0)) {
    captured.push(house);
    house--;
  }
  const isGrandSlam = countSeeds(houses, captured) === countSeeds(houses, opponentHouses);
  return isGrandSlam ? [] : captured;
}

/** Counts the seeds in the given houses, or on the whole board. */
function countSeeds(houses: readonly number[], indexes: Iterable<number> = houses.keys()): number {
  return [...indexes].reduce((sum, house) => sum + (houses[house] ?? 0), 0);
}

function describePosition(current: PlayerId, houses: readonly number[]): string {
  return `${current}:${houses.join()}`;
}

export default defineGame({
  id: 'oware',
  version: 1,
  players: { min: 2, max: 2 },
  optionsSchema: noOptions,
  commandSchema,
  setup,
  getActivePlayers,
  transition,
  getPlayerView,
  getPlayerEvent,
  // The game has no secrets, so people who watch see what the players see.
  spectators: { getView: getPlayerView, getEvent: getPlayerEvent },
  getAvailableActions,
  getGameResult,
});
