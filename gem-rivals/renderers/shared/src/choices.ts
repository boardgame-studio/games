import type { Board, Command } from 'gem-rivals/rules';

/** A command of one type. */
export type CommandOf<Type extends Command['type']> = Extract<Command, { type: Type }>;

/** The commands of one type among those that the player may send, with their type known. */
export function actionsOf<Type extends Command['type']>(
  actions: readonly Command[],
  type: Type,
): CommandOf<Type>[] {
  return actions.filter((action): action is CommandOf<Type> => action.type === type);
}

/** The tokens of the board that the player has chosen before a command. */
export interface GemChoice {
  /** Gems and pearls, sorted. */
  readonly spaces: readonly number[];
  /** A gold token for a reservation. */
  readonly gold: number | null;
}

export const NO_GEMS: GemChoice = { spaces: [], gold: null };

const sameSpaces = (a: readonly number[], b: readonly number[]) => a.join(',') === b.join(',');

/**
 * Says whether a token of the board can be chosen or unchosen now, while the player chooses the
 * main action of a turn: a gem or a pearl that fits a line with the ones chosen so far, a token for
 * a privilege, or a gold token for a reservation.
 */
export function canChoose(
  actions: readonly Command[],
  board: Board,
  { spaces, gold }: GemChoice,
  space: number,
): boolean {
  if (board[space] === 'gold') {
    return (
      gold === space ||
      [...actionsOf(actions, 'RESERVE'), ...actionsOf(actions, 'RESERVE_FROM_DECK')].some(
        (action) => action.gold === space,
      )
    );
  }
  if (spaces.includes(space)) return true;
  const next = [...spaces, space];
  const isPrivilege =
    spaces.length === 0 &&
    actionsOf(actions, 'USE_PRIVILEGE').some((action) => action.space === space);
  return (
    isPrivilege ||
    actionsOf(actions, 'TAKE').some((action) => next.every((each) => action.spaces.includes(each)))
  );
}

/**
 * Chooses a token of the board, or unchooses it. Gold is chosen alone; a fourth gem starts a new
 * choice, because a line has at most three.
 */
export function toggleGem(board: Board, choice: GemChoice, space: number): GemChoice {
  if (board[space] === 'gold') return { ...choice, gold: choice.gold === space ? null : space };
  const spaces = choice.spaces.includes(space)
    ? choice.spaces.filter((other) => other !== space)
    : [...choice.spaces, space].sort((a, b) => a - b);
  return { ...choice, spaces: spaces.length > 3 ? [space] : spaces };
}

/** The command that takes exactly the chosen gems, if there is one. */
export const findTake = (actions: readonly Command[], spaces: readonly number[]) =>
  actionsOf(actions, 'TAKE').find((action) => sameSpaces(action.spaces, spaces));

/** The command that uses a privilege for the one chosen token, if there is one. */
export const findPrivilege = (actions: readonly Command[], spaces: readonly number[]) =>
  spaces.length === 1
    ? actionsOf(actions, 'USE_PRIVILEGE').find((action) => action.space === spaces[0])
    : undefined;
