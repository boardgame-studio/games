import type { PlayerId } from '@boardgame-studio/game-sdk';

export const PIECES = 4;
export const TRACK_LENGTH = 40;
/** The seats around the board, also when some of them are empty. */
export const SEATS = 4;
const LAST_GOAL = TRACK_LENGTH + PIECES - 1;

/**
 * How far a piece has come, counted from the start field of its owner. 0 to 39 is the track, and 40
 * to 43 is the goal.
 */
export type Steps = number;
/** The piece waits for a six. */
export const YARD: Steps = -1;

export interface Position {
  readonly players: readonly PlayerId[];
  /** The place of each piece. */
  readonly pieces: Readonly<Record<PlayerId, readonly Steps[]>>;
}

export const isInGoal = (steps: Steps): boolean => steps >= TRACK_LENGTH;
export const isOnTrack = (steps: Steps): boolean => steps >= 0 && !isInGoal(steps);

/** Two players sit opposite each other. */
export function getSeat(players: readonly PlayerId[], playerId: PlayerId): number {
  return players.indexOf(playerId) * (players.length === 2 ? 2 : 1);
}

/** Returns the field of the track, which is the same number for every player. */
export function getField(seat: number, steps: Steps): number {
  return (seat * (TRACK_LENGTH / SEATS) + steps) % TRACK_LENGTH;
}

/** Returns where the piece would go, or `null` when the roll does not fit. */
export function getTarget(steps: Steps, roll: number): Steps | null {
  if (steps === YARD) return roll === 6 ? 0 : null;
  return steps + roll <= LAST_GOAL ? steps + roll : null;
}

/** Finds the piece of another player on the field that the player's piece moves to. */
export function findCapture(
  { players, pieces }: Position,
  playerId: PlayerId,
  target: Steps,
): { readonly playerId: PlayerId; readonly piece: number } | null {
  if (!isOnTrack(target)) return null;
  const field = getField(getSeat(players, playerId), target);
  for (const other of players) {
    if (other === playerId) continue;
    const seat = getSeat(players, other);
    const piece = (pieces[other] ?? []).findIndex(
      (steps) => isOnTrack(steps) && getField(seat, steps) === field,
    );
    if (piece !== -1) return { playerId: other, piece };
  }
  return null;
}

/** What a player must do when it is possible. */
export interface Duties {
  /** Bring in a piece with a six, and clear the start field for the next one. */
  readonly mustEnter: boolean;
  readonly mustCapture: boolean;
}

export interface Problem {
  readonly code: string;
  readonly message: string;
}

/**
 * Explains why the player cannot move this piece now. Returns `null` when they can.
 *
 * The rules and the list of available actions both use it, so they always agree.
 */
export function findProblem(
  position: Position & Duties,
  playerId: PlayerId,
  piece: number,
  roll: number,
): Problem | null {
  const own = position.pieces[playerId] ?? [];
  const canMove = (steps: Steps) => {
    const target = getTarget(steps, roll);
    return target !== null && !own.includes(target);
  };
  const steps = own[piece] ?? YARD;
  const target = getTarget(steps, roll);
  if (target === null) {
    return steps === YARD
      ? { code: 'NEEDS_SIX', message: 'This piece needs a six to enter the track.' }
      : { code: 'TOO_FAR', message: 'This piece would go too far. The goal needs an exact roll.' };
  }
  if (own.includes(target)) {
    return { code: 'OWN_PIECE', message: 'Another piece of yours is already there.' };
  }

  if (position.mustEnter && own.includes(YARD)) {
    // The only pieces that can come to the start field are in the yard.
    if (canMove(YARD)) {
      return steps === YARD
        ? null
        : { code: 'MUST_ENTER', message: 'With a six, a piece from the yard must enter.' };
    }
    if (own.includes(0) && canMove(0)) {
      return steps === 0
        ? null
        : { code: 'MUST_LEAVE_START', message: 'The piece on your start field must move first.' };
    }
  }

  const captures = (from: Steps) => {
    const place = getTarget(from, roll);
    return place !== null && canMove(from) && findCapture(position, playerId, place) !== null;
  };
  if (position.mustCapture && own.some(captures) && !captures(steps)) {
    return { code: 'MUST_CAPTURE', message: 'You can capture a piece, so you must do it.' };
  }
  return null;
}

/** Returns the pieces that the player may move now. */
export function getMovablePieces(
  position: Position & Duties,
  playerId: PlayerId,
  roll: number,
): number[] {
  return (position.pieces[playerId] ?? []).flatMap((_steps, piece) =>
    findProblem(position, playerId, piece, roll) === null ? [piece] : [],
  );
}

/** Says that only a six helps: no piece is on the track, and none can move on in the goal. */
export function needsSix(pieces: readonly Steps[]): boolean {
  return (
    pieces.includes(YARD) &&
    !pieces.some(
      (steps) =>
        isOnTrack(steps) ||
        (isInGoal(steps) &&
          Array.from({ length: LAST_GOAL - steps }, (_item, index) => steps + index + 1).some(
            (place) => !pieces.includes(place),
          )),
    )
  );
}
