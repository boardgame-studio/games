type PlayerId = string;
import {
  FRONT_NAMES,
  isMe,
  type BattleRecord,
  type CardId,
  type Event,
  type FrontView,
  type View,
} from 'three-fronts/rules';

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
  // A closed hand shrinks from its end, and grows there: the other commander's, and for someone who
  // watches the near one too.
  const rival = next.players.find((id) => id !== me) ?? me;
  let rivalHand = previous.handSizes[rival] ?? 0;
  let nearHand = previous.handSizes[me] ?? 0;
  const nearKey = (card: CardId | null) =>
    next.isWatching ? `hand-${String(nearHand)}` : card === null ? null : `hand-${card}`;
  for (const event of events) {
    switch (event.type) {
      case 'PLAYED': {
        if (event.player === me) {
          nearHand = Math.max(nearHand - 1, 0);
          const from = nearKey(event.card);
          if (from) origins.set(tableKey(event.uid), from);
        } else {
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
        if (event.player === me) {
          const to = nearKey(event.card);
          if (to) origins.set(to, tableKey(event.uid));
          nearHand += 1;
        } else {
          origins.set(otherKey(rivalHand), tableKey(event.uid));
          rivalHand += 1;
        }
        break;
      }
      case 'DREW':
        if (event.player === me) nearHand += event.cards.length;
        else rivalHand += event.cards.length;
        break;
      case 'GAVE':
        if (event.player === me) {
          nearHand = Math.max(nearHand - 1, 0);
          rivalHand += 1;
        } else {
          rivalHand = Math.max(rivalHand - 1, 0);
          nearHand += 1;
        }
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
  view: View,
  names: Readonly<Record<PlayerId, string>>,
): { readonly title: string; readonly detail: string; readonly isMine: boolean } {
  // The near side has its own colour, also for someone who watches.
  const isMine = record.winner === view.me;
  const who = isMe(view, record.winner)
    ? 'You win'
    : `${names[record.winner] ?? record.winner} wins`;
  const points = `${String(record.points)} point${record.points === 1 ? '' : 's'}`;
  const loser = view.players.find((id) => id !== record.winner) ?? '';
  const detail =
    record.how === 'withdrawal'
      ? `${isMe(view, loser) ? 'You' : (names[loser] ?? loser)} withdrew.`
      : 'Held the most fronts.';
  return { title: `Battle ${String(record.battle)}: ${who} ${points}`, detail, isMine };
}

/** "Sky: you 5, Boris 2, you hold it". Someone who watches reads both names. */
export function describeFront(
  view: View,
  table: FrontView,
  names: Readonly<Record<PlayerId, string>>,
): string {
  const who = (id: PlayerId) => (isMe(view, id) ? 'you' : (names[id] ?? id));
  const order = [view.me, ...view.players.filter((id) => id !== view.me)];
  const strengths = order.map((id) => `${who(id)} ${String(table.strength[id] ?? 0)}`);
  const holds = isMe(view, table.controller) ? 'hold' : 'holds';
  return `${FRONT_NAMES[table.front]}: ${strengths.join(', ')}, ${who(table.controller)} ${holds} it`;
}

/** "If you withdraw now, Boris gets 6 points.", for the near commander. */
export function describeWithdrawal(
  view: View,
  points: number,
  names: Readonly<Record<PlayerId, string>>,
): string {
  const rival = view.players.find((id) => id !== view.me) ?? view.me;
  const who = view.isWatching ? `${names[view.me] ?? view.me} withdraws` : 'you withdraw';
  return `If ${who} now, ${names[rival] ?? rival} gets ${String(points)} point${points === 1 ? '' : 's'}.`;
}

/** The line with the points: "Battle 2 · You 6 – 4 Boris · to 12 · you are 1st". */
export function describeScore(view: View, names: Readonly<Record<PlayerId, string>>): string {
  const rival = view.players.find((id) => id !== view.me) ?? view.me;
  const near = names[view.me] ?? view.me;
  const place = view.first === view.me ? '1st' : '2nd';
  return [
    `Battle ${String(view.battle)}`,
    `${view.isWatching ? near : 'You'} ${String(view.scores[view.me] ?? 0)} – ${String(view.scores[rival] ?? 0)} ${names[rival] ?? rival}`,
    `to ${String(view.target)}`,
    `${view.isWatching ? `${near} is` : 'you are'} ${place}`,
  ].join(' · ');
}
