type PlayerId = string;
import type { BattleRecord, Event, View } from 'three-fronts/rules';

/** How a card that leaves the table goes. */
export type Exit = 'destroyed' | 'to-hand' | 'away';

/**
 * What moves between two views, read from the events between them. Every client animates the same
 * story with its own means.
 */
export interface Motion {
  /** Where a new card comes from: the key of a card of the old layout, by the key of the new card. */
  readonly origins: ReadonlyMap<string, string>;
  /** How each card of the old layout that is gone leaves, by its key. */
  readonly exits: ReadonlyMap<string, Exit>;
  /** The cards that turn over, by their keys. */
  readonly flips: ReadonlySet<string>;
  /** The fronts that changed hands, with their new holders, by the index of the front. */
  readonly captured: ReadonlyMap<number, PlayerId>;
  /** The fronts where a strength changed, by their indexes. */
  readonly shifted: ReadonlySet<number>;
  /** The battle that ended, if one did. */
  readonly battle: BattleRecord | null;
}

export const NO_MOTION: Motion = {
  origins: new Map(),
  exits: new Map(),
  flips: new Set(),
  captured: new Map(),
  shifted: new Set(),
  battle: null,
};

const tableKey = (uid: number) => `card-${String(uid)}`;
const otherKey = (index: number) => `other-${String(index)}`;

/**
 * Reads what moved from one view to the next. `before` lists the keys of the cards that the old
 * layout had, so that a card can come only from a place that was there.
 */
export function planMotion(
  previous: View | null,
  next: View,
  events: readonly Event[],
  before: ReadonlySet<string>,
): Motion {
  const battle = events.flatMap((event) => (event.type === 'BATTLE_ENDED' ? [event.record] : []));
  // A new battle lays out a new table: nothing on it comes from the old one.
  if (!previous || events.some(({ type }) => type === 'BATTLE_STARTED')) {
    return { ...NO_MOTION, battle: battle.at(-1) ?? null };
  }
  const me = next.me;
  const origins = new Map<string, string>();
  const exits = new Map<string, Exit>();
  const flips = new Set<string>();
  // The other commander's hand shrinks from its end, and grows there.
  const rival = next.players.find((id) => id !== me) ?? me;
  let rivalHand = previous.handSizes[rival] ?? 0;
  for (const event of events) {
    switch (event.type) {
      case 'PLAYED': {
        if (event.player === me && event.card !== null) {
          origins.set(tableKey(event.uid), `hand-${event.card}`);
        } else if (event.player !== me) {
          rivalHand = Math.max(rivalHand - 1, 0);
          origins.set(tableKey(event.uid), otherKey(rivalHand));
        }
        break;
      }
      case 'FLIPPED':
        flips.add(tableKey(event.uid));
        break;
      case 'DESTROYED':
        exits.set(tableKey(event.uid), 'destroyed');
        break;
      case 'RETURNED': {
        exits.set(tableKey(event.uid), 'to-hand');
        if (event.player === me && event.card !== null) {
          origins.set(`hand-${event.card}`, tableKey(event.uid));
        } else if (event.player !== me) {
          origins.set(otherKey(rivalHand), tableKey(event.uid));
          rivalHand += 1;
        }
        break;
      }
      case 'DREW':
        if (event.player !== me) rivalHand += event.cards.length;
        break;
      case 'GAVE':
        if (event.player !== me) rivalHand = Math.max(rivalHand - 1, 0);
        else rivalHand += 1;
        break;
      default:
        break;
    }
  }
  // A card can only come from a place that the old layout had.
  for (const [key, from] of origins) if (!before.has(from)) origins.delete(key);

  const captured = new Map<number, PlayerId>();
  const shifted = new Set<number>();
  next.fronts.forEach((table, index) => {
    const old = previous.fronts[index];
    if (!old || old.front !== table.front) return;
    if (old.controller !== table.controller) captured.set(index, table.controller);
    if (next.players.some((id) => (old.strength[id] ?? 0) !== (table.strength[id] ?? 0))) {
      shifted.add(index);
    }
  });
  return { origins, exits, flips, captured, shifted, battle: battle.at(-1) ?? null };
}

/** The share of a front's strength that the viewer has, from 0 to 1, or a half when both are 0. */
export function shareOf(strength: Readonly<Record<PlayerId, number>>, me: PlayerId): number {
  const mine = Math.max(strength[me] ?? 0, 0);
  const total = Object.values(strength).reduce((sum, value) => sum + Math.max(value, 0), 0);
  return total === 0 ? 0.5 : mine / total;
}

/** The words of the banner at the end of a battle: "Battle 2: you win 3 points". */
export function describeBattle(
  record: BattleRecord,
  me: PlayerId,
  names: Readonly<Record<PlayerId, string>>,
): { readonly title: string; readonly detail: string; readonly isMine: boolean } {
  const isMine = record.winner === me;
  const who = isMine ? 'You win' : `${names[record.winner] ?? record.winner} wins`;
  const points = `${String(record.points)} point${record.points === 1 ? '' : 's'}`;
  const loser = Object.keys(names).find((id) => id !== record.winner);
  const detail =
    record.how === 'withdrawal'
      ? `${loser === me ? 'You' : (names[loser ?? ''] ?? 'The other commander')} withdrew.`
      : 'Held the most fronts.';
  return { title: `Battle ${String(record.battle)}: ${who} ${points}`, detail, isMine };
}
