/**
 * The toy troops. Each player has three copies of each of the eight kinds. A kind is its strength,
 * from 1 to 7, and 0 for the jack-in-the-box, which covers anything and anything covers.
 */
export const KINDS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
export type Kind = (typeof KINDS)[number];

export const COPIES = 3;
export const RACK_LIMIT = 8;
/** Troops of each player that go back to the box unseen at the start. */
export const REMOVED = 4;
/** The racks at the start: the first player has fewer troops, as the first move is an advantage. */
export const START_RACK = { first: 3, second: 4 } as const;

export type Effect =
  'cover-any' | 'draw-2' | 'place-again' | 'knock' | 'fly' | 'snatch' | 'draw-1' | 'none';

export interface TroopInfo {
  readonly kind: Kind;
  readonly name: string;
  readonly effect: Effect;
  /** What the troop does, for a guide or a tooltip. */
  readonly rule: string;
}

export const TROOPS: readonly TroopInfo[] = [
  {
    kind: 0,
    name: 'Jack-in-the-box',
    effect: 'cover-any',
    rule: 'Covers any enemy troop, and any enemy troop covers it.',
  },
  { kind: 1, name: 'Bouncy Ball', effect: 'draw-2', rule: 'Draw 2 troops.' },
  { kind: 2, name: 'Wind-up Mouse', effect: 'place-again', rule: 'You may place 1 more troop.' },
  {
    kind: 3,
    name: 'Tin Knight',
    effect: 'knock',
    rule: 'Knock 1 enemy troop off a neighbouring base, to the discard.',
  },
  {
    kind: 4,
    name: 'Paper Plane',
    effect: 'fly',
    rule: 'May land on a base that is not connected to your headquarters, but never on the enemy headquarters.',
  },
  {
    kind: 5,
    name: 'Sneaky Cat',
    effect: 'snatch',
    rule: 'A random troop of the enemy rack goes to the discard.',
  },
  { kind: 6, name: 'Teddy Bear', effect: 'draw-1', rule: 'Draw 1 troop.' },
  { kind: 7, name: 'Toy Tank', effect: 'none', rule: 'No effect: it is simply strong.' },
];

export function getTroop(kind: Kind): TroopInfo {
  return TROOPS[kind] ?? (TROOPS[7] as TroopInfo);
}

/** The short name of a kind on a tile: X for the jack-in-the-box, else the strength. */
export const kindLabel = (kind: Kind): string => (kind === 0 ? 'X' : String(kind));

/** The 24 troops of one player, in the order of their kinds. */
export const fullSet = (): Kind[] => KINDS.flatMap((kind) => Array<Kind>(COPIES).fill(kind));

/** Whether a troop of this kind may cover an enemy troop of the other kind. */
export function covers(kind: Kind, enemy: Kind): boolean {
  return kind === 0 || enemy === 0 || kind > enemy;
}
