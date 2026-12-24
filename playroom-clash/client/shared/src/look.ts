import type { RendererUpdate } from '@boardgame-studio/renderer-protocol';
import type { Kind, Special, TerrainId } from 'playroom-clash/rules';

export interface SeatLook {
  /** The colour of the toys and of what the player holds. */
  readonly color: string;
  /** A lighter tone, for held bases and claimed regions. */
  readonly tint: string;
}

/** The colours when nobody chose others: the first ones of `game.json`. */
const SEAT_COLORS = ['#3d7bd9', '#e8663d'] as const;

/** The look of each player, by the ID, with the colours that they chose before the match. */
export function getSeatLooks(
  players: readonly string[],
  colors: RendererUpdate['colors'] = {},
): Readonly<Record<string, SeatLook>> {
  return Object.fromEntries(
    players.map((id, seat) => {
      const color = colors[id]?.value ?? SEAT_COLORS[seat === 1 ? 1 : 0];
      return [id, { color, tint: lighten(color) }];
    }),
  );
}

/** The same colour with a good half of white. */
function lighten(color: string): string {
  const parts = [1, 3, 5].map((at) => {
    const part = Number.parseInt(color.slice(at, at + 2), 16);
    return Math.round(part + (255 - part) * 0.55)
      .toString(16)
      .padStart(2, '0');
  });
  return `#${parts.join('')}`;
}

export const INK = '#3a2e2a';
export const PAPER = '#fff7e6';
export const HIGHLIGHT = '#f7c948';

export interface TerrainLook {
  /** The floor under the board. */
  readonly floor: string;
  /** The board itself, around the bases. */
  readonly ground: string;
  readonly path: string;
  readonly base: string;
}

export const TERRAIN_LOOKS: Readonly<Record<TerrainId, TerrainLook>> = {
  rug: { floor: '#6b4a3a', ground: '#c46a5a', path: '#f1d9b5', base: '#f6e7cf' },
  shelf: { floor: '#3f3a4f', ground: '#a07850', path: '#e6cfa6', base: '#f3e2c4' },
  sandbox: { floor: '#4f7a46', ground: '#e3c88d', path: '#c9a866', base: '#f6e8c3' },
  fort: { floor: '#2f4858', ground: '#8fa9c4', path: '#e4ecf5', base: '#f4f7fb' },
  kite: { floor: '#3e5a7a', ground: '#e8574a', path: '#f6e3b4', base: '#fff3dc' },
};

/** The asset IDs of the art. */
export const toyAsset = (kind: Kind) => `toys/${String(kind)}`;
/** The effect of a kind of troop, as a symbol alone. */
export const effectAsset = (kind: Kind) => `effects/${String(kind)}`;
/** The back of a troop that a player cannot see. */
export const BACK_ASSET = 'toys/back';
export const specialAsset = (special: Special) => `bases/${special}`;
