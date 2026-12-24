import {
  accept,
  defineGame,
  noOptions,
  reject,
  z,
  type CommandContext,
  type GameResult,
  type NoOptions,
  type PlayerId,
  type SetupContext,
  type TransitionResult,
} from '@boardgame-studio/sdk';

/** The nine cells from left to right and from top to bottom. A cell holds the player who took it. */
export type Board = readonly (PlayerId | null)[];

export interface State {
  readonly players: readonly PlayerId[];
  readonly board: Board;
}

const commandSchema = z.object({
  type: z.literal('PLACE_MARK'),
  cell: z.int().min(0).max(8),
});
export type Command = z.infer<typeof commandSchema>;

export interface MarkPlaced {
  readonly type: 'MARK_PLACED';
  readonly playerId: PlayerId;
  readonly cell: number;
}

export interface View {
  /** The first player uses X, and the second uses O. */
  readonly players: readonly PlayerId[];
  readonly board: Board;
  readonly activePlayer: PlayerId | null;
  readonly winningLine: readonly number[] | null;
}

const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
] as const;

function setup({ players }: SetupContext<NoOptions>): State {
  return { players, board: Array<null>(9).fill(null) };
}

function getActivePlayers(state: State): readonly PlayerId[] {
  if (getGameResult(state) !== null) return [];
  const turn = state.board.filter((owner) => owner !== null).length;
  return state.players.slice(turn % 2, (turn % 2) + 1);
}

function transition(
  state: State,
  { cell }: Command,
  { playerId }: CommandContext,
): TransitionResult<State, MarkPlaced> {
  if (state.board[cell] !== null) return reject('CELL_OCCUPIED', 'This cell is already taken.');
  return accept({ ...state, board: state.board.with(cell, playerId) }, [
    { type: 'MARK_PLACED', playerId, cell },
  ]);
}

function getPlayerView(state: State): View {
  return {
    players: state.players,
    board: state.board,
    activePlayer: getActivePlayers(state)[0] ?? null,
    winningLine: findWinningLine(state.board),
  };
}

function getPlayerEvent(event: MarkPlaced): MarkPlaced {
  return event;
}

function getAvailableActions(view: View, playerId: PlayerId): readonly Command[] {
  if (view.activePlayer !== playerId) return [];
  return view.board.flatMap((owner, cell) =>
    owner === null ? [{ type: 'PLACE_MARK', cell }] : [],
  );
}

function getGameResult({ board }: State): GameResult | null {
  const winner = board[findWinningLine(board)?.[0] ?? -1];
  if (winner) return { winners: [winner] };
  return board.includes(null) ? null : { winners: [] };
}

function findWinningLine(board: Board): readonly number[] | null {
  return (
    LINES.find(
      ([a, b, c]) => board[a] !== null && board[a] === board[b] && board[a] === board[c],
    ) ?? null
  );
}

export default defineGame({
  id: 'tic-tac-toe',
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
