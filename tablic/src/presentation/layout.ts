import type { Point, Rectangle } from '@boardgame-studio/presentation-contract';

/** A place with the direction that a player faces, in degrees. */
export interface Spot extends Point {
  readonly rotation: number;
  /** The default is 1. */
  readonly scale?: number;
}

/** Where everything of one player is. The viewer has no `hand` and `info`, because the screen shows them. */
export interface SeatPlaces {
  /** The fan of the hidden hand. */
  readonly hand: Spot | null;
  /** The name and the score. */
  readonly info: Point | null;
  /** The played card, on the part of the table in front of the player. */
  readonly play: Spot;
  /** The cards that the team of the player has taken. */
  readonly pile: Point;
}

export interface TableLayout {
  readonly world: Rectangle;
  readonly table: Rectangle;
  /** The open cards lie here. */
  readonly middle: Rectangle;
  /** The viewer first, then the others in the order of play, counterclockwise. */
  readonly seats: readonly SeatPlaces[];
}

type Side = 'bottom' | 'right' | 'top' | 'left';

/** The next player sits on the right of the viewer. */
const SIDES: Readonly<Record<number, readonly Side[]>> = {
  2: ['bottom', 'top'],
  3: ['bottom', 'right', 'left'],
  4: ['bottom', 'right', 'top', 'left'],
};

/** The depth of the part of the table in front of a player. */
const BAND = 128;
const SIDE_BAND = 112;
/** The width of the place for a player on the left or on the right. */
const SIDE_SEAT = 120;
const TOP_SEAT = 128;

/** Everybody sits around the table. */
function getTallLayout(count: number): TableLayout {
  const sides = SIDES[count] ?? SIDES[2] ?? [];
  const hasSides = sides.includes('left') || sides.includes('right');
  const hasTop = sides.includes('top');
  const width = hasSides ? 760 : 640;
  const height = hasSides ? 700 : 620;
  const sideSeat = hasSides ? SIDE_SEAT : 0;
  const topSeat = hasTop ? TOP_SEAT : 16;
  const world = { x: -width / 2, y: 0, width, height: height - TOP_SEAT + topSeat };
  const table = {
    x: world.x + sideSeat,
    y: topSeat,
    width: width - 2 * sideSeat,
    height: height - TOP_SEAT,
  };
  const right = table.x + table.width;
  const bottom = table.y + table.height;
  const centerY = table.y + table.height / 2;
  const middle = {
    x: table.x + (hasSides ? SIDE_BAND : 0) + 8,
    y: table.y + (hasTop ? BAND : 0) + 8,
    width: table.width - 2 * (hasSides ? SIDE_BAND : 0) - 16,
    height: table.height - BAND - (hasTop ? BAND : 0) - 16,
  };
  const places: Record<Side, SeatPlaces> = {
    bottom: {
      hand: null,
      info: null,
      play: { x: -60, y: bottom - BAND / 2, rotation: 0 },
      pile: { x: right - 70, y: bottom - BAND / 2 },
    },
    top: {
      hand: { x: -40, y: TOP_SEAT / 2 - 6, rotation: 180 },
      info: { x: 140, y: TOP_SEAT / 2 - 6 },
      play: { x: 60, y: table.y + BAND / 2, rotation: 180 },
      pile: { x: table.x + 70, y: table.y + BAND / 2 },
    },
    left: {
      hand: { x: world.x + SIDE_SEAT / 2, y: centerY + 40, rotation: 90 },
      info: { x: world.x + SIDE_SEAT / 2, y: table.y + 40 },
      play: { x: table.x + SIDE_BAND / 2, y: centerY - 40, rotation: 90 },
      pile: { x: table.x + SIDE_BAND / 2, y: bottom - BAND - 60 },
    },
    right: {
      hand: { x: right + SIDE_SEAT / 2, y: centerY - 40, rotation: -90 },
      info: { x: right + SIDE_SEAT / 2, y: bottom - 40 },
      play: { x: right - SIDE_BAND / 2, y: centerY + 40, rotation: -90 },
      pile: { x: right - SIDE_BAND / 2, y: table.y + (hasTop ? BAND : 0) + 60 },
    },
  };
  return { world, table, middle, seats: sides.map((side) => places[side]) };
}

/**
 * For a phone on its side, which has little height. The others sit left of the table, one below the
 * other, and play into the part of the table in front of them. The viewer plays at the bottom.
 */
function getWideLayout(count: number): TableLayout {
  const world = { x: 0, y: 0, width: 1240, height: 340 };
  const table = { x: 260, y: 0, width: 980, height: 340 };
  const band = 170;
  const middle = { x: table.x + band + 8, y: 8, width: table.width - band - 16, height: 210 };
  const others = Math.max(count - 1, 1);
  const rowOf = (index: number) => (world.height * (index + 0.5)) / others;
  const seats: SeatPlaces[] = [
    {
      hand: null,
      info: null,
      play: { x: 740, y: 282, rotation: 0 },
      pile: { x: 1160, y: 282 },
    },
    ...Array.from({ length: count - 1 }, (_seat, index): SeatPlaces => {
      const y = rowOf(index);
      return {
        // There is no room for upright fans.
        hand: { x: 64, y, rotation: 0, scale: 0.7 },
        info: { x: 190, y },
        play: { x: table.x + 50, y, rotation: 90 },
        pile: { x: table.x + 130, y },
      };
    }),
  ];
  return { world, table, middle, seats };
}

export const getLayout = (isWide: boolean, count: number): TableLayout =>
  isWide ? getWideLayout(count) : getTallLayout(count);

const CARD = { width: 84, height: 118 };
const GAP = 10;

export interface PlacedCards {
  readonly width: number;
  readonly height: number;
  readonly places: readonly Point[];
}

/**
 * Places any number of cards in rows in the middle of an area. The cards are as large as possible,
 * but never larger than normal.
 */
export function fitCards(count: number, area: Rectangle): PlacedCards {
  const options = Array.from({ length: count }, (_item, index) => {
    const columns = index + 1;
    const rows = Math.ceil(count / columns);
    const scale = Math.min(
      1,
      area.width / (columns * (CARD.width + GAP)),
      area.height / (rows * (CARD.height + GAP)),
    );
    return { columns, rows, scale };
  });
  const [first = { columns: 1, rows: 1, scale: 1 }, ...others] = options;
  // With the same size, more columns look better, because cards stay in place longer.
  const { columns, rows, scale } = others.reduce(
    (best, option) => (option.scale >= best.scale ? option : best),
    first,
  );
  const step = { x: (CARD.width + GAP) * scale, y: (CARD.height + GAP) * scale };
  const center = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  return {
    width: CARD.width * scale,
    height: CARD.height * scale,
    places: Array.from({ length: count }, (_item, index) => ({
      x: center.x + ((index % columns) - (Math.min(columns, count) - 1) / 2) * step.x,
      y: center.y + (Math.floor(index / columns) - (rows - 1) / 2) * step.y,
    })),
  };
}
