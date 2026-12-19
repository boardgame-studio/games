import type { PlayerId } from '@boardgame-studio/game-sdk';
import { getCard, type Ability, type CardId, type Front, type Mode } from './cards.js';

/** A card on the table. `card` is `null` when the viewer may not know it. */
export interface TableCard {
  /** Names the card while it is on the table, without telling what it is. */
  readonly uid: number;
  readonly card: CardId | null;
  readonly faceUp: boolean;
}

export interface FrontTable<Item extends TableCard = TableCard> {
  readonly front: Front;
  /** The cards of each player, from the bottom to the top. The top card is uncovered. */
  readonly stacks: Readonly<Record<PlayerId, readonly Item[]>>;
  readonly supplies: Readonly<Record<PlayerId, number>>;
}

/** Where a card lies. */
export interface Place {
  readonly front: number;
  readonly owner: PlayerId;
  readonly index: number;
}

/** In Epic mode, ongoing abilities reach only their own front and the adjacent ones. */
export function isInRange(mode: Mode, from: number, to: number): boolean {
  return mode === 'standard' || Math.abs(from - to) <= 1;
}

export function isAdjacent(a: number, b: number): boolean {
  return Math.abs(a - b) === 1;
}

export function abilityOf(item: TableCard): Ability | null {
  return item.faceUp && item.card !== null ? getCard(item.card).ability : null;
}

/** Says whether a player has a face-up card with an ability in range of a front. */
export function hasOngoing(
  fronts: readonly FrontTable[],
  mode: Mode,
  owner: PlayerId,
  ability: Ability,
  front: number,
): boolean {
  return fronts.some(
    (table, index) =>
      isInRange(mode, index, front) &&
      (table.stacks[owner] ?? []).some((item) => abilityOf(item) === ability),
  );
}

/** Says whether anybody has a face-up card with an ability in range of a front. */
export function anybodyHas(
  fronts: readonly FrontTable[],
  mode: Mode,
  players: readonly PlayerId[],
  ability: Ability,
  front: number,
): boolean {
  return players.some((owner) => hasOngoing(fronts, mode, owner, ability, front));
}

/** The strength of one card, with the abilities that change it. */
export function getCardStrength(
  fronts: readonly FrontTable[],
  mode: Mode,
  { front, owner, index }: Place,
): number {
  const stack = fronts[front]?.stacks[owner] ?? [];
  const item = stack[index];
  if (!item) return 0;
  if (stack.slice(index + 1).some((above) => abilityOf(above) === 'barrage')) return 4;
  if (item.faceUp && item.card !== null) return getCard(item.card).strength;
  return hasOngoing(fronts, mode, owner, 'mobilize', front) ? 4 : 2;
}

/** The total strength of a player in a front. */
export function getFrontStrength(
  fronts: readonly FrontTable[],
  mode: Mode,
  owner: PlayerId,
  front: number,
): number {
  const table = fronts[front];
  if (!table) return 0;
  const stack = table.stacks[owner] ?? [];
  let total = table.supplies[owner] ?? 0;
  stack.forEach((_item, index) => {
    total += getCardStrength(fronts, mode, { front, owner, index });
  });
  fronts.forEach((other, index) => {
    if (!isAdjacent(index, front)) return;
    const own = other.stacks[owner] ?? [];
    total += 3 * own.filter((item) => abilityOf(item) === 'escort').length;
  });
  const rings = stack.filter((item) => abilityOf(item) === 'spy-ring').length;
  if (rings > 0) {
    const hidden = fronts
      .filter((_other, index) => isAdjacent(index, front))
      .reduce(
        (sum, other) => sum + (other.stacks[owner] ?? []).filter((item) => !item.faceUp).length,
        0,
      );
    total += 3 * rings * hidden;
  }
  return total;
}

/** The player who controls a front. The first player wins ties, also in an empty front. */
export function getController(
  fronts: readonly FrontTable[],
  mode: Mode,
  first: PlayerId,
  second: PlayerId,
  front: number,
): PlayerId {
  const firstStrength = getFrontStrength(fronts, mode, first, front);
  return firstStrength >= getFrontStrength(fronts, mode, second, front) ? first : second;
}

/** Finds a card by its uid. */
export function findPlace(fronts: readonly FrontTable[], uid: number): Place | null {
  for (const [front, table] of fronts.entries()) {
    for (const [owner, stack] of Object.entries(table.stacks)) {
      const index = stack.findIndex((item) => item.uid === uid);
      if (index >= 0) return { front, owner, index };
    }
  }
  return null;
}

/** The cards that no other card covers. */
export function listUncovered<Item extends TableCard>(
  fronts: readonly FrontTable<Item>[],
  filter: (item: Item, place: Place) => boolean = () => true,
): Item[] {
  return fronts.flatMap((table, front) =>
    Object.entries(table.stacks).flatMap(([owner, stack]) => {
      const index = stack.length - 1;
      const item = stack[index];
      return item && filter(item, { front, owner, index }) ? [item] : [];
    }),
  );
}
