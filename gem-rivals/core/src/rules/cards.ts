/** The five colors of gems. Each has a bonus on cards. */
export const COLORS = ['white', 'blue', 'green', 'red', 'black'] as const;
export type Color = (typeof COLORS)[number];

/** Every kind of token. Pearls and gold have no bonus. */
export const TOKENS = [...COLORS, 'pearl', 'gold'] as const;
export type Token = (typeof TOKENS)[number];

/** What a card can cost. Gold pays for any of them. */
export type Gem = Color | 'pearl';
export const GEMS: readonly Gem[] = [...COLORS, 'pearl'];

/**
 * - `turn`: the player takes another turn.
 * - `token`: the player takes one more token of the card's color from the board.
 * - `steal`: the player takes a gem or a pearl from the other player.
 * - `privilege`: the player takes a privilege.
 */
export type Ability = 'turn' | 'token' | 'steal' | 'privilege';

export type Level = 1 | 2 | 3;
export const LEVELS: readonly Level[] = [1, 2, 3];

/** Such as `L2-07`. */
export type CardId = `L${Level}-${string}`;

export interface JewelCard {
  readonly id: CardId;
  readonly level: Level;
  /**
   * The color of the bonus. A joker takes the color of another card of the player, and a card
   * with only points has none.
   */
  readonly color: Color | 'joker' | null;
  readonly points: number;
  /** How many gems of its color the card gives on later purchases. */
  readonly bonus: number;
  readonly crowns: number;
  readonly ability: Ability | null;
  readonly cost: Readonly<Partial<Record<Gem, number>>>;
}

export type RoyalId = `R${number}`;

/** A player takes one at 3 and at 6 crowns. */
export interface RoyalCard {
  readonly id: RoyalId;
  readonly points: number;
  readonly ability: Exclude<Ability, 'token'> | null;
}

const LETTERS: Readonly<Record<string, Gem>> = {
  w: 'white',
  u: 'blue',
  g: 'green',
  r: 'red',
  k: 'black',
  p: 'pearl',
};

/** Reads a cost such as `p1 k2 w2`. */
function readCost(text: string): Partial<Record<Gem, number>> {
  const cost: Partial<Record<Gem, number>> = {};
  for (const part of text.split(' ')) {
    const gem = LETTERS[part.charAt(0)];
    if (gem) cost[gem] = Number(part.slice(1));
  }
  return cost;
}

type Row = readonly [
  color: JewelCard['color'],
  points: number,
  bonus: number,
  ability: Ability | null,
  crowns: number,
  cost: string,
];

/** One row for each card, in the order of the card list. */
const ROWS: Readonly<Record<Level, readonly Row[]>> = {
  1: [
    ['black', 0, 1, null, 0, 'r1 g1 u1 w1'],
    ['black', 0, 1, 'turn', 0, 'p1 u2 w2'],
    ['black', 0, 1, 'token', 0, 'r2 g2'],
    ['black', 1, 1, null, 0, 'g3 u2'],
    ['black', 0, 1, null, 1, 'w3'],
    ['red', 0, 1, null, 0, 'k1 g1 u1 w1'],
    ['red', 0, 1, 'turn', 0, 'p1 k2 w2'],
    ['red', 0, 1, 'token', 0, 'g2 u2'],
    ['red', 1, 1, null, 0, 'u3 w2'],
    ['red', 0, 1, null, 1, 'k3'],
    ['green', 0, 1, null, 0, 'k1 r1 u1 w1'],
    ['green', 0, 1, 'turn', 0, 'p1 k2 r2'],
    ['green', 0, 1, 'token', 0, 'u2 w2'],
    ['green', 1, 1, null, 0, 'k2 w3'],
    ['green', 0, 1, null, 1, 'r3'],
    ['blue', 0, 1, null, 0, 'k1 r1 g1 w1'],
    ['blue', 0, 1, 'turn', 0, 'p1 r2 g2'],
    ['blue', 0, 1, 'token', 0, 'k2 w2'],
    ['blue', 1, 1, null, 0, 'k3 r2'],
    ['blue', 0, 1, null, 1, 'g3'],
    ['white', 0, 1, null, 0, 'k1 r1 g1 u1'],
    ['white', 0, 1, 'turn', 0, 'p1 g2 u2'],
    ['white', 0, 1, 'token', 0, 'k2 r2'],
    ['white', 1, 1, null, 0, 'r3 g2'],
    ['white', 0, 1, null, 1, 'u3'],
    [null, 3, 0, null, 0, 'p1 r4'],
    ['joker', 1, 1, null, 0, 'p1 k4'],
    ['joker', 0, 1, null, 1, 'p1 w4'],
    ['joker', 1, 1, null, 0, 'p1 k1 g2 w2'],
    ['joker', 1, 1, null, 0, 'p1 k1 r2 u2'],
  ],
  2: [
    ['black', 1, 1, 'steal', 0, 'g3 w4'],
    ['black', 1, 2, null, 0, 'u2 w5'],
    ['black', 2, 1, null, 1, 'p1 r2 g2 u2'],
    ['black', 2, 1, 'privilege', 0, 'p1 k4 r2'],
    ['red', 1, 1, 'steal', 0, 'k4 u3'],
    ['red', 1, 2, null, 0, 'k5 w2'],
    ['red', 2, 1, null, 1, 'p1 g2 u2 w2'],
    ['red', 2, 1, 'privilege', 0, 'p1 r4 g2'],
    ['green', 1, 1, 'steal', 0, 'r4 w3'],
    ['green', 1, 2, null, 0, 'k2 r5'],
    ['green', 2, 1, null, 1, 'p1 k2 u2 w2'],
    ['green', 2, 1, 'privilege', 0, 'p1 g4 u2'],
    ['blue', 1, 1, 'steal', 0, 'k3 g4'],
    ['blue', 1, 2, null, 0, 'r2 g5'],
    ['blue', 2, 1, null, 1, 'p1 k2 r2 w2'],
    ['blue', 2, 1, 'privilege', 0, 'p1 u4 w2'],
    ['white', 1, 1, 'steal', 0, 'r3 u4'],
    ['white', 1, 2, null, 0, 'g2 u5'],
    ['white', 2, 1, null, 1, 'p1 k2 r2 g2'],
    ['white', 2, 1, 'privilege', 0, 'p1 k2 w4'],
    [null, 5, 0, null, 0, 'p1 u6'],
    ['joker', 2, 1, null, 0, 'p1 g6'],
    ['joker', 0, 1, null, 2, 'p1 g6'],
    ['joker', 0, 1, null, 2, 'p1 u6'],
  ],
  3: [
    ['black', 3, 1, null, 2, 'p1 r3 g5 w3'],
    ['black', 4, 1, null, 0, 'k6 r2 w2'],
    ['red', 3, 1, null, 2, 'p1 k3 g3 u5'],
    ['red', 4, 1, null, 0, 'k2 r6 g2'],
    ['green', 3, 1, null, 2, 'p1 r3 u3 w5'],
    ['green', 4, 1, null, 0, 'r2 g6 u2'],
    ['blue', 3, 1, null, 2, 'p1 k5 g3 w3'],
    ['blue', 4, 1, null, 0, 'g2 u6 w2'],
    ['white', 3, 1, null, 2, 'p1 k3 r5 u3'],
    ['white', 4, 1, null, 0, 'k2 u2 w6'],
    [null, 6, 0, null, 0, 'w8'],
    ['joker', 0, 1, null, 3, 'k8'],
    ['joker', 3, 1, 'turn', 0, 'r8'],
  ],
};

/** All 67 jewel cards. */
export const CARDS: readonly JewelCard[] = LEVELS.flatMap((level) =>
  ROWS[level].map(([color, points, bonus, ability, crowns, cost], index): JewelCard => ({
    id: `L${level}-${String(index + 1).padStart(2, '0')}`,
    level,
    color,
    points,
    bonus,
    crowns,
    ability,
    cost: readCost(cost),
  })),
);

export const ROYALS: readonly RoyalCard[] = [
  { id: 'R1', points: 3, ability: null },
  { id: 'R2', points: 2, ability: 'privilege' },
  { id: 'R3', points: 2, ability: 'steal' },
  { id: 'R4', points: 2, ability: 'turn' },
];

const BY_ID = new Map<string, JewelCard>(CARDS.map((card) => [card.id, card]));
const ROYAL_BY_ID = new Map<string, RoyalCard>(ROYALS.map((card) => [card.id, card]));

export function getCard(id: string): JewelCard {
  const card = BY_ID.get(id);
  if (!card) throw new Error(`There is no card "${id}".`);
  return card;
}

export const isCardId = (id: string): id is CardId => BY_ID.has(id);

export function getRoyal(id: string): RoyalCard {
  const card = ROYAL_BY_ID.get(id);
  if (!card) throw new Error(`There is no royal card "${id}".`);
  return card;
}

/** The tokens in the bag at the start: 4 of each color, 2 pearls and 3 gold. */
export const TOKEN_COUNTS: Readonly<Record<Token, number>> = {
  white: 4,
  blue: 4,
  green: 4,
  red: 4,
  black: 4,
  pearl: 2,
  gold: 3,
};
