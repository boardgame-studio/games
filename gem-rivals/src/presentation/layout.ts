import type { Point } from '@boardgame-studio/presentation-contract';
import type { Level } from '../rules/cards.js';

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The places in the area of one player. All points are the middles of nodes. */
export interface SeatPlaces {
  readonly area: Box;
  readonly name: Point;
  /** Points, crowns, and the best color, one below the other. */
  readonly goals: Point;
  readonly privileges: Point;
  readonly royals: Point;
  /** The first token. The others follow to the right. */
  readonly tokens: Point;
  /** The top card of the first column. Columns follow to the right. */
  readonly columns: Point;
  readonly reserved: Point;
}

export interface Layout {
  readonly world: Box;
  readonly board: Point;
  readonly supply: Point;
  readonly bag: Point;
  readonly decks: Readonly<Record<Level, Point>>;
  /** The first open card of each level. The others follow to the right. */
  readonly rows: Readonly<Record<Level, Point>>;
  readonly royals: readonly Point[];
  /** The other player at the top, then the player who looks. */
  readonly seats: readonly [SeatPlaces, SeatPlaces];
}

export const BOARD_SIZE = 520;
export const CELL = 100;
export const TOKEN_SIZE = 82;
export const CARD = { width: 100, height: 140 } as const;
export const CARD_STEP = 115;
export const OWNED = { width: 76, height: 106 } as const;
export const OWNED_STEP = 22;
export const COLUMN_STEP = 88;
export const SEAT_TOKEN = 48;
export const SEAT_TOKEN_STEP = 62;
export const RESERVED_STEP = 86;
export const ROYAL = { width: 64, height: 90 } as const;
export const SMALL_ROYAL = { width: 44, height: 62 } as const;

/** The middle of a space of the board. */
export function spaceCenter(board: Point, space: number): Point {
  const left = board.x - BOARD_SIZE / 2 + 10 + CELL / 2;
  const top = board.y - BOARD_SIZE / 2 + 10 + CELL / 2;
  return { x: left + (space % 5) * CELL, y: top + Math.floor(space / 5) * CELL };
}

/** A wide area: everything in one row. */
function wideSeat(top: number): SeatPlaces {
  return {
    area: { x: 10, y: top, width: 1540, height: 250 },
    name: { x: 150, y: top + 30 },
    goals: { x: 30, y: top + 70 },
    privileges: { x: 40, y: top + 200 },
    royals: { x: 190, y: top + 200 },
    tokens: { x: 350, y: top + 76 },
    columns: { x: 800, y: top + 96 },
    reserved: { x: 1330, y: top + 120 },
  };
}

/** A tall area: tokens and reserved cards above, the cards below. */
function tallSeat(top: number, left = 10): SeatPlaces {
  const x = left - 10;
  return {
    area: { x: left, y: top, width: 1080, height: 390 },
    name: { x: x + 150, y: top + 30 },
    goals: { x: x + 30, y: top + 70 },
    privileges: { x: x + 40, y: top + 200 },
    royals: { x: x + 190, y: top + 200 },
    tokens: { x: x + 350, y: top + 76 },
    columns: { x: x + 360, y: top + 250 },
    reserved: { x: x + 830, y: top + 110 },
  };
}

const WIDE: Layout = {
  world: { x: 0, y: 0, width: 1560, height: 1110 },
  board: { x: 290, y: 555 },
  supply: { x: 610, y: 380 },
  bag: { x: 610, y: 670 },
  decks: { 3: { x: 720, y: 395 }, 2: { x: 720, y: 555 }, 1: { x: 720, y: 715 } },
  rows: { 3: { x: 845, y: 395 }, 2: { x: 845, y: 555 }, 1: { x: 845, y: 715 } },
  royals: [
    { x: 1440, y: 490 },
    { x: 1515, y: 490 },
    { x: 1440, y: 620 },
    { x: 1515, y: 620 },
  ],
  seats: [wideSeat(10), wideSeat(850)],
};

const TALL: Layout = {
  world: { x: 0, y: 0, width: 1100, height: 1900 },
  board: { x: 290, y: 680 },
  supply: { x: 620, y: 500 },
  bag: { x: 620, y: 780 },
  decks: { 3: { x: 80, y: 1050 }, 2: { x: 80, y: 1210 }, 1: { x: 80, y: 1370 } },
  rows: { 3: { x: 210, y: 1050 }, 2: { x: 210, y: 1210 }, 1: { x: 210, y: 1370 } },
  royals: [
    { x: 790, y: 600 },
    { x: 870, y: 600 },
    { x: 790, y: 720 },
    { x: 870, y: 720 },
  ],
  seats: [tallSeat(10), tallSeat(1500)],
};

/** A phone on its side: the players, the board, and the cards next to each other. */
const SIDE: Layout = {
  world: { x: 0, y: 0, width: 2620, height: 800 },
  board: { x: 1380, y: 400 },
  supply: { x: 1690, y: 250 },
  bag: { x: 1690, y: 560 },
  decks: { 3: { x: 1790, y: 240 }, 2: { x: 1790, y: 400 }, 1: { x: 1790, y: 560 } },
  rows: { 3: { x: 1915, y: 240 }, 2: { x: 1915, y: 400 }, 1: { x: 1915, y: 560 } },
  royals: [
    { x: 2500, y: 330 },
    { x: 2575, y: 330 },
    { x: 2500, y: 460 },
    { x: 2575, y: 460 },
  ],
  seats: [tallSeat(5), tallSeat(405)],
};

export type Shape = 'wide' | 'tall' | 'side';

export const getLayout = (shape: Shape): Layout =>
  shape === 'tall' ? TALL : shape === 'side' ? SIDE : WIDE;
