import {
  accept,
  defineGame,
  reject,
  z,
  SPECTATOR_ID,
  type GameResult,
  type PlayerId,
  type Random,
  type TransitionResult,
} from '@boardgame-studio/sdk';
import {
  CARDS,
  FRONTS,
  getCard,
  getWithdrawalPoints,
  isInstant,
  MODES,
  BATTLE_POINTS,
  type Ability,
  type CardId,
  type Front,
  type Mode,
} from './cards.js';
import {
  abilityOf,
  anybodyHas,
  findPlace,
  getCardStrength,
  getController,
  getFrontStrength,
  hasOngoing,
  isAdjacent,
  listUncovered,
  type FrontTable,
  type Place,
  type TableCard,
} from './table.js';
import type { BattleRecord, Event } from './events.js';

export * from './cards.js';
export type { BattleRecord, Event } from './events.js';
export * from './table.js';
export { describeCard, describeEvent } from './log.js';

const CARD_IDS = CARDS.map(({ id }) => id) as [CardId, ...CardId[]];

const optionsSchema = z
  .object({
    mode: z
      .union([
        z.literal('standard').meta({ title: 'Standard: 3 fronts, 6 cards, to 12 points' }),
        z.literal('epic').meta({ title: 'Epic: 5 fronts, 10 cards, to 6 points' }),
      ])
      .default('standard')
      .meta({ title: 'Mode' }),
    fronts: z
      .union([
        z.literal('base').meta({ title: 'Sky, Ground and Sea' }),
        z.literal('expansion').meta({ title: 'Council, Market and Shadows' }),
        z.literal('random').meta({ title: 'Three at random' }),
      ])
      .default('base')
      .meta({
        title: 'Fronts',
        description: 'For Standard mode. Epic mode uses five fronts at random.',
      }),
  })
  .prefault({});
export type Options = z.infer<typeof optionsSchema>;

const card = z.enum(CARD_IDS);
const index = z.int().min(0);
const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('DEPLOY'), card, front: index }),
  z.object({ type: z.literal('IMPROVISE'), card, front: index }),
  z.object({ type: z.literal('WITHDRAW') }),
  z.object({ type: z.literal('FLIP'), uid: index }),
  z.object({ type: z.literal('PLACE'), front: index }),
  z.object({ type: z.literal('MOVE'), uid: index, front: index }),
  z.object({ type: z.literal('RETURN'), uid: index }),
  z.object({ type: z.literal('DESTROY'), uid: index }),
  z.object({ type: z.literal('COURIER') }),
  z.object({ type: z.literal('BARGAIN'), card, uid: index }),
  z.object({ type: z.literal('GIVE') }),
  z.object({ type: z.literal('KEEP') }),
  z.object({ type: z.literal('SALVAGE'), uid: index }),
  z.object({ type: z.literal('REVEAL'), card }),
  z.object({ type: z.literal('SUPPLY'), front: index }),
  z.object({ type: z.literal('MIMIC'), uid: index }),
  z.object({ type: z.literal('NAME'), card }),
  z.object({ type: z.literal('WATCH'), card, uid: index }),
  z.object({ type: z.literal('SKIP') }),
]);
export type Command = z.infer<typeof commandSchema>;

/** A choice that an ability asks of a player. `card` is `null` for a player who may not see it. */
export type Step =
  | {
      readonly type: 'flip';
      readonly player: PlayerId;
      /** Adjacent to `front`, anywhere, or only the player's own cards. */
      readonly scope: 'adjacent' | 'any' | 'own';
      readonly front: number;
    }
  | {
      readonly type: 'place';
      readonly player: PlayerId;
      readonly card: CardId | null;
      readonly front: number;
    }
  | { readonly type: 'ferry'; readonly player: PlayerId }
  | { readonly type: 'recall'; readonly player: PlayerId }
  | { readonly type: 'play'; readonly player: PlayerId }
  | { readonly type: 'sacrifice'; readonly player: PlayerId; readonly source: number }
  | { readonly type: 'destroy'; readonly player: PlayerId }
  | {
      readonly type: 'courier';
      readonly player: PlayerId;
      readonly courier: number;
      readonly front: number;
    }
  | { readonly type: 'bargain'; readonly player: PlayerId }
  | { readonly type: 'exchange'; readonly player: PlayerId; readonly card: CardId | null }
  | { readonly type: 'salvage'; readonly player: PlayerId }
  | { readonly type: 'levy'; readonly player: PlayerId }
  | { readonly type: 'stockpile'; readonly player: PlayerId; readonly except: number | null }
  | {
      readonly type: 'mimic';
      readonly player: PlayerId;
      readonly source: number;
      readonly front: number;
    }
  | { readonly type: 'disarm'; readonly player: PlayerId }
  | { readonly type: 'show'; readonly player: PlayerId; readonly to: PlayerId }
  | { readonly type: 'watch'; readonly player: PlayerId; readonly shown: number };

/** Work that waits: a choice of a player, or something that happens after the choices above it. */
export type Task =
  | { readonly kind: 'step'; readonly step: Step }
  | {
      readonly kind: 'courier-check';
      readonly player: PlayerId;
      readonly front: number;
      readonly uid: number;
    }
  | { readonly kind: 'end-turn' };

export interface State {
  readonly mode: Mode;
  readonly players: readonly PlayerId[];
  readonly battle: number;
  /** The first player of this battle, who wins ties. */
  readonly first: PlayerId;
  readonly turn: PlayerId;
  readonly scores: Readonly<Record<PlayerId, number>>;
  readonly fronts: readonly FrontTable<TableCard & { readonly card: CardId }>[];
  readonly hands: Readonly<Record<PlayerId, readonly CardId[]>>;
  /** The top card is the first one. Destroyed cards go to the bottom. */
  readonly deck: readonly CardId[];
  /** Cards in a hand that both players know. */
  readonly revealed: readonly CardId[];
  /** The players whose next card may go face up to any front. */
  readonly paradrop: readonly PlayerId[];
  /** A revealed card that the player must play face down next. */
  readonly forced: Readonly<Record<PlayerId, CardId | null>>;
  readonly tasks: readonly Task[];
  readonly nextUid: number;
  readonly history: readonly BattleRecord[];
  readonly winner: PlayerId | null;
}

export function otherPlayer(
  { players }: { readonly players: readonly PlayerId[] },
  id: PlayerId,
): PlayerId {
  return players.find((player) => player !== id) ?? id;
}

/** The fronts of the first battle, in their order from left to right. */
function chooseFronts({ mode, fronts }: Options, random: Random): Front[] {
  if (mode === 'epic') return random.shuffle(FRONTS).slice(0, MODES.epic.fronts);
  if (fronts === 'base') return random.shuffle(['sky', 'ground', 'sea']);
  if (fronts === 'expansion') return random.shuffle(['council', 'market', 'shadows']);
  return random.shuffle(FRONTS).slice(0, MODES.standard.fronts);
}

function startBattle(
  state: Omit<State, 'fronts' | 'hands' | 'deck' | 'tasks'> & { readonly order: readonly Front[] },
  random: Random,
): { state: State; event: Event } {
  const { order, ...rest } = state;
  const deck = random.shuffle(
    CARDS.filter((item) => order.includes(item.front)).map(({ id }) => id),
  );
  const size = MODES[state.mode].hand;
  const [first, second] = [state.first, otherPlayer(state, state.first)];
  const empty = Object.fromEntries(state.players.map((id) => [id, []]));
  const zero = Object.fromEntries(state.players.map((id) => [id, 0]));
  return {
    state: {
      ...rest,
      turn: first,
      fronts: order.map((front) => ({ front, stacks: empty, supplies: zero })),
      hands: { [first]: deck.slice(0, size), [second]: deck.slice(size, 2 * size) },
      deck: deck.slice(2 * size),
      revealed: [],
      paradrop: [],
      forced: Object.fromEntries(state.players.map((id) => [id, null])),
      tasks: [],
    },
    event: { type: 'BATTLE_STARTED', battle: state.battle, first, fronts: order },
  };
}

function setup({
  players,
  options,
  random,
}: {
  readonly players: readonly PlayerId[];
  readonly options: Options;
  readonly random: Random;
}): State {
  const first = players[0] ?? '';
  return startBattle(
    {
      mode: options.mode,
      players,
      battle: 1,
      first,
      turn: first,
      scores: Object.fromEntries(players.map((id) => [id, 0])),
      revealed: [],
      paradrop: [],
      forced: {},
      nextUid: 1,
      history: [],
      winner: null,
      order: chooseFronts(options, random),
    },
    random,
  ).state;
}

function getActivePlayers(state: State): readonly PlayerId[] {
  if (state.winner !== null) return [];
  const top = state.tasks.at(-1);
  if (top?.kind === 'step') return [top.step.player];
  return [state.turn];
}

// ---------------------------------------------------------------------------------------------
// The view

export interface ViewCard extends TableCard {
  /** The strength with all abilities. Every player may know it, also of a face-down card. */
  readonly strength: number;
}

export interface FrontView extends FrontTable<ViewCard> {
  readonly strength: Readonly<Record<PlayerId, number>>;
  readonly controller: PlayerId;
}

export interface View {
  /** The player at the near side of the table. For someone who watches it is the first player. */
  readonly me: PlayerId;
  /** The view belongs to someone without a seat, so `me` is not the one who looks at it. */
  readonly isWatching: boolean;
  readonly mode: Mode;
  readonly players: readonly PlayerId[];
  readonly battle: number;
  readonly first: PlayerId;
  readonly turn: PlayerId;
  readonly scores: Readonly<Record<PlayerId, number>>;
  readonly target: number;
  readonly fronts: readonly FrontView[];
  /** The cards in the viewer's hand. */
  readonly hand: readonly CardId[];
  readonly handSizes: Readonly<Record<PlayerId, number>>;
  /** The cards in each hand that both players know. */
  readonly revealed: Readonly<Record<PlayerId, readonly CardId[]>>;
  readonly deckSize: number;
  readonly paradrop: readonly PlayerId[];
  readonly forced: Readonly<Record<PlayerId, CardId | null>>;
  readonly tasks: readonly Task[];
  /** The cards of this battle whose place the viewer does not know. */
  readonly unknown: readonly CardId[];
  readonly history: readonly BattleRecord[];
  readonly winner: PlayerId | null;
}

/** Whether the player is the one who looks at the view, so that a client says "you". */
export function isMe(view: Pick<View, 'me' | 'isWatching'>, playerId: PlayerId): boolean {
  return !view.isWatching && playerId === view.me;
}

function getPlayerView(state: State, playerId: PlayerId): View {
  const players = state.players;
  const [first, second] = [state.first, otherPlayer(state, state.first)];
  const hidden = state.fronts.map((table) => ({
    ...table,
    stacks: Object.fromEntries(
      Object.entries(table.stacks).map(([owner, stack]) => [
        owner,
        stack.map((item) => ({
          uid: item.uid,
          card: item.faceUp || owner === playerId ? item.card : null,
          faceUp: item.faceUp,
        })),
      ]),
    ),
  }));
  const fronts: FrontView[] = hidden.map((table, front) => ({
    ...table,
    stacks: Object.fromEntries(
      Object.entries(table.stacks).map(([owner, stack]) => [
        owner,
        stack.map((item, at) => ({
          ...item,
          strength: getCardStrength(state.fronts, state.mode, { front, owner, index: at }),
        })),
      ]),
    ),
    strength: Object.fromEntries(
      players.map((id) => [id, getFrontStrength(state.fronts, state.mode, id, front)]),
    ),
    controller: getController(state.fronts, state.mode, first, second, front),
  }));
  const hand = state.hands[playerId] ?? [];
  const known = new Set<CardId>([...hand, ...state.revealed]);
  for (const table of hidden) {
    for (const stack of Object.values(table.stacks)) {
      for (const item of stack) if (item.card !== null) known.add(item.card);
    }
  }
  const tasks = state.tasks.map((task): Task => {
    if (task.kind !== 'step' || task.step.player === playerId) return task;
    const { step } = task;
    if (step.type === 'place' || step.type === 'exchange')
      return { kind: 'step', step: { ...step, card: null } };
    return task;
  });
  for (const task of state.tasks) {
    if (
      task.kind === 'step' &&
      task.step.player === playerId &&
      'card' in task.step &&
      task.step.card
    ) {
      known.add(task.step.card);
    }
  }
  const order = state.fronts.map(({ front }) => front);
  return {
    // The table of someone who watches is drawn from the side of the first player.
    me: playerId === SPECTATOR_ID ? (state.players[0] ?? playerId) : playerId,
    isWatching: playerId === SPECTATOR_ID,
    mode: state.mode,
    players,
    battle: state.battle,
    first: state.first,
    turn: state.turn,
    scores: state.scores,
    target: MODES[state.mode].target,
    fronts,
    hand,
    handSizes: Object.fromEntries(players.map((id) => [id, state.hands[id]?.length ?? 0])),
    revealed: Object.fromEntries(
      players.map((id) => [
        id,
        (state.hands[id] ?? []).filter((item) => state.revealed.includes(item)),
      ]),
    ),
    deckSize: state.deck.length,
    paradrop: state.paradrop,
    forced: state.forced,
    tasks,
    unknown: CARDS.filter((item) => order.includes(item.front) && !known.has(item.id)).map(
      ({ id }) => id,
    ),
    history: state.history,
    winner: state.winner,
  };
}

// ---------------------------------------------------------------------------------------------
// Legal commands, from what the player knows

/**
 * What the list of legal commands depends on. A view has it, and so does a state, so that the rules
 * and the bots need not build a whole view for each move.
 */
export interface Situation {
  readonly me: PlayerId;
  readonly mode: Mode;
  readonly turn: PlayerId;
  readonly fronts: readonly FrontTable[];
  readonly hand: readonly CardId[];
  readonly paradrop: readonly PlayerId[];
  readonly forced: Readonly<Record<PlayerId, CardId | null>>;
  readonly tasks: readonly Task[];
  readonly winner: PlayerId | null;
}

/** The situation of a player in a state. It may hold hidden cards, so it must not leave the rules. */
export function getSituation(state: State, playerId: PlayerId): Situation {
  return {
    me: playerId,
    mode: state.mode,
    turn: state.turn,
    fronts: state.fronts,
    hand: state.hands[playerId] ?? [],
    paradrop: state.paradrop,
    forced: state.forced,
    tasks: state.tasks,
    winner: state.winner,
  };
}

/** Why a card may go face up to a front, or `null` when it may not. */
export function getDeployReason(
  situation: Pick<Situation, 'mode' | 'paradrop' | 'fronts'>,
  player: PlayerId,
  id: CardId,
  front: number,
): 'matching' | 'paradrop' | 'airfield' | 'trade-route' | null {
  const target = situation.fronts[front];
  if (!target) return null;
  const item = getCard(id);
  if (item.front === target.front) return 'matching';
  if (situation.paradrop.includes(player)) return 'paradrop';
  if (
    item.strength <= 3 &&
    hasOngoing(situation.fronts, situation.mode, player, 'airfield', front)
  ) {
    return 'airfield';
  }
  if (hasOngoing(situation.fronts, situation.mode, player, 'trade-route', front))
    return 'trade-route';
  return null;
}

function listPlays(view: Situation): Command[] {
  const forced = view.forced[view.me];
  if (forced && view.hand.includes(forced)) {
    return view.fronts.map((_table, front) => ({ type: 'IMPROVISE', card: forced, front }));
  }
  // What opens a front to other cards is the same for the whole hand.
  const open = view.fronts.map((table, front) => ({
    front: table.front,
    all:
      view.paradrop.includes(view.me) ||
      hasOngoing(view.fronts, view.mode, view.me, 'trade-route', front),
    weak: hasOngoing(view.fronts, view.mode, view.me, 'airfield', front),
  }));
  const plays: Command[] = [];
  for (const id of view.hand) {
    const item = getCard(id);
    for (const [front, target] of open.entries()) {
      if (item.front === target.front || target.all || (target.weak && item.strength <= 3)) {
        plays.push({ type: 'DEPLOY', card: id, front });
      }
      plays.push({ type: 'IMPROVISE', card: id, front });
    }
  }
  return plays;
}

const uncoveredWhere = (view: Situation, filter: (item: TableCard, place: Place) => boolean) =>
  listUncovered(view.fronts, filter);

const ownCards = (view: Situation) =>
  view.fronts.flatMap((table, front) =>
    (table.stacks[view.me] ?? []).map((item) => ({ item, front })),
  );

function listStepActions(view: Situation, step: Step): Command[] {
  const skip: Command = { type: 'SKIP' };
  switch (step.type) {
    case 'flip': {
      const targets = uncoveredWhere(view, (_item, { front, owner }) =>
        step.scope === 'any'
          ? true
          : step.scope === 'own'
            ? owner === view.me
            : isAdjacent(front, step.front),
      );
      return targets.map(({ uid }) => ({ type: 'FLIP', uid }));
    }
    case 'place':
      return view.fronts.flatMap((_table, front) =>
        isAdjacent(front, step.front) ? [{ type: 'PLACE' as const, front }] : [],
      );
    case 'ferry':
      return [
        ...ownCards(view).flatMap(({ item, front }) =>
          view.fronts.flatMap((_table, to) =>
            to === front ? [] : [{ type: 'MOVE' as const, uid: item.uid, front: to }],
          ),
        ),
        skip,
      ];
    case 'recall':
      return [
        ...ownCards(view)
          .filter(({ item }) => !item.faceUp)
          .map(({ item }) => ({ type: 'RETURN' as const, uid: item.uid })),
        skip,
      ];
    case 'play':
      return listPlays(view);
    case 'sacrifice':
      return [
        ...ownCards(view)
          .filter(({ item }) => item.uid !== step.source)
          .map(({ item }) => ({ type: 'DESTROY' as const, uid: item.uid })),
        skip,
      ];
    case 'destroy':
      return uncoveredWhere(view, () => true).map(({ uid }) => ({ type: 'DESTROY', uid }));
    case 'courier':
      return [{ type: 'COURIER' }, skip];
    case 'bargain':
      return [
        ...view.hand.flatMap((id) =>
          uncoveredWhere(
            view,
            (_item, place) =>
              getCardStrength(view.fronts, view.mode, place) <= getCard(id).strength,
          ).map(({ uid }) => ({
            type: 'BARGAIN' as const,
            card: id,
            uid,
          })),
        ),
        skip,
      ];
    case 'exchange':
      return [{ type: 'GIVE' }, { type: 'KEEP' }];
    case 'salvage':
      return uncoveredWhere(view, (_item, { owner }) => owner === view.me).map(({ uid }) => ({
        type: 'SALVAGE',
        uid,
      }));
    case 'levy':
      return [
        ...view.hand
          .filter((id) => view.fronts.some((table) => table.front === getCard(id).front))
          .map((id) => ({ type: 'REVEAL' as const, card: id })),
        skip,
      ];
    case 'stockpile':
      return view.fronts.flatMap((_table, front) =>
        front === step.except ? [] : [{ type: 'SUPPLY' as const, front }],
      );
    case 'mimic':
      return uncoveredWhere(view, (item) => {
        const ability = abilityOf(item);
        return item.uid !== step.source && isInstant(ability) && ability !== 'mimic';
      }).map(({ uid }) => ({ type: 'MIMIC', uid }));
    case 'disarm':
      // Any card of the battle may be named, so the list tells nothing.
      return view.fronts.flatMap((table) =>
        CARDS.filter((item) => item.front === table.front).map(({ id }) => ({
          type: 'NAME' as const,
          card: id,
        })),
      );
    case 'show':
      return view.hand.map((id) => ({ type: 'REVEAL', card: id }));
    case 'watch':
      return [
        ...view.hand
          .filter((id) => getCard(id).strength < step.shown)
          .flatMap((id) =>
            uncoveredWhere(view, (item) => item.faceUp).map(({ uid }) => ({
              type: 'WATCH' as const,
              card: id,
              uid,
            })),
          ),
        skip,
      ];
  }
}

function getAvailableActions(view: Situation, playerId: PlayerId): readonly Command[] {
  if (view.winner !== null || view.me !== playerId) return [];
  const top = view.tasks.at(-1);
  if (top?.kind === 'step')
    return top.step.player === playerId ? listStepActions(view, top.step) : [];
  if (top || view.turn !== playerId) return [];
  return [...listPlays(view), { type: 'WITHDRAW' }];
}

// ---------------------------------------------------------------------------------------------
// Changes of the state

type BoardCard = State['fronts'][number]['stacks'][string][number];

interface Change {
  state: State;
  readonly events: Event[];
  readonly random: Random;
}

const frontAt = (state: State, front: number): Front => state.fronts[front]?.front ?? 'sky';

function setStack(
  state: State,
  front: number,
  owner: PlayerId,
  stack: readonly BoardCard[],
): State {
  return {
    ...state,
    fronts: state.fronts.map((table, at) =>
      at === front ? { ...table, stacks: { ...table.stacks, [owner]: stack } } : table,
    ),
  };
}

function pushTask(change: Change, task: Task): void {
  change.state = { ...change.state, tasks: [...change.state.tasks, task] };
}

function pushStep(change: Change, step: Step): void {
  pushTask(change, { kind: 'step', step });
}

function addSupplies(change: Change, player: PlayerId, front: number, count: number): void {
  if (count <= 0) return;
  const { state } = change;
  change.state = {
    ...state,
    fronts: state.fronts.map((table, at) =>
      at === front
        ? {
            ...table,
            supplies: { ...table.supplies, [player]: (table.supplies[player] ?? 0) + count },
          }
        : table,
    ),
  };
  change.events.push({ type: 'SUPPLIED', player, front, at: frontAt(change.state, front), count });
}

function draw(change: Change): CardId | null {
  const [top, ...rest] = change.state.deck;
  if (top === undefined) return null;
  change.state = { ...change.state, deck: rest };
  return top;
}

function addToHand(change: Change, player: PlayerId, ids: readonly CardId[]): void {
  const { state } = change;
  change.state = {
    ...state,
    hands: { ...state.hands, [player]: [...(state.hands[player] ?? []), ...ids] },
  };
}

function reveal(change: Change, player: PlayerId, id: CardId): void {
  if (!change.state.revealed.includes(id)) {
    change.state = { ...change.state, revealed: [...change.state.revealed, id] };
  }
  change.events.push({ type: 'REVEALED', player, card: id });
}

/** Takes a card from the table and returns it. */
function lift(
  change: Change,
  uid: number,
): { item: BoardCard; owner: PlayerId; front: number } | null {
  const place = findPlace(change.state.fronts, uid);
  if (!place) return null;
  const stack = change.state.fronts[place.front]?.stacks[place.owner] ?? [];
  const item = stack[place.index];
  if (!item) return null;
  change.state = setStack(
    change.state,
    place.front,
    place.owner,
    stack.filter((_other, at) => at !== place.index),
  );
  return { item, owner: place.owner, front: place.front };
}

function putOnTop(change: Change, owner: PlayerId, front: number, item: BoardCard): void {
  const stack = change.state.fronts[front]?.stacks[owner] ?? [];
  change.state = setStack(change.state, front, owner, [...stack, item]);
}

function destroy(change: Change, uid: number): void {
  const lifted = lift(change, uid);
  if (!lifted) return;
  change.state = { ...change.state, deck: [...change.state.deck, lifted.item.card] };
  change.events.push({
    type: 'DESTROYED',
    owner: lifted.owner,
    uid,
    card: lifted.item.faceUp ? lifted.item.card : null,
  });
}

function flip(change: Change, uid: number): void {
  const place = findPlace(change.state.fronts, uid);
  if (!place) return;
  const stack = change.state.fronts[place.front]?.stacks[place.owner] ?? [];
  const item = stack[place.index];
  if (!item) return;
  const flipped = { ...item, faceUp: !item.faceUp };
  change.state = setStack(
    change.state,
    place.front,
    place.owner,
    stack.map((other, at) => (at === place.index ? flipped : other)),
  );
  change.events.push({
    type: 'FLIPPED',
    owner: place.owner,
    uid,
    card: item.card,
    faceUp: flipped.faceUp,
  });
  const { ability } = getCard(item.card);
  if (flipped.faceUp && isInstant(ability)) {
    startAbility(change, ability, place.owner, { uid, front: place.front });
  }
}

/** Starts an instant ability. Choices go on the list of tasks, the rest happens at once. */
function startAbility(
  change: Change,
  ability: Ability,
  owner: PlayerId,
  source: { readonly uid: number; readonly front: number },
): void {
  const opponent = otherPlayer(change.state, owner);
  switch (ability) {
    case 'paradrop':
      if (!change.state.paradrop.includes(owner)) {
        change.state = { ...change.state, paradrop: [...change.state.paradrop, owner] };
      }
      return;
    case 'flank':
      pushStep(change, { type: 'flip', player: owner, scope: 'adjacent', front: source.front });
      return;
    case 'ambush':
      pushStep(change, { type: 'flip', player: owner, scope: 'any', front: source.front });
      return;
    case 'reserves': {
      const drawn = draw(change);
      if (drawn) {
        change.events.push({ type: 'DREW', player: owner, cards: [drawn] });
        pushStep(change, { type: 'place', player: owner, card: drawn, front: source.front });
      }
      return;
    }
    case 'sabotage':
      pushStep(change, { type: 'flip', player: opponent, scope: 'own', front: source.front });
      pushStep(change, { type: 'flip', player: owner, scope: 'own', front: source.front });
      return;
    case 'ferry':
      pushStep(change, { type: 'ferry', player: owner });
      return;
    case 'recall':
      pushStep(change, { type: 'recall', player: owner });
      return;
    case 'sacrifice':
      pushStep(change, { type: 'sacrifice', player: owner, source: source.uid });
      return;
    case 'bargain':
      pushStep(change, { type: 'bargain', player: owner });
      return;
    case 'exchange': {
      const drawn = draw(change);
      if (drawn) {
        change.events.push({ type: 'DREW', player: owner, cards: [drawn] });
        pushStep(change, { type: 'exchange', player: owner, card: drawn });
      }
      return;
    }
    case 'salvage':
      pushStep(change, { type: 'salvage', player: owner });
      return;
    case 'levy':
      pushStep(change, { type: 'levy', player: owner });
      return;
    case 'stockpile':
      pushStep(change, { type: 'stockpile', player: owner, except: null });
      return;
    case 'mimic':
      pushStep(change, { type: 'mimic', player: owner, source: source.uid, front: source.front });
      return;
    case 'disarm':
      pushStep(change, { type: 'disarm', player: owner });
      return;
    case 'watch':
      if ((change.state.hands[opponent] ?? []).length > 0) {
        pushStep(change, { type: 'show', player: opponent, to: owner });
      }
      return;
    default:
      // Ongoing abilities work through the strength and the rules of playing.
      return;
  }
}

/** Puts a card on the table, from the hand or from an ability. */
function play(
  change: Change,
  player: PlayerId,
  id: CardId,
  front: number,
  faceUp: boolean,
  fromHand: boolean,
): void {
  const before = change.state;
  const reason = faceUp ? getDeployReason(before, player, id, front) : null;
  const opponent = otherPlayer(before, player);
  change.state = {
    ...before,
    hands: fromHand
      ? { ...before.hands, [player]: (before.hands[player] ?? []).filter((item) => item !== id) }
      : before.hands,
    revealed: before.revealed.filter((item) => item !== id),
    forced: before.forced[player] === id ? { ...before.forced, [player]: null } : before.forced,
    paradrop: fromHand ? before.paradrop.filter((item) => item !== player) : before.paradrop,
    nextUid: before.nextUid + 1,
  };
  const uid = before.nextUid;
  const others = Object.values(before.fronts[front]?.stacks ?? {}).reduce(
    (sum, stack) => sum + stack.length,
    0,
  );
  putOnTop(change, player, front, { uid, card: id, faceUp });
  change.events.push({
    type: 'PLAYED',
    player,
    uid,
    card: id,
    front,
    at: frontAt(change.state, front),
    faceUp,
  });
  if (reason === 'trade-route') addSupplies(change, opponent, front, 1);

  const { fronts, mode, players } = change.state;
  const intercepted = !faceUp && anybodyHas(fronts, mode, players, 'interceptor', front);
  const mined =
    others >= 3 &&
    fronts.some(
      (table, at) =>
        isAdjacent(at, front) &&
        Object.values(table.stacks).some((stack) =>
          stack.some((item) => abilityOf(item) === 'minefield'),
        ),
    );
  if (intercepted || mined) {
    destroy(change, uid);
    return;
  }
  pushTask(change, { kind: 'courier-check', player, front, uid });
  const { ability } = getCard(id);
  if (faceUp && isInstant(ability)) startAbility(change, ability, player, { uid, front });
}

function scoreBattle(change: Change, withdrawer: PlayerId | null): void {
  const { state } = change;
  const [first, second] = [state.first, otherPlayer(state, state.first)];
  let winner: PlayerId;
  let points: number;
  if (withdrawer !== null) {
    winner = otherPlayer(state, withdrawer);
    const role = withdrawer === first ? 'first' : 'second';
    points = getWithdrawalPoints(state.mode, role, state.hands[withdrawer]?.length ?? 0);
  } else {
    const won = state.fronts.filter(
      (_table, front) => getController(state.fronts, state.mode, first, second, front) === first,
    ).length;
    winner = won >= MODES[state.mode].toWin ? first : second;
    points = BATTLE_POINTS;
  }
  const record: BattleRecord = {
    battle: state.battle,
    first,
    winner,
    points,
    how: withdrawer === null ? 'fronts' : 'withdrawal',
    fronts: state.fronts.map(({ front }) => front),
  };
  const scores = { ...state.scores, [winner]: (state.scores[winner] ?? 0) + points };
  change.events.push({ type: 'BATTLE_ENDED', record });
  const finished: State = { ...state, scores, history: [...state.history, record], tasks: [] };
  if ((scores[winner] ?? 0) >= MODES[state.mode].target) {
    change.state = { ...finished, winner };
    return;
  }
  // The fronts move one place to the right, and the players swap their roles.
  const order = finished.fronts.map(({ front }) => front);
  const last = order.at(-1);
  const rotated = last === undefined ? order : [last, ...order.slice(0, -1)];
  const next = startBattle(
    { ...finished, battle: state.battle + 1, first: second, order: rotated },
    change.random,
  );
  change.state = next.state;
  change.events.push(next.event);
}

function endTurn(change: Change): void {
  const { state } = change;
  const other = otherPlayer(state, state.turn);
  const mine = state.hands[state.turn]?.length ?? 0;
  const theirs = state.hands[other]?.length ?? 0;
  if (mine === 0 && theirs === 0) {
    scoreBattle(change, null);
    return;
  }
  change.state = { ...state, turn: theirs > 0 ? other : state.turn };
}

/** Works through the tasks until a player must choose. */
function advance(change: Change): void {
  for (;;) {
    const top = change.state.tasks.at(-1);
    if (!top || change.state.winner !== null) return;
    if (top.kind === 'step') {
      const situation = getSituation(change.state, top.step.player);
      if (listStepActions(situation, top.step).some(({ type }) => type !== 'SKIP')) return;
      change.state = { ...change.state, tasks: change.state.tasks.slice(0, -1) };
      continue;
    }
    change.state = { ...change.state, tasks: change.state.tasks.slice(0, -1) };
    if (top.kind === 'end-turn') {
      endTurn(change);
      continue;
    }
    const courier = findCourier(change.state, top.player);
    if (
      courier &&
      courier.uid !== top.uid &&
      isAdjacent(courier.front, top.front) &&
      findPlace(change.state.fronts, top.uid)
    ) {
      pushStep(change, {
        type: 'courier',
        player: top.player,
        courier: courier.uid,
        front: top.front,
      });
    }
  }
}

function findCourier(state: State, owner: PlayerId): { uid: number; front: number } | null {
  for (const [front, table] of state.fronts.entries()) {
    const item = (table.stacks[owner] ?? []).find((other) => abilityOf(other) === 'courier');
    if (item) return { uid: item.uid, front };
  }
  return null;
}

function transition(
  state: State,
  command: Command,
  { playerId, random }: { readonly playerId: PlayerId; readonly random: Random },
): TransitionResult<State, Event> {
  const legal = getAvailableActions(getSituation(state, playerId), playerId);
  const key = JSON.stringify(command);
  if (!legal.some((action) => JSON.stringify(action) === key)) {
    return reject('NOT_ALLOWED', 'This move is not possible now.');
  }
  return applyLegal(state, command, { playerId, random });
}

/** Carries out a command that is known to be legal, such as one from the list of legal commands. */
export function applyLegal(
  state: State,
  command: Command,
  { playerId, random }: { readonly playerId: PlayerId; readonly random: Random },
): TransitionResult<State, Event> {
  const top = state.tasks.at(-1);
  const step = top?.kind === 'step' ? top.step : null;
  const change: Change = {
    state: step ? { ...state, tasks: state.tasks.slice(0, -1) } : state,
    events: [],
    random,
  };
  const opponent = otherPlayer(state, playerId);
  switch (command.type) {
    case 'DEPLOY':
    case 'IMPROVISE':
      if (!step) pushTask(change, { kind: 'end-turn' });
      play(change, playerId, command.card, command.front, command.type === 'DEPLOY', true);
      break;
    case 'WITHDRAW':
      change.events.push({ type: 'WITHDREW', player: playerId });
      scoreBattle(change, playerId);
      break;
    case 'FLIP':
      flip(change, command.uid);
      break;
    case 'PLACE':
      if (step?.type === 'place' && step.card)
        play(change, playerId, step.card, command.front, false, false);
      break;
    case 'MOVE': {
      const lifted = lift(change, command.uid);
      if (lifted) {
        putOnTop(change, lifted.owner, command.front, lifted.item);
        change.events.push({
          type: 'MOVED',
          owner: lifted.owner,
          uid: command.uid,
          front: command.front,
          at: frontAt(change.state, command.front),
        });
      }
      break;
    }
    case 'RETURN': {
      const lifted = lift(change, command.uid);
      if (lifted) {
        addToHand(change, playerId, [lifted.item.card]);
        change.events.push({
          type: 'RETURNED',
          player: playerId,
          uid: command.uid,
          card: lifted.item.card,
        });
        pushStep(change, { type: 'play', player: playerId });
      }
      break;
    }
    case 'DESTROY':
      destroy(change, command.uid);
      if (step?.type === 'sacrifice') pushStep(change, { type: 'destroy', player: playerId });
      break;
    case 'COURIER':
      if (step?.type === 'courier') {
        const lifted = lift(change, step.courier);
        if (lifted) {
          putOnTop(change, lifted.owner, step.front, lifted.item);
          change.events.push({
            type: 'MOVED',
            owner: lifted.owner,
            uid: step.courier,
            front: step.front,
            at: frontAt(change.state, step.front),
          });
        }
      }
      break;
    case 'BARGAIN':
    case 'WATCH':
      reveal(change, playerId, command.card);
      flip(change, command.uid);
      break;
    case 'GIVE':
    case 'KEEP':
      if (step?.type === 'exchange' && step.card) {
        const keeper = command.type === 'GIVE' ? opponent : playerId;
        addToHand(change, keeper, [step.card]);
        if (command.type === 'GIVE') {
          // Both players know the card now.
          change.state = { ...change.state, revealed: [...change.state.revealed, step.card] };
          change.events.push({ type: 'GAVE', player: playerId, card: step.card });
        }
        const drawer = command.type === 'GIVE' ? playerId : opponent;
        const drawn = draw(change);
        if (drawn) {
          addToHand(change, drawer, [drawn]);
          change.events.push({ type: 'DREW', player: drawer, cards: [drawn] });
        }
      }
      break;
    case 'SALVAGE': {
      const place = findPlace(change.state.fronts, command.uid);
      if (place) {
        addSupplies(
          change,
          playerId,
          place.front,
          getCardStrength(change.state.fronts, change.state.mode, place),
        );
        flip(change, command.uid);
      }
      break;
    }
    case 'REVEAL':
      reveal(change, playerId, command.card);
      if (step?.type === 'levy') {
        const front = change.state.fronts.findIndex(
          (table) => table.front === getCard(command.card).front,
        );
        if (front >= 0) addSupplies(change, playerId, front, 2);
      } else if (step?.type === 'show') {
        pushStep(change, { type: 'watch', player: step.to, shown: getCard(command.card).strength });
      }
      break;
    case 'SUPPLY':
      addSupplies(change, playerId, command.front, 2);
      if (step?.type === 'stockpile' && step.except === null) {
        pushStep(change, { type: 'stockpile', player: opponent, except: command.front });
      }
      break;
    case 'MIMIC': {
      const place = findPlace(change.state.fronts, command.uid);
      const item = place && change.state.fronts[place.front]?.stacks[place.owner]?.[place.index];
      const ability = item ? getCard(item.card).ability : null;
      if (step?.type === 'mimic' && isInstant(ability)) {
        startAbility(change, ability, playerId, { uid: step.source, front: step.front });
      }
      break;
    }
    case 'NAME': {
      const found = (change.state.hands[opponent] ?? []).includes(command.card);
      change.events.push({ type: 'NAMED', player: playerId, card: command.card, found });
      if (found) {
        reveal(change, opponent, command.card);
        change.state = {
          ...change.state,
          forced: { ...change.state.forced, [opponent]: command.card },
        };
      }
      break;
    }
    case 'SKIP':
      break;
  }
  advance(change);
  return accept(change.state, change.events);
}

/** What a player may learn about an event. */
function getPlayerEvent(event: Event, playerId: PlayerId): Event | null {
  switch (event.type) {
    case 'PLAYED':
      return event.faceUp || event.player === playerId ? event : { ...event, card: null };
    case 'FLIPPED':
      return event.faceUp || event.owner === playerId ? event : { ...event, card: null };
    case 'RETURNED':
      return event.player === playerId ? event : { ...event, card: null };
    case 'DREW':
      return event.player === playerId ? event : { ...event, cards: event.cards.map(() => null) };
    case 'GAVE':
      return event;
    default:
      return event;
  }
}

function getGameResult(state: State): GameResult | null {
  if (state.winner === null) return null;
  const other = otherPlayer(state, state.winner);
  return { winners: [state.winner], ranking: [[state.winner], [other]], scores: state.scores };
}

export default defineGame({
  id: 'three-fronts',
  version: 1,
  players: { min: 2, max: 2 },
  optionsSchema,
  commandSchema,
  setup,
  getActivePlayers,
  transition,
  getPlayerView,
  getPlayerEvent,
  spectators: {
    getView: (state) => getPlayerView(state, SPECTATOR_ID),
    getEvent: (event) => getPlayerEvent(event, SPECTATOR_ID),
  },
  getAvailableActions,
  getGameResult,
});
