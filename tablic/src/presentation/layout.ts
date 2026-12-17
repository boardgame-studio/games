import type { Point, Rectangle } from '@boardgame-studio/presentation-contract';

export interface TableLayout {
  readonly world: Rectangle;
  readonly table: Rectangle;
  /** The played card lies here, and the cards that it takes. */
  readonly play: Rectangle;
  /** Returns the place of one of the other players, from left to right. */
  toPlayer(index: number, count: number): Point;
}

/** The players are above the table, and the played card is below it. */
const TALL: TableLayout = {
  world: { x: -300, y: 0, width: 600, height: 590 },
  table: { x: -300, y: 126, width: 600, height: 328 },
  play: { x: -300, y: 462, width: 600, height: 124 },
  toPlayer: (index, count) => ({ x: 600 * ((index + 0.5) / count - 0.5), y: 54 }),
};

/** For a phone on its side: the players are left of the table, and the played card is right. */
const WIDE: TableLayout = {
  world: { x: 0, y: 0, width: 1200, height: 330 },
  table: { x: 200, y: 0, width: 700, height: 330 },
  play: { x: 910, y: 0, width: 290, height: 330 },
  toPlayer: (index, count) => ({ x: 100, y: 330 * ((index + 0.5) / count) }),
};

export const getLayout = (isWide: boolean): TableLayout => (isWide ? WIDE : TALL);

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
