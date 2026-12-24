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
  findSurroundedRegions,
  getNeighbors,
  isConnected,
} from '@boardgame-studio/plugin-board-graph/core';
import { covers, fullSet, RACK_LIMIT, REMOVED, START_RACK, type Kind } from './troops.js';
import { HEADQUARTERS, TERRAINS, TERRAIN_IDS, type Special, type TerrainId } from './terrains.js';

export * from './troops.js';
export * from './terrains.js';
export { describeEvent } from './log.js';

const optionsSchema = z
  .object({
    terrain: z
      .union([
        z.literal('rug').meta({ title: 'The living-room rug (to 7 medals)' }),
        z.literal('shelf').meta({ title: 'The tall bookshelf (to 6 medals)' }),
        z.literal('sandbox').meta({ title: 'The sandbox (to 6 medals)' }),
        z.literal('fort').meta({ title: 'The pillow fort (to 7 medals)' }),
        z.literal('kite').meta({ title: 'The kite (to 8 medals)' }),
      ])
      .default('rug')
      .meta({ title: 'Terrain' }),
    specials: z
      .boolean()
      .default(true)
      .meta({ title: 'Special bases', description: 'Toy chests, narrow doors and the like.' }),
  })
  .prefault({});
export type Options = z.infer<typeof optionsSchema>;

const kind = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
  z.literal(7),
]);
const base = z.string().min(1).max(12);
const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('DRAW') }),
  z.object({ type: z.literal('PLACE'), troop: kind, base }),
  z.object({ type: z.literal('KNOCK'), base }),
  z.object({ type: z.literal('SALVAGE'), troop: kind }),
  z.object({ type: z.literal('SKIP') }),
]);
export type Command = z.infer<typeof commandSchema>;

export interface Troop {
  readonly owner: PlayerId;
  readonly kind: Kind;
}

/** A choice that an effect asks of a player. */
export type Step =
  /** The wind-up mouse: one more troop, or none. */
  | { readonly type: 'place-again'; readonly player: PlayerId }
  /** The tin knight, which landed on `base`: an enemy troop next to it goes to the discard. */
  | { readonly type: 'knock'; readonly player: PlayerId; readonly base: string }
  /** The lost and found: one of the player's troops comes back from the discard. */
  | { readonly type: 'salvage'; readonly player: PlayerId };

/**
 * Work that waits, as a stack: the last task is the next one. A step waits for a player; the effect
 * of a special base waits until the troop's own effect is done.
 */
export type Task =
  | { readonly kind: 'step'; readonly step: Step }
  | { readonly kind: 'special'; readonly player: PlayerId; readonly base: string };

export type EndReason = 'headquarters' | 'medals' | 'stuck';

export interface State {
  readonly players: readonly PlayerId[];
  readonly terrain: TerrainId;
  readonly specials: boolean;
  readonly turn: PlayerId;
  /** The troops on each base, from the bottom to the top. The top troop holds the base. */
  readonly board: Readonly<Record<string, readonly Troop[]>>;
  readonly racks: Readonly<Record<PlayerId, readonly Kind[]>>;
  /** Each player's face-down reserve. The last troop is drawn next. */
  readonly reserves: Readonly<Record<PlayerId, readonly Kind[]>>;
  /** The troops that went back to the box unseen. */
  readonly removed: Readonly<Record<PlayerId, readonly Kind[]>>;
  /** Face up, the last troop on top. */
  readonly discard: readonly Troop[];
  readonly medals: Readonly<Record<PlayerId, number>>;
  /** Regions that a player has won, for good. */
  readonly claimed: Readonly<Record<string, PlayerId>>;
  readonly tasks: readonly Task[];
  /** The player whose command came last. On a tie in medals, this player ended the match. */
  readonly lastMover: PlayerId | null;
  readonly winner: PlayerId | null;
  readonly end: EndReason | null;
}

export type Event =
  | { readonly type: 'DREW'; readonly player: PlayerId; readonly troops: readonly (Kind | null)[] }
  | {
      readonly type: 'PLACED';
      readonly player: PlayerId;
      readonly troop: Kind;
      readonly base: string;
      readonly covered: Troop | null;
    }
  | {
      readonly type: 'KNOCKED';
      readonly player: PlayerId;
      readonly base: string;
      readonly troop: Troop;
    }
  | {
      readonly type: 'SNATCHED';
      readonly player: PlayerId;
      readonly from: PlayerId;
      readonly troop: Kind;
    }
  | { readonly type: 'SALVAGED'; readonly player: PlayerId; readonly troop: Kind }
  | {
      readonly type: 'CLAIMED';
      readonly player: PlayerId;
      readonly region: string;
      /** The bases around the region, so that the log can name them. */
      readonly border: readonly string[];
      readonly medals: number;
    }
  | { readonly type: 'SKIPPED'; readonly player: PlayerId }
  | { readonly type: 'ENDED'; readonly winner: PlayerId; readonly reason: EndReason };

/** What the rules need to know about the table. The state and every view have it. */
export interface Table {
  readonly players: readonly PlayerId[];
  readonly terrain: TerrainId;
  readonly specials: boolean;
  readonly board: Readonly<Record<string, readonly Troop[]>>;
}

export function otherPlayer(
  table: { readonly players: readonly PlayerId[] },
  id: PlayerId,
): PlayerId {
  return table.players.find((player) => player !== id) ?? id;
}

/** The headquarters of a player: `hq-1` for the first, `hq-2` for the second. */
export function headquartersOf(
  table: { readonly players: readonly PlayerId[] },
  id: PlayerId,
): string {
  return HEADQUARTERS[table.players.indexOf(id) === 1 ? 1 : 0];
}

export const isHeadquarters = (place: string): boolean =>
  (HEADQUARTERS as readonly string[]).includes(place);

/** The player whose troop is on top of a base, or `null` for an empty base. */
export function holderOf(table: Table, place: string): PlayerId | null {
  return table.board[place]?.at(-1)?.owner ?? null;
}

export function specialOf(table: Table, place: string): Special | null {
  return table.specials ? (TERRAINS[table.terrain].specials[place] ?? null) : null;
}

/** Whether a base touches the player's headquarters through bases that the player holds. */
export function isLinkedHome(table: Table, player: PlayerId, place: string): boolean {
  const { board } = TERRAINS[table.terrain];
  return isConnected(
    board,
    place,
    [headquartersOf(table, player)],
    (other) => !isHeadquarters(other) && holderOf(table, other) === player,
  );
}

/**
 * The bases where a troop of this kind may go. The enemy headquarters is one of them when it is
 * connected: a troop there wins the match.
 */
export function listBases(table: Table, player: PlayerId, troop: Kind): string[] {
  const terrain = TERRAINS[table.terrain];
  const own = headquartersOf(table, player);
  const enemy = headquartersOf(table, otherPlayer(table, player));
  return terrain.board.places.filter((place) => {
    if (place === own) return false;
    if (place === enemy) return isLinkedHome(table, player, place);
    if (specialOf(table, place) === 'narrow-door' && troop > 3) return false;
    const top = table.board[place]?.at(-1);
    if (top && top.owner !== player && !covers(troop, top.kind)) return false;
    return troop === 4 || isLinkedHome(table, player, place);
  });
}

/** The bases next to `place` with an enemy troop on top. */
export function listKnockable(table: Table, player: PlayerId, place: string): string[] {
  const { board } = TERRAINS[table.terrain];
  return getNeighbors(board, place).filter((other) => {
    const holder = holderOf(table, other);
    return !isHeadquarters(other) && holder !== null && holder !== player;
  });
}

const distinct = (kinds: readonly Kind[]): Kind[] => [...new Set(kinds)].sort((a, b) => a - b);

function listPlacements(table: Table, player: PlayerId, rack: readonly Kind[]): Command[] {
  return distinct(rack).flatMap((troop) =>
    listBases(table, player, troop).map((place): Command => ({
      type: 'PLACE',
      troop,
      base: place,
    })),
  );
}

// ---------------------------------------------------------------------------------------------
// Setup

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
  const racks: Record<PlayerId, Kind[]> = {};
  const reserves: Record<PlayerId, Kind[]> = {};
  const removed: Record<PlayerId, Kind[]> = {};
  players.forEach((id, index) => {
    const troops = random.shuffle(fullSet());
    const size = index === 0 ? START_RACK.first : START_RACK.second;
    removed[id] = troops.slice(0, REMOVED);
    racks[id] = troops.slice(REMOVED, REMOVED + size);
    reserves[id] = troops.slice(REMOVED + size);
  });
  return {
    players,
    terrain: options.terrain,
    specials: options.specials,
    turn: first,
    board: {},
    racks,
    reserves,
    removed,
    discard: [],
    medals: Object.fromEntries(players.map((id) => [id, 0])),
    claimed: {},
    tasks: [],
    lastMover: null,
    winner: null,
    end: null,
  };
}

function getActivePlayers(state: State): readonly PlayerId[] {
  if (state.winner !== null) return [];
  const top = state.tasks.at(-1);
  if (top?.kind === 'step') return [top.step.player];
  return [state.turn];
}

// ---------------------------------------------------------------------------------------------
// The view

export interface View extends Table {
  /** The player at the near side of the table. For someone who watches it is the first player. */
  readonly me: PlayerId;
  /** The view belongs to someone without a seat, so `me` is not the one who looks at it. */
  readonly isWatching: boolean;
  readonly goal: number;
  readonly turn: PlayerId;
  /** The viewer's own rack. */
  readonly rack: readonly Kind[];
  readonly rackSizes: Readonly<Record<PlayerId, number>>;
  readonly reserveSizes: Readonly<Record<PlayerId, number>>;
  readonly removedSizes: Readonly<Record<PlayerId, number>>;
  readonly discard: readonly Troop[];
  readonly medals: Readonly<Record<PlayerId, number>>;
  readonly claimed: Readonly<Record<string, PlayerId>>;
  readonly tasks: readonly Task[];
  /**
   * For each player, the troops whose place the viewer does not know, sorted by kind: the viewer's
   * own reserve and removed troops, and the other player's rack, reserve and removed troops.
   */
  readonly unknown: Readonly<Record<PlayerId, readonly Kind[]>>;
  readonly lastMover: PlayerId | null;
  readonly winner: PlayerId | null;
  readonly end: EndReason | null;
}

const sizes = (record: Readonly<Record<PlayerId, readonly unknown[]>>) =>
  Object.fromEntries(Object.entries(record).map(([id, list]) => [id, list.length]));

/** Whether the player is the one who looks at the view, so that a client says "you". */
export function isMe(view: Pick<View, 'me' | 'isWatching'>, playerId: PlayerId): boolean {
  return !view.isWatching && playerId === view.me;
}

function getPlayerView(state: State, playerId: PlayerId): View {
  const unknown = Object.fromEntries(
    state.players.map((id) => [
      id,
      [
        ...(id === playerId ? [] : (state.racks[id] ?? [])),
        ...(state.reserves[id] ?? []),
        ...(state.removed[id] ?? []),
      ].sort((a, b) => a - b),
    ]),
  );
  return {
    // The table of someone who watches is drawn from the side of the first player.
    me: playerId === SPECTATOR_ID ? (state.players[0] ?? playerId) : playerId,
    isWatching: playerId === SPECTATOR_ID,
    players: state.players,
    terrain: state.terrain,
    specials: state.specials,
    goal: TERRAINS[state.terrain].goal,
    turn: state.turn,
    board: state.board,
    rack: state.racks[playerId] ?? [],
    rackSizes: sizes(state.racks),
    reserveSizes: sizes(state.reserves),
    removedSizes: sizes(state.removed),
    discard: state.discard,
    medals: state.medals,
    claimed: state.claimed,
    tasks: state.tasks,
    unknown,
    lastMover: state.lastMover,
    winner: state.winner,
    end: state.end,
  };
}

/** Whether a player may draw: room on the rack and a troop in the reserve. */
export const canDraw = (view: View, player: PlayerId): boolean =>
  (view.rackSizes[player] ?? 0) < RACK_LIMIT && (view.reserveSizes[player] ?? 0) > 0;

function listStepActions(view: View, step: Step): Command[] {
  switch (step.type) {
    case 'place-again':
      return [...listPlacements(view, step.player, view.rack), { type: 'SKIP' }];
    case 'knock':
      return listKnockable(view, step.player, step.base).map((place) => ({
        type: 'KNOCK',
        base: place,
      }));
    case 'salvage':
      return distinct(
        view.discard.filter(({ owner }) => owner === step.player).map((troop) => troop.kind),
      ).map((troop) => ({ type: 'SALVAGE', troop }));
  }
}

function getAvailableActions(view: View, playerId: PlayerId): readonly Command[] {
  if (view.winner !== null || playerId !== view.me) return [];
  const top = view.tasks.at(-1);
  if (top?.kind === 'step')
    return top.step.player === playerId ? listStepActions(view, top.step) : [];
  if (view.turn !== playerId) return [];
  return [
    ...(canDraw(view, playerId) ? [{ type: 'DRAW' } as const] : []),
    ...listPlacements(view, playerId, view.rack),
  ];
}

// ---------------------------------------------------------------------------------------------
// Changes

interface Change {
  state: State;
  readonly events: Event[];
  readonly random: Random;
}

const set = (change: Change, part: Partial<State>) => {
  change.state = { ...change.state, ...part };
};

const removeOne = (list: readonly Kind[], troop: Kind): Kind[] => {
  const index = list.indexOf(troop);
  return index < 0 ? [...list] : [...list.slice(0, index), ...list.slice(index + 1)];
};

function draw(change: Change, player: PlayerId, count: number): void {
  const { racks, reserves } = change.state;
  const rack = racks[player] ?? [];
  const reserve = reserves[player] ?? [];
  const taken = Math.min(count, RACK_LIMIT - rack.length, reserve.length);
  if (taken <= 0) return;
  const troops = reserve.slice(reserve.length - taken).reverse();
  set(change, {
    racks: { ...racks, [player]: [...rack, ...troops] },
    reserves: { ...reserves, [player]: reserve.slice(0, reserve.length - taken) },
  });
  change.events.push({ type: 'DREW', player, troops });
}

function finish(change: Change, winner: PlayerId, reason: EndReason): void {
  set(change, { winner, end: reason, tasks: [] });
  change.events.push({ type: 'ENDED', winner, reason });
}

/** Gives each player the regions that they surround now, and ends the match at the medal goal. */
function claimRegions(change: Change, mover: PlayerId): void {
  const terrain = TERRAINS[change.state.terrain];
  for (const player of [mover, otherPlayer(change.state, mover)]) {
    const surrounded = findSurroundedRegions(
      terrain.board,
      (place) => holderOf(change.state, place) === player,
    );
    for (const id of surrounded) {
      if (change.state.claimed[id] !== undefined) continue;
      const region = terrain.regions.find((known) => known.id === id);
      const medals = region?.medals ?? 0;
      set(change, {
        claimed: { ...change.state.claimed, [id]: player },
        medals: { ...change.state.medals, [player]: (change.state.medals[player] ?? 0) + medals },
      });
      change.events.push({
        type: 'CLAIMED',
        player,
        region: id,
        border: region?.border ?? [],
        medals,
      });
    }
  }
  for (const player of [mover, otherPlayer(change.state, mover)]) {
    if (change.state.winner === null && (change.state.medals[player] ?? 0) >= terrain.goal) {
      finish(change, player, 'medals');
    }
  }
}

function pushTask(change: Change, task: Task): void {
  set(change, { tasks: [...change.state.tasks, task] });
}

function place(change: Change, player: PlayerId, troop: Kind, at: string): void {
  const { state } = change;
  const stack = state.board[at] ?? [];
  set(change, {
    racks: { ...state.racks, [player]: removeOne(state.racks[player] ?? [], troop) },
    board: { ...state.board, [at]: [...stack, { owner: player, kind: troop }] },
  });
  change.events.push({ type: 'PLACED', player, troop, base: at, covered: stack.at(-1) ?? null });
  if (at === headquartersOf(state, otherPlayer(state, player))) {
    finish(change, player, 'headquarters');
    return;
  }
  claimRegions(change, player);
  if (change.state.winner !== null) return;
  const special = specialOf(change.state, at);
  if (special === 'chest' || special === 'lost-and-found')
    pushTask(change, { kind: 'special', player, base: at });
  if (special === 'quiet-corner') return;
  const enemy = otherPlayer(change.state, player);
  switch (troop) {
    case 1:
      draw(change, player, 2);
      break;
    case 6:
      draw(change, player, 1);
      break;
    case 5: {
      const rack = change.state.racks[enemy] ?? [];
      if (rack.length === 0) break;
      const index = change.random.integer(0, rack.length - 1);
      const taken = rack[index] ?? 7;
      set(change, {
        racks: {
          ...change.state.racks,
          [enemy]: [...rack.slice(0, index), ...rack.slice(index + 1)],
        },
        discard: [...change.state.discard, { owner: enemy, kind: taken }],
      });
      change.events.push({ type: 'SNATCHED', player, from: enemy, troop: taken });
      break;
    }
    case 2:
      pushTask(change, { kind: 'step', step: { type: 'place-again', player } });
      break;
    case 3:
      pushTask(change, { kind: 'step', step: { type: 'knock', player, base: at } });
      break;
    default:
      break;
  }
}

function knock(change: Change, player: PlayerId, at: string): void {
  const stack = change.state.board[at] ?? [];
  const troop = stack.at(-1);
  if (!troop) return;
  set(change, {
    board: { ...change.state.board, [at]: stack.slice(0, -1) },
    discard: [...change.state.discard, troop],
  });
  change.events.push({ type: 'KNOCKED', player, base: at, troop });
  claimRegions(change, player);
}

function salvage(change: Change, player: PlayerId, troop: Kind): void {
  const { discard, racks } = change.state;
  const index = discard.findLastIndex((item) => item.owner === player && item.kind === troop);
  if (index < 0) return;
  set(change, {
    discard: [...discard.slice(0, index), ...discard.slice(index + 1)],
    racks: { ...racks, [player]: [...(racks[player] ?? []), troop] },
  });
  change.events.push({ type: 'SALVAGED', player, troop });
}

/**
 * Runs the work that needs no choice, drops steps that have nothing to choose, and passes the turn
 * when the stack is empty. A player who cannot act at the start of a turn ends the match.
 */
function settle(change: Change, mover: PlayerId): void {
  for (;;) {
    if (change.state.winner !== null) return;
    const top = change.state.tasks.at(-1);
    if (top?.kind === 'special') {
      set(change, { tasks: change.state.tasks.slice(0, -1) });
      const special = specialOf(change.state, top.base);
      if (special === 'chest') draw(change, top.player, 1);
      if (special === 'lost-and-found') {
        pushTask(change, { kind: 'step', step: { type: 'salvage', player: top.player } });
      }
      continue;
    }
    if (top?.kind === 'step') {
      const view = getPlayerView(change.state, top.step.player);
      const room = top.step.type !== 'salvage' || view.rack.length < RACK_LIMIT;
      if (room && listStepActions(view, top.step).some(({ type }) => type !== 'SKIP')) return;
      set(change, { tasks: change.state.tasks.slice(0, -1) });
      continue;
    }
    break;
  }
  const next = otherPlayer(change.state, change.state.turn);
  set(change, { turn: next });
  if (getAvailableActions(getPlayerView(change.state, next), next).length > 0) return;
  // The player cannot draw or place: more medals win, and on a tie the player who ended it loses.
  const { medals } = change.state;
  const mine = medals[next] ?? 0;
  const theirs = medals[mover] ?? 0;
  finish(change, mine > theirs ? next : theirs > mine ? mover : next, 'stuck');
}

function transition(
  state: State,
  command: Command,
  { playerId, random }: { readonly playerId: PlayerId; readonly random: Random },
): TransitionResult<State, Event> {
  const legal = getAvailableActions(getPlayerView(state, playerId), playerId);
  const key = JSON.stringify(command);
  if (!legal.some((action) => JSON.stringify(action) === key)) {
    return reject('NOT_ALLOWED', 'This move is not possible now.');
  }
  const top = state.tasks.at(-1);
  const change: Change = {
    state: {
      ...state,
      lastMover: playerId,
      tasks: top?.kind === 'step' ? state.tasks.slice(0, -1) : state.tasks,
    },
    events: [],
    random,
  };
  switch (command.type) {
    case 'DRAW':
      draw(change, playerId, 2);
      break;
    case 'PLACE':
      place(change, playerId, command.troop, command.base);
      break;
    case 'KNOCK':
      knock(change, playerId, command.base);
      break;
    case 'SALVAGE':
      salvage(change, playerId, command.troop);
      break;
    case 'SKIP':
      change.events.push({ type: 'SKIPPED', player: playerId });
      break;
  }
  settle(change, playerId);
  return accept(change.state, change.events);
}

/** What a player may learn about an event: only the drawer sees the troops drawn. */
function getPlayerEvent(event: Event, playerId: PlayerId): Event | null {
  if (event.type === 'DREW' && event.player !== playerId) {
    return { ...event, troops: event.troops.map(() => null) };
  }
  return event;
}

function getGameResult(state: State): GameResult | null {
  if (state.winner === null) return null;
  const other = otherPlayer(state, state.winner);
  return { winners: [state.winner], ranking: [[state.winner], [other]], scores: state.medals };
}

export { TERRAIN_IDS };

export default defineGame({
  id: 'playroom-clash',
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
