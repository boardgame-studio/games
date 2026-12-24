import {
  accept,
  defineGame,
  getPlayerAfter,
  reject,
  z,
  type CommandContext,
  type GameResult,
  type PlayerId,
  type Random,
  type SetupContext,
  type TransitionResult,
} from '@boardgame-studio/sdk';
import {
  findCapture,
  findProblem,
  getMovablePieces,
  getTarget,
  isInGoal,
  needsSix,
  PIECES,
  YARD,
  type Duties,
  type Position,
  type Steps,
} from './board.js';

export {
  getField,
  getSeat,
  isInGoal,
  isOnTrack,
  PIECES,
  SEATS,
  TRACK_LENGTH,
  YARD,
  type Steps,
} from './board.js';

const optionsSchema = z.object({
  threeRolls: z
    .boolean()
    .default(true)
    .describe('Roll up to three times when only a six can help.')
    .meta({ title: 'Three rolls' }),
  startWithPiece: z
    .boolean()
    .default(false)
    .describe('One piece of each player starts on the track.')
    .meta({ title: 'Start with a piece' }),
  mustEnter: z
    .boolean()
    .default(true)
    .describe('A six must bring in a piece while pieces wait in the yard.')
    .meta({ title: 'Six must enter' }),
  mustCapture: z
    .boolean()
    .default(false)
    .describe('A player who can capture a piece must do it.')
    .meta({ title: 'Capture is required' }),
});
export type Options = z.infer<typeof optionsSchema>;

const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ROLL') }),
  z.object({
    type: z.literal('MOVE'),
    piece: z
      .int()
      .min(0)
      .max(PIECES - 1),
  }),
]);
export type Command = z.infer<typeof commandSchema>;

export interface State extends Position, Duties {
  readonly threeRolls: boolean;
  readonly current: PlayerId;
  /** The number that the current player must use now, or `null` before the roll. */
  readonly roll: number | null;
  /** How many times the current player can still roll before the turn ends without a move. */
  readonly rollsLeft: number;
  /** It stays until the next roll, so that everybody can see why a turn ended. */
  readonly lastRoll: { readonly playerId: PlayerId; readonly value: number } | null;
  /** The players with all pieces in the goal, from the first to the last. */
  readonly finished: readonly PlayerId[];
}

export type Event =
  | { readonly type: 'DIE_ROLLED'; readonly playerId: PlayerId; readonly value: number }
  | {
      readonly type: 'PIECE_MOVED';
      readonly playerId: PlayerId;
      readonly piece: number;
      readonly from: Steps;
      readonly to: Steps;
    }
  | {
      readonly type: 'PIECE_CAPTURED';
      /** The owner of the piece. */
      readonly playerId: PlayerId;
      readonly piece: number;
      readonly by: PlayerId;
    }
  | { readonly type: 'PLAYER_FINISHED'; readonly playerId: PlayerId; readonly place: number }
  /** No piece of the player could move. */
  | { readonly type: 'TURN_LOST'; readonly playerId: PlayerId };

/** The game has no secrets. */
export interface View extends State {
  readonly activePlayer: PlayerId | null;
}

function setup({ players, options, random }: SetupContext<Options>): State {
  const { threeRolls, startWithPiece, mustEnter, mustCapture } = options;
  const own = Array.from({ length: PIECES }, (_item, piece) =>
    startWithPiece && piece === 0 ? 0 : YARD,
  );
  return startTurn(
    {
      players,
      pieces: Object.fromEntries(players.map((playerId) => [playerId, own])),
      threeRolls,
      mustEnter,
      mustCapture,
      lastRoll: null,
      finished: [],
    },
    random.pick(players),
  );
}

function startTurn(
  state: Omit<State, 'current' | 'roll' | 'rollsLeft'>,
  playerId: PlayerId,
): State {
  const hasThreeRolls = state.threeRolls && needsSix(state.pieces[playerId] ?? []);
  return { ...state, current: playerId, roll: null, rollsLeft: hasThreeRolls ? 3 : 1 };
}

/** Players who have finished get no more turns. */
function passTurn(state: State): State {
  const { players, finished } = state;
  let next = getPlayerAfter(players, state.current);
  while (finished.includes(next)) next = getPlayerAfter(players, next);
  return startTurn(state, next);
}

function getActivePlayers(state: State): readonly PlayerId[] {
  return getGameResult(state) === null ? [state.current] : [];
}

function transition(
  state: State,
  command: Command,
  { playerId, random }: CommandContext,
): TransitionResult<State, Event> {
  return command.type === 'ROLL'
    ? rollDie(state, playerId, random)
    : movePiece(state, playerId, command.piece);
}

function rollDie(state: State, playerId: PlayerId, random: Random): TransitionResult<State, Event> {
  if (state.roll !== null) return reject('ALREADY_ROLLED', 'Move a piece first.');
  const value = random.integer(1, 6);
  const rolled: State = { ...state, roll: value, lastRoll: { playerId, value } };
  const event: Event = { type: 'DIE_ROLLED', playerId, value };
  if (getMovablePieces(state, playerId, value).length > 0) return accept(rolled, [event]);
  if (state.rollsLeft > 1) {
    return accept({ ...rolled, roll: null, rollsLeft: state.rollsLeft - 1 }, [event]);
  }
  return accept(passTurn(rolled), [event, { type: 'TURN_LOST', playerId }]);
}

function movePiece(
  state: State,
  playerId: PlayerId,
  piece: number,
): TransitionResult<State, Event> {
  const { roll, players } = state;
  if (roll === null) return reject('ROLL_FIRST', 'Roll the die first.');
  const problem = findProblem(state, playerId, piece, roll);
  if (problem) return reject(problem.code, problem.message);

  const own = state.pieces[playerId] ?? [];
  const from = own[piece] ?? YARD;
  const to = getTarget(from, roll) ?? from;
  const events: Event[] = [{ type: 'PIECE_MOVED', playerId, piece, from, to }];
  const moved = own.with(piece, to);
  let pieces = { ...state.pieces, [playerId]: moved };
  const captured = findCapture(state, playerId, to);
  if (captured) {
    const others = pieces[captured.playerId] ?? [];
    pieces = { ...pieces, [captured.playerId]: others.with(captured.piece, YARD) };
    events.push({ type: 'PIECE_CAPTURED', ...captured, by: playerId });
  }

  if (moved.every(isInGoal)) {
    const finished = [...state.finished, playerId];
    events.push({ type: 'PLAYER_FINISHED', playerId, place: finished.length });
    const next: State = { ...state, pieces, finished };
    const isOver = finished.length >= players.length - 1;
    return accept(isOver ? { ...next, roll: null } : passTurn(next), events);
  }
  const next: State = { ...state, pieces };
  // Another roll after a six is a single one.
  return accept(roll === 6 ? { ...next, roll: null, rollsLeft: 1 } : passTurn(next), events);
}

function getPlayerView(state: State): View {
  return { ...state, activePlayer: getActivePlayers(state)[0] ?? null };
}

function getPlayerEvent(event: Event): Event {
  return event;
}

function getAvailableActions(view: View, playerId: PlayerId): readonly Command[] {
  if (view.activePlayer !== playerId) return [];
  if (view.roll === null) return [{ type: 'ROLL' }];
  return getMovablePieces(view, playerId, view.roll).map((piece) => ({ type: 'MOVE', piece }));
}

/** The last player does not have to finish alone. */
function getGameResult({ players, finished }: State): GameResult | null {
  if (finished.length < players.length - 1) return null;
  const order = [...finished, ...players.filter((playerId) => !finished.includes(playerId))];
  return { winners: order.slice(0, 1), ranking: order.map((playerId) => [playerId]) };
}

export default defineGame({
  id: 'ne-ljuti-se-covece',
  version: 1,
  players: { min: 2, max: 4 },
  optionsSchema,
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
