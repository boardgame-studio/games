import { getSeat, SEATS } from 'ne-ljuti-se-covece/rules';
import type { RendererUpdate } from '@boardgame-studio/renderer-protocol';

export interface SeatColor {
  readonly id: string;
  readonly name: string;
  readonly value: string;
}

/** The colors of the board when nobody chose others. They are the first ones of `game.json`. */
const BOARD_COLORS: readonly SeatColor[] = [
  { id: 'red', name: 'Red', value: '#c8322b' },
  { id: 'blue', name: 'Blue', value: '#1f5fa8' },
  { id: 'yellow', name: 'Yellow', value: '#d39a00' },
  { id: 'green', name: 'Green', value: '#2c7a3f' },
];

/** The color of each side of the board: the one of its player, and one that is left for an empty side. */
export function getSeatColors(
  players: readonly string[],
  colors: RendererUpdate['colors'] = {},
): readonly SeatColor[] {
  const chosen = new Map(players.map((id) => [getSeat(players, id), colors[id]]));
  const taken = new Set([...chosen.values()].map((color) => color?.id));
  const free = BOARD_COLORS.filter(({ id }) => !taken.has(id));
  return Array.from({ length: SEATS }, (_item, seat) => chosen.get(seat) ?? free.shift()).filter(
    (color) => color !== undefined,
  );
}
