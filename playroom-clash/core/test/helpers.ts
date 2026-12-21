import type { PlayerId, Random } from '@boardgame-studio/sdk';
import { createTestMatch } from '@boardgame-studio/core-testkit';
import game, { type Kind, type State, type TerrainId, type Troop } from '../src/rules/index.js';

export interface Start {
  readonly terrain?: TerrainId;
  readonly specials?: boolean;
  /** One troop on each named base. Use `stacks` for bases with several troops. */
  readonly ana?: Readonly<Record<string, Kind>>;
  readonly boris?: Readonly<Record<string, Kind>>;
  readonly stacks?: Readonly<Record<string, readonly Troop[]>>;
  readonly racks?: { readonly ana?: readonly Kind[]; readonly boris?: readonly Kind[] };
  readonly reserves?: { readonly ana?: readonly Kind[]; readonly boris?: readonly Kind[] };
  readonly change?: Partial<State>;
}

/** Ana is the first player and plays next, on the rug without special bases unless told. */
export function startWith({
  terrain = 'rug',
  specials = false,
  ana = {},
  boris = {},
  stacks = {},
  racks = {},
  reserves = {},
  change = {},
}: Start = {}) {
  return createTestMatch(game, {
    players: ['ana', 'boris'],
    options: { terrain, specials },
    from: (state): State => {
      const board: Record<string, Troop[]> = {};
      for (const [place, kind] of Object.entries(ana)) board[place] = [{ owner: 'ana', kind }];
      for (const [place, kind] of Object.entries(boris)) board[place] = [{ owner: 'boris', kind }];
      for (const [place, stack] of Object.entries(stacks)) board[place] = [...stack];
      return {
        ...state,
        turn: 'ana',
        board,
        racks: { ana: racks.ana ?? [7], boris: racks.boris ?? [7] },
        reserves: { ana: reserves.ana ?? [6, 6, 6], boris: reserves.boris ?? [6, 6, 6] },
        removed: { ana: [], boris: [] },
        ...change,
      };
    },
  });
}

/** Shuffles everything a player cannot see, keeping the counts. */
export function changeHidden(state: State, playerId: PlayerId, random: Random): State {
  const other = state.players.find((id) => id !== playerId) ?? playerId;
  const theirs = random.shuffle([
    ...(state.racks[other] ?? []),
    ...(state.reserves[other] ?? []),
    ...(state.removed[other] ?? []),
  ]);
  const mine = random.shuffle([
    ...(state.reserves[playerId] ?? []),
    ...(state.removed[playerId] ?? []),
  ]);
  const cut = (pool: Kind[], count: number) => pool.splice(0, count);
  return {
    ...state,
    racks: { ...state.racks, [other]: cut(theirs, state.racks[other]?.length ?? 0) },
    reserves: {
      [other]: cut(theirs, state.reserves[other]?.length ?? 0),
      [playerId]: cut(mine, state.reserves[playerId]?.length ?? 0),
    },
    removed: { [other]: theirs, [playerId]: mine },
  };
}
