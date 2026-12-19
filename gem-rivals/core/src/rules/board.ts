import type { Token } from './cards.js';

/** The board has 5 rows of 5 spaces. A space is its index, row by row from the top left. */
export const SIZE = 5;
export const SPACES = SIZE * SIZE;

export type Board = readonly (Token | null)[];

export const rowOf = (space: number) => Math.floor(space / SIZE);
export const columnOf = (space: number) => space % SIZE;

/**
 * The order in which new tokens fill the board: from the middle in a spiral to the right, then
 * down, left and up.
 */
export const SPIRAL: readonly number[] = (() => {
  const order = [];
  let [row, column] = [2, 2];
  order.push(row * SIZE + column);
  const steps: readonly (readonly [number, number, number])[] = [
    [0, 1, 1],
    [1, 0, 1],
    [0, -1, 2],
    [-1, 0, 2],
    [0, 1, 3],
    [1, 0, 3],
    [0, -1, 4],
    [-1, 0, 4],
    [0, 1, 4],
  ];
  for (const [down, right, count] of steps) {
    for (let step = 0; step < count; step++) {
      row += down;
      column += right;
      order.push(row * SIZE + column);
    }
  }
  return order;
})();

/** Right, down, and both diagonals. Each line is also read the other way, so four are enough. */
const DIRECTIONS: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

/**
 * Lists every line of 1 to 3 spaces that a player can take: next to each other in a row, a column
 * or a diagonal, with a gem or a pearl on every space. Each line is sorted.
 */
export function findLines(board: Board): number[][] {
  const canTake = (space: number) => {
    const token = board[space];
    return token !== null && token !== undefined && token !== 'gold';
  };
  const lines: number[][] = [];
  for (let space = 0; space < SPACES; space++) {
    if (!canTake(space)) continue;
    lines.push([space]);
    for (const [down, right] of DIRECTIONS) {
      const line = [space];
      for (let step = 1; step < 3; step++) {
        const [row, column] = [rowOf(space) + down * step, columnOf(space) + right * step];
        if (row < 0 || row >= SIZE || column < 0 || column >= SIZE) break;
        const next = row * SIZE + column;
        if (!canTake(next)) break;
        line.push(next);
        lines.push([...line].sort((a, b) => a - b));
      }
    }
  }
  return lines;
}

/** Says whether the sorted spaces are one line that a player can take. */
export function isLine(board: Board, spaces: readonly number[]): boolean {
  const key = spaces.join(',');
  return findLines(board).some((line) => line.join(',') === key);
}

/** Says whether a line can still grow into `spaces`, for marking one token after another. */
export function canGrowInto(board: Board, marked: readonly number[]): boolean {
  return findLines(board).some((line) => marked.every((space) => line.includes(space)));
}
