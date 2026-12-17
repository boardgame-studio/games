import { createSquareLayout } from '@boardgame-studio/presentation-sdk';
import type { Point } from '@boardgame-studio/presentation-contract';
import { PIECES, SEATS, TRACK_LENGTH } from '../rules/index.js';

export const CELL = 60;
/** The board is a cross on a grid of 11 x 11 cells. */
const SIZE = 11;
const MIDDLE = 5;
const grid = createSquareLayout({ rows: SIZE, columns: SIZE, cellSize: CELL });

export const board = grid.bounds;
export const center = grid.toWorld({ row: MIDDLE, column: MIDDLE });

/** Turns a cell of the first seat clockwise, so that it belongs to another seat. */
function toWorld(seat: number, row: number, column: number): Point {
  let cell = { row, column };
  for (let turn = 0; turn < seat; turn++) cell = { row: cell.column, column: SIZE - 1 - cell.row };
  return grid.toWorld(cell);
}

/** The fields from the start of the first seat to the last one before the start of the second. */
const QUARTER = [
  ...[0, 1, 2, 3, 4].map((column) => [4, column] as const),
  ...[3, 2, 1, 0].map((row) => [row, 4] as const),
  [0, MIDDLE] as const,
];

/** The place of each field of the track, clockwise. */
export const track: readonly Point[] = Array.from({ length: TRACK_LENGTH }, (_item, field) => {
  const [row, column] = QUARTER[field % QUARTER.length] ?? [0, 0];
  return toWorld(Math.floor(field / QUARTER.length), row, column);
});

/** The goal fields of each seat, from the outside to the middle. */
export const goals: readonly (readonly Point[])[] = Array.from({ length: SEATS }, (_item, seat) =>
  Array.from({ length: PIECES }, (_goal, index) => toWorld(seat, MIDDLE, index + 1)),
);

/** The yard of each seat, and the place for the name of its player. */
export const yards: readonly { readonly places: readonly Point[]; readonly name: Point }[] =
  Array.from({ length: SEATS }, (_item, seat) => {
    const places = [1, 2].flatMap((row) => [1, 2].map((column) => toWorld(seat, row, column)));
    const isTop = seat < SEATS / 2;
    const x = places.reduce((sum, place) => sum + place.x, 0) / places.length;
    return { places, name: { x, y: isTop ? CELL / 2 : board.height - CELL / 2 } };
  });
