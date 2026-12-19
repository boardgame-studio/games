import type { PlayerId, Random } from '@boardgame-studio/game-sdk';
import { createTestMatch, shuffleHidden } from '@boardgame-studio/testkit';
import game, { findPlace, type CardId, type Front, type State } from '../src/rules/index.js';

/** A card on the table: `sky-1` lies face up, `~sky-1` face down. */
type Spec = CardId | `~${CardId}`;

export interface Start {
  readonly order?: readonly Front[];
  /** The stacks of each player, one for each front, from the bottom to the top. */
  readonly ana?: readonly (readonly Spec[])[];
  readonly boris?: readonly (readonly Spec[])[];
  readonly hands?: { readonly ana?: readonly CardId[]; readonly boris?: readonly CardId[] };
  readonly deck?: readonly CardId[];
  readonly change?: Partial<State>;
}

/** Ana is the first player and plays next. Cards get their uid in the order of the specs. */
export function startWith({
  order = ['sky', 'ground', 'sea'],
  ana = [],
  boris = [],
  hands = {},
  deck = [],
  change = {},
}: Start = {}) {
  return createTestMatch(game, {
    players: ['ana', 'boris'],
    from: (state): State => {
      let uid = 1;
      const stack = (specs: readonly Spec[] = []) =>
        specs.map((spec) => ({
          uid: uid++,
          card: spec.replace('~', '') as CardId,
          faceUp: !spec.startsWith('~'),
        }));
      const fronts = order.map((front, index) => ({
        front,
        stacks: { ana: stack(ana[index]), boris: stack(boris[index]) },
        supplies: { ana: 0, boris: 0 },
      }));
      return {
        ...state,
        first: 'ana',
        turn: 'ana',
        fronts,
        hands: { ana: hands.ana ?? ['sky-6'], boris: hands.boris ?? ['ground-6'] },
        deck,
        revealed: [],
        nextUid: uid,
        ...change,
      };
    },
  });
}

/** The uid of a card on the table. */
export function uidOf(state: State, id: CardId): number {
  for (const table of state.fronts) {
    for (const stack of Object.values(table.stacks)) {
      const item = stack.find(({ card }) => card === id);
      if (item) return item.uid;
    }
  }
  throw new Error(`"${id}" is not on the table.`);
}

/** Where a card lies, and whether it is face up. */
export function whereIs(state: State, id: CardId) {
  const uid = uidOf(state, id);
  const place = findPlace(state.fronts, uid);
  const item = place && state.fronts[place.front]?.stacks[place.owner]?.[place.index];
  return { ...place, faceUp: item?.faceUp };
}

/** The cards of this battle that the player cannot see. */
export function getHiddenCards(state: State, playerId: PlayerId): CardId[] {
  const other = state.players.find((id) => id !== playerId) ?? playerId;
  const hand = (state.hands[other] ?? []).filter((id) => !state.revealed.includes(id));
  const faceDown = state.fronts.flatMap((table) =>
    (table.stacks[other] ?? []).filter(({ faceUp }) => !faceUp).map(({ card }) => card),
  );
  const steps = state.tasks.flatMap((task) =>
    task.kind === 'step' &&
    task.step.player === other &&
    (task.step.type === 'place' || task.step.type === 'exchange') &&
    task.step.card
      ? [task.step.card]
      : [],
  );
  return [...state.deck, ...hand, ...faceDown, ...steps];
}

/** Exchanges the cards that the player cannot see. */
export function changeHiddenCards(state: State, playerId: PlayerId, random: Random): State {
  const other = state.players.find((id) => id !== playerId) ?? playerId;
  const exchange = shuffleHidden(getHiddenCards(state, playerId), random);
  const swap = (id: CardId) => exchange([id])[0] ?? id;
  return {
    ...state,
    deck: exchange(state.deck),
    hands: {
      ...state.hands,
      [other]: (state.hands[other] ?? []).map((id) =>
        state.revealed.includes(id) ? id : swap(id),
      ),
    },
    fronts: state.fronts.map((table) => ({
      ...table,
      stacks: {
        ...table.stacks,
        [other]: (table.stacks[other] ?? []).map((item) =>
          item.faceUp ? item : { ...item, card: swap(item.card) },
        ),
      },
    })),
    tasks: state.tasks.map((task) =>
      task.kind === 'step' &&
      task.step.player === other &&
      (task.step.type === 'place' || task.step.type === 'exchange') &&
      task.step.card
        ? { ...task, step: { ...task.step, card: swap(task.step.card) } }
        : task,
    ),
  };
}
