import type { Kind, Special, TerrainId } from 'playroom-clash/rules';

/** The colour of each seat: the first player is blue, the second is coral. */
export const SEAT_COLORS = ['#3d7bd9', '#e8663d'] as const;
/** A lighter tone of each seat, for held bases and claimed regions. */
export const SEAT_TINTS = ['#a9c8f2', '#f5bda8'] as const;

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
