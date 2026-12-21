import type { BoardGraph } from '@boardgame-studio/plugin-board-graph/core';

/** What a special base does. */
export type Special =
  /** Placing here draws 1 troop. */
  | 'chest'
  /** Placing here takes one of your troops back from the discard to the rack. */
  | 'lost-and-found'
  /** Only troops of strength 3 or less, and the jack-in-the-box, may go here. */
  | 'narrow-door'
  /** A troop placed here has no effect. */
  | 'quiet-corner';

export const SPECIALS: Readonly<Record<Special, { readonly name: string; readonly rule: string }>> =
  {
    chest: { name: 'Toy chest', rule: 'Placing a troop here draws 1 troop.' },
    'lost-and-found': {
      name: 'Lost and found',
      rule: 'Placing a troop here takes one of your troops back from the discard to your rack.',
    },
    'narrow-door': {
      name: 'Narrow door',
      rule: 'Only troops of strength 3 or less, and the jack-in-the-box, fit through.',
    },
    'quiet-corner': { name: 'Quiet corner', rule: 'A troop placed here has no effect.' },
  };

export type TerrainId = 'rug' | 'shelf' | 'sandbox' | 'fort' | 'kite';

/** The headquarters of the first player is `hq-1`, at the bottom; the second player's is `hq-2`. */
export const HEADQUARTERS = ['hq-1', 'hq-2'] as const;

export interface Region {
  readonly id: string;
  /** The four bases around it, in a ring. */
  readonly border: readonly string[];
  readonly medals: number;
  /** Its middle, in the units of `positions`. */
  readonly center: { readonly x: number; readonly y: number };
}

export interface Terrain {
  readonly id: TerrainId;
  readonly name: string;
  /** The room where the battle takes place, for the art. */
  readonly setting: string;
  /** Medals that win the match at once. */
  readonly goal: number;
  /** The bases and paths. Both headquarters are places too. */
  readonly board: BoardGraph;
  readonly regions: readonly Region[];
  readonly specials: Readonly<Record<string, Special>>;
  /** Where each place is drawn: x across, y down, in units of one base step. */
  readonly positions: Readonly<Record<string, { readonly x: number; readonly y: number }>>;
  readonly width: number;
  readonly height: number;
}

type Cell = readonly [column: number, row: number];

/**
 * A terrain as a grid of bases, linked to their neighbours across and down. The plan describes the
 * half of the first player; the other half is the same turned around the middle, so that the
 * terrain is the same from both sides.
 */
interface Plan {
  readonly id: TerrainId;
  readonly name: string;
  readonly setting: string;
  readonly goal: number;
  readonly columns: number;
  readonly rows: number;
  readonly missing?: readonly Cell[];
  /** The bases of the bottom row that touch the first player's headquarters. */
  readonly gates: readonly number[];
  /** Regions by the top-left base of their square. */
  readonly regions: readonly { readonly at: Cell; readonly medals: number }[];
  readonly specials: readonly { readonly at: Cell; readonly special: Special }[];
}

const nameOf = ([column, row]: Cell) => `${String.fromCharCode(97 + column)}${String(row + 1)}`;

function build(plan: Plan): Terrain {
  const { columns, rows } = plan;
  const turn = ([column, row]: Cell): Cell => [columns - 1 - column, rows - 1 - row];
  const missing = new Set(
    (plan.missing ?? []).flatMap((cell) => [nameOf(cell), nameOf(turn(cell))]),
  );
  const has = (cell: Cell) =>
    cell[0] >= 0 &&
    cell[0] < columns &&
    cell[1] >= 0 &&
    cell[1] < rows &&
    !missing.has(nameOf(cell));
  const cells: Cell[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++)
      if (has([column, row])) cells.push([column, row]);
  }
  const links: (readonly [string, string])[] = [];
  for (const [column, row] of cells) {
    for (const next of [
      [column + 1, row],
      [column, row + 1],
    ] as const) {
      if (has(next)) links.push([nameOf([column, row]), nameOf(next)]);
    }
  }
  for (const column of plan.gates) {
    links.push([nameOf([column, rows - 1]), 'hq-1']);
    links.push([nameOf(turn([column, rows - 1])), 'hq-2']);
  }
  const regions = new Map<string, Region>();
  for (const { at, medals } of plan.regions) {
    for (const [column, row] of [at, [columns - 2 - at[0], rows - 2 - at[1]] as const]) {
      const ring: Cell[] = [
        [column, row],
        [column + 1, row],
        [column + 1, row + 1],
        [column, row + 1],
      ];
      const id = `r-${nameOf([column, row])}`;
      regions.set(id, {
        id,
        border: ring.map(nameOf),
        medals,
        center: { x: column + 1.5, y: row + 1.5 },
      });
    }
  }
  const specials: Record<string, Special> = {};
  for (const { at, special } of plan.specials) {
    specials[nameOf(at)] = special;
    specials[nameOf(turn(at))] = special;
  }
  const positions: Record<string, { x: number; y: number }> = {
    'hq-2': { x: (columns + 1) / 2, y: 0 },
    'hq-1': { x: (columns + 1) / 2, y: rows + 1 },
  };
  for (const cell of cells) positions[nameOf(cell)] = { x: cell[0] + 1, y: cell[1] + 1 };
  const places = [...cells.map(nameOf), ...HEADQUARTERS];
  return {
    id: plan.id,
    name: plan.name,
    setting: plan.setting,
    goal: plan.goal,
    board: {
      places,
      links,
      regions: [...regions.values()].map(({ id, border }) => ({ id, border })),
    },
    regions: [...regions.values()],
    specials,
    positions,
    width: columns + 1,
    height: rows + 1,
  };
}

const PLANS: readonly Plan[] = [
  {
    id: 'rug',
    name: 'The living-room rug',
    setting: 'A round rug with a pattern of squares, between the sofa and the toy box.',
    goal: 7,
    columns: 5,
    rows: 5,
    missing: [
      [0, 0],
      [4, 0],
    ],
    gates: [1, 2, 3],
    regions: [
      { at: [0, 1], medals: 1 },
      { at: [2, 0], medals: 1 },
      { at: [1, 1], medals: 2 },
      { at: [2, 1], medals: 2 },
    ],
    specials: [
      { at: [2, 2], special: 'quiet-corner' },
      { at: [0, 3], special: 'chest' },
    ],
  },
  {
    id: 'shelf',
    name: 'The tall bookshelf',
    setting: 'Shelves of picture books, where every board counts.',
    goal: 6,
    columns: 4,
    rows: 6,
    gates: [1, 2],
    regions: [
      { at: [0, 1], medals: 1 },
      { at: [1, 0], medals: 1 },
      { at: [0, 3], medals: 2 },
      { at: [1, 2], medals: 3 },
    ],
    specials: [
      { at: [0, 0], special: 'narrow-door' },
      { at: [3, 2], special: 'lost-and-found' },
    ],
  },
  {
    id: 'sandbox',
    name: 'The sandbox',
    setting: 'A wide sandbox in the garden, with buckets and a little castle in the middle.',
    goal: 6,
    columns: 6,
    rows: 4,
    missing: [
      [0, 0],
      [5, 0],
    ],
    gates: [2, 3],
    regions: [
      { at: [0, 1], medals: 1 },
      { at: [1, 0], medals: 1 },
      { at: [3, 0], medals: 2 },
      { at: [2, 1], medals: 3 },
    ],
    specials: [
      { at: [2, 0], special: 'chest' },
      { at: [0, 2], special: 'quiet-corner' },
    ],
  },
  {
    id: 'fort',
    name: 'The pillow fort',
    setting: 'Walls of pillows around an empty middle, where the cat sleeps.',
    goal: 7,
    columns: 5,
    rows: 5,
    missing: [[2, 2]],
    gates: [1, 2, 3],
    regions: [
      { at: [0, 0], medals: 1 },
      { at: [3, 0], medals: 1 },
      { at: [1, 0], medals: 2 },
      { at: [0, 1], medals: 2 },
    ],
    specials: [
      { at: [0, 4], special: 'lost-and-found' },
      { at: [2, 1], special: 'narrow-door' },
    ],
  },
];

/**
 * A terrain whose bases sit in a diamond lattice: each base links to its four diagonal neighbours,
 * so every path runs at a slant. The plan gives each row's bases by their x, for the whole terrain;
 * it must look the same turned around its middle. Regions are the diamonds around a point.
 */
interface LatticePlan {
  readonly id: TerrainId;
  readonly name: string;
  readonly setting: string;
  readonly goal: number;
  readonly width: number;
  /** The x of the bases in each row, from the top row (row 1) down. */
  readonly rows: readonly (readonly number[])[];
  /** Regions by their middle, on the half of the first player and across the middle. */
  readonly regions: readonly { readonly at: Point; readonly medals: number }[];
  readonly specials: readonly { readonly at: Point; readonly special: Special }[];
}

type Point = readonly [x: number, y: number];

function buildLattice(plan: LatticePlan): Terrain {
  const height = plan.rows.length + 1;
  const turn = ([x, y]: Point): Point => [plan.width - x, height - y];
  const nameAt = ([x, y]: Point) => `${String.fromCharCode(96 + x)}${String(y)}`;
  const positions: Record<string, { x: number; y: number }> = {
    'hq-2': { x: plan.width / 2, y: 0 },
    'hq-1': { x: plan.width / 2, y: height },
  };
  plan.rows.forEach((row, index) => {
    for (const x of row) positions[nameAt([x, index + 1])] = { x, y: index + 1 };
  });
  const has = (point: Point) => positions[nameAt(point)] !== undefined;
  const cells = Object.keys(positions).filter((place) => !place.startsWith('hq-'));
  const links: (readonly [string, string])[] = [];
  for (const place of cells) {
    const { x, y } = positions[place] ?? { x: 0, y: 0 };
    for (const next of [
      [x + 1, y + 1],
      [x - 1, y + 1],
    ] as const) {
      if (has(next)) links.push([place, nameAt(next)]);
    }
  }
  const first = plan.rows[0] ?? [];
  for (const x of first) {
    links.push([nameAt([x, 1]), 'hq-2']);
    links.push([nameAt(turn([x, 1])), 'hq-1']);
  }
  const regions = new Map<string, Region>();
  for (const { at, medals } of plan.regions) {
    for (const [x, y] of [at, turn(at)]) {
      const ring: Point[] = [
        [x, y - 1],
        [x + 1, y],
        [x, y + 1],
        [x - 1, y],
      ];
      if (!ring.every(has)) throw new Error(`The diamond at ${String(x)}, ${String(y)} is open.`);
      const id = `r-${nameAt([x, y])}`;
      regions.set(id, { id, border: ring.map(nameAt), medals, center: { x, y } });
    }
  }
  const specials: Record<string, Special> = {};
  for (const { at, special } of plan.specials) {
    specials[nameAt(at)] = special;
    specials[nameAt(turn(at))] = special;
  }
  return {
    id: plan.id,
    name: plan.name,
    setting: plan.setting,
    goal: plan.goal,
    board: {
      places: [...cells, ...HEADQUARTERS],
      links,
      regions: [...regions.values()].map(({ id, border }) => ({ id, border })),
    },
    regions: [...regions.values()],
    specials,
    positions,
    width: plan.width,
    height,
  };
}

const LATTICES: readonly LatticePlan[] = [
  {
    id: 'kite',
    name: 'The kite',
    setting: 'A big paper kite laid out on the floor, its crossed sticks making diamonds.',
    goal: 8,
    width: 8,
    rows: [
      [3, 5],
      [2, 4, 6],
      [1, 3, 5, 7],
      [2, 4, 6],
      [1, 3, 5, 7],
      [2, 4, 6],
      [3, 5],
    ],
    regions: [
      { at: [3, 2], medals: 1 },
      { at: [5, 2], medals: 1 },
      { at: [2, 3], medals: 1 },
      { at: [6, 3], medals: 1 },
      { at: [4, 3], medals: 2 },
      { at: [3, 4], medals: 2 },
    ],
    specials: [
      { at: [1, 3], special: 'chest' },
      { at: [4, 2], special: 'narrow-door' },
      { at: [4, 4], special: 'quiet-corner' },
    ],
  },
];

export const TERRAINS: Readonly<Record<TerrainId, Terrain>> = Object.fromEntries([
  ...PLANS.map((plan) => [plan.id, build(plan)]),
  ...LATTICES.map((plan) => [plan.id, buildLattice(plan)]),
]) as Record<TerrainId, Terrain>;

export const TERRAIN_IDS = [...PLANS, ...LATTICES].map(({ id }) => id) as [
  TerrainId,
  ...TerrainId[],
];
