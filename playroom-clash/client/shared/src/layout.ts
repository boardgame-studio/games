import {
  TERRAINS,
  headquartersOf,
  otherPlayer,
  type Region,
  type Table,
} from 'playroom-clash/rules';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * The board as one player sees it, in units of one step between bases: the player's own
 * headquarters is always at the bottom. A spectator sees the first player's side.
 */
export interface BoardLayout {
  readonly width: number;
  readonly height: number;
  readonly places: readonly string[];
  readonly links: readonly (readonly [string, string])[];
  readonly regions: readonly Region[];
  readonly at: (place: string) => Point;
  readonly regionCenter: (region: Region) => Point;
  /** The viewer's headquarters, at the bottom, and the other one, at the top. */
  readonly home: string;
  readonly enemy: string;
}

export function layoutBoard(table: Table, viewer: string): BoardLayout {
  const terrain = TERRAINS[table.terrain];
  const flipped = table.players.indexOf(viewer) === 1;
  const { width, height } = terrain;
  const turn = ({ x, y }: Point): Point => (flipped ? { x: width - x, y: height - y } : { x, y });
  const seat = table.players.includes(viewer) ? viewer : (table.players[0] ?? viewer);
  return {
    width,
    height,
    places: terrain.board.places,
    links: terrain.board.links,
    regions: terrain.regions,
    at: (place) => turn(terrain.positions[place] ?? { x: 0, y: 0 }),
    regionCenter: (region) => turn(region.center),
    home: headquartersOf(table, seat),
    enemy: headquartersOf(table, otherPlayer(table, seat)),
  };
}

/**
 * The outline of the ground under the board: the smallest shape without dents around a square of
 * `margin` about every base and headquarters, in the same units as the layout. A grid gives a
 * rectangle with its missing corners cut off; a lattice gives its slanted sides.
 */
export function outlineOf(layout: BoardLayout, margin = 0.45): Point[] {
  const points = layout.places
    .flatMap((place) => {
      const { x, y } = layout.at(place);
      return [
        { x: x - margin, y: y - margin },
        { x: x + margin, y: y - margin },
        { x: x + margin, y: y + margin },
        { x: x - margin, y: y + margin },
      ];
    })
    .sort((a, b) => a.x - b.x || a.y - b.y);
  // The convex hull, by Andrew's monotone chain: the lower and the upper half.
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (items: readonly Point[]) => {
    const chain: Point[] = [];
    for (const point of items) {
      while (chain.length >= 2) {
        const [a, b] = [chain[chain.length - 2], chain[chain.length - 1]];
        if (!a || !b || cross(a, b, point) > 1e-9) break;
        chain.pop();
      }
      chain.push(point);
    }
    chain.pop();
    return chain;
  };
  return [...half(points), ...half([...points].reverse())];
}
