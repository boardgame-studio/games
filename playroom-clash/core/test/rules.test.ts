import { checkGame } from '@boardgame-studio/core-testkit';
import { findBoardProblems } from '@boardgame-studio/plugin-board-graph/core';
import { parseManifest } from '@boardgame-studio/sdk';
import { createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it } from 'vitest';
import manifest from '../../game.json' with { type: 'json' };
import { chooseGreedy } from '../src/agents/index.js';
import game, {
  describeEvent,
  fullSet,
  listBases,
  TERRAIN_IDS,
  TERRAINS,
  type Command,
  type Kind,
  type State,
} from '../src/rules/index.js';
import { changeHidden, startWith } from './helpers.js';

const place = (troop: Kind, base: string): Command => ({ type: 'PLACE', troop, base });

describe('the manifest', () => {
  it('is valid', () => {
    expect(() => parseManifest(manifest)).not.toThrow();
  });
});

describe('the terrains', () => {
  it.each(TERRAIN_IDS)('%s has a sound board', (id) => {
    const terrain = TERRAINS[id];
    expect(findBoardProblems(terrain.board)).toEqual([]);
    // A region in the middle turns onto itself, so a terrain has 7 or 8.
    expect(terrain.regions.length).toBeGreaterThanOrEqual(7);
    for (const place of terrain.board.places) expect(terrain.positions[place]).toBeDefined();
    for (const place of Object.keys(terrain.specials))
      expect(terrain.board.places).toContain(place);
  });

  it.each(TERRAIN_IDS)('%s is the same from both sides', (id) => {
    const terrain = TERRAINS[id];
    const placeAt = new Map(
      Object.entries(terrain.positions).map(([place, { x, y }]) => [
        `${String(x)},${String(y)}`,
        place,
      ]),
    );
    const turned = (place: string) => {
      const { x, y } = terrain.positions[place] ?? { x: 0, y: 0 };
      return placeAt.get(`${String(terrain.width - x)},${String(terrain.height - y)}`);
    };
    const linkKey = (a: string, b: string) => [a, b].sort().join('-');
    const links = new Set(terrain.board.links.map(([a, b]) => linkKey(a, b)));
    for (const [a, b] of terrain.board.links) {
      expect(links.has(linkKey(turned(a) ?? '', turned(b) ?? ''))).toBe(true);
    }
    for (const [place, special] of Object.entries(terrain.specials)) {
      expect(terrain.specials[turned(place) ?? '']).toBe(special);
    }
  });

  it('runs every path of the kite at a slant, around a six-sided outline', () => {
    const kite = TERRAINS.kite;
    expect(kite.board.places).toHaveLength(21 + 2);
    for (const [a, b] of kite.board.links) {
      if (a.startsWith('hq-') || b.startsWith('hq-')) continue;
      const from = kite.positions[a] ?? { x: 0, y: 0 };
      const to = kite.positions[b] ?? { x: 0, y: 0 };
      expect([Math.abs(from.x - to.x), Math.abs(from.y - to.y)]).toEqual([1, 1]);
    }
    expect(kite.regions).toHaveLength(12);
    expect(kite.regions.reduce((sum, { medals }) => sum + medals, 0)).toBe(16);
    // The rows widen to four in the middle and narrow to two at each end.
    const rows = new Map<number, number>();
    for (const place of kite.board.places) {
      if (place.startsWith('hq-')) continue;
      const { y } = kite.positions[place] ?? { y: 0 };
      rows.set(y, (rows.get(y) ?? 0) + 1);
    }
    expect([...rows.entries()].sort(([a], [b]) => a - b).map(([, count]) => count)).toEqual([
      2, 3, 4, 3, 4, 3, 2,
    ]);
  });
});

describe('setup', () => {
  it('removes 4 troops of each player and deals 3 and 4', () => {
    const match = createTestMatch(game, { players: ['ana', 'boris'] });
    const { state } = match;
    expect(state.racks.ana).toHaveLength(3);
    expect(state.racks.boris).toHaveLength(4);
    for (const id of ['ana', 'boris']) {
      expect(state.removed[id]).toHaveLength(4);
      const all = [
        ...(state.racks[id] ?? []),
        ...(state.reserves[id] ?? []),
        ...(state.removed[id] ?? []),
      ];
      expect(all.sort()).toEqual(fullSet().sort());
    }
    match.expectActive('ana');
  });

  it('lets the first player draw or place next to the headquarters', () => {
    const match = startWith({ racks: { ana: [7] } });
    expect(match.session.getAvailableActions('ana')).toEqual([
      { type: 'DRAW' },
      place(7, 'b5'),
      place(7, 'c5'),
      place(7, 'd5'),
    ]);
    expect(match.session.getAvailableActions('boris')).toEqual([]);
  });
});

describe('drawing', () => {
  it('draws 2 from the top of the reserve and passes the turn', () => {
    startWith({ reserves: { ana: [1, 2, 3] } })
      .play({ type: 'DRAW' })
      .expectState({ racks: { ana: [7, 3, 2] }, reserves: { ana: [1] } })
      .expectEvents([{ type: 'DREW', player: 'ana', troops: [3, 2] }])
      .expectActive('boris');
  });

  it('hides the drawn troops from the other player', () => {
    const match = startWith({ reserves: { ana: [1, 2, 3] } }).play({ type: 'DRAW' });
    expect(match.session.getPlayerEvents(match.events, 'boris')).toEqual([
      { type: 'DREW', player: 'ana', troops: [null, null] },
    ]);
  });

  it('stops at 8 troops on the rack', () => {
    startWith({ racks: { ana: [7, 7, 7, 7, 7, 7, 7] }, reserves: { ana: [1, 2] } })
      .play({ type: 'DRAW' })
      .expectState({ racks: { ana: [7, 7, 7, 7, 7, 7, 7, 2] }, reserves: { ana: [1] } });
  });

  it('is not possible with a full rack', () => {
    const match = startWith({ racks: { ana: [7, 7, 7, 7, 7, 7, 7, 7] } });
    expect(match.session.getAvailableActions('ana')).not.toContainEqual({ type: 'DRAW' });
  });
});

describe('placing', () => {
  it('needs a connection to the own headquarters', () => {
    startWith().expectRefused('ana', place(7, 'c3'), 'NOT_ALLOWED');
    startWith({ ana: { c5: 7, c4: 7 } })
      .play(place(7, 'c3'))
      .expectState({ board: { c3: [{ owner: 'ana', kind: 7 }] } });
  });

  it('covers only weaker enemy troops', () => {
    const match = startWith({ boris: { c5: 4 }, racks: { ana: [4, 5], boris: [] } });
    const actions = match.session.getAvailableActions('ana');
    expect(actions).toContainEqual(place(5, 'c5'));
    expect(actions).not.toContainEqual(place(4, 'c5'));
    match
      .play(place(5, 'c5'))
      .expectState({
        board: {
          c5: [
            { owner: 'boris', kind: 4 },
            { owner: 'ana', kind: 5 },
          ],
        },
      })
      .expectEvents([
        {
          type: 'PLACED',
          player: 'ana',
          troop: 5,
          base: 'c5',
          covered: { owner: 'boris', kind: 4 },
        },
      ]);
  });

  it('lets the jack-in-the-box cover anything and be covered by anything', () => {
    const match = startWith({ boris: { c5: 7, b5: 0 }, racks: { ana: [0, 1] } });
    const actions = match.session.getAvailableActions('ana');
    expect(actions).toContainEqual(place(0, 'c5'));
    expect(actions).toContainEqual(place(1, 'b5'));
    expect(actions).not.toContainEqual(place(1, 'c5'));
  });

  it('lets a player cover their own troops', () => {
    expect(
      startWith({ ana: { c5: 7 }, racks: { ana: [1] } }).session.getAvailableActions('ana'),
    ).toContainEqual(place(1, 'c5'));
  });

  it('lets the paper plane land anywhere but the enemy headquarters', () => {
    const match = startWith({ racks: { ana: [4] } });
    const bases = listBases(match.view('ana'), 'ana', 4);
    expect(bases).toContain('a2');
    expect(bases).not.toContain('hq-2');
    expect(bases).not.toContain('hq-1');
  });

  it('wins on the enemy headquarters', () => {
    startWith({ ana: { c5: 7, c4: 7, c3: 7, c2: 7, c1: 7 }, racks: { ana: [1] } })
      .play(place(1, 'hq-2'))
      .expectResult({ winners: ['ana'] })
      .expectState({ end: 'headquarters' })
      .expectActive();
  });
});

describe('the effects', () => {
  it('bouncy ball draws 2, teddy bear draws 1', () => {
    startWith({ racks: { ana: [1, 6] }, reserves: { ana: [5, 4, 3] } })
      .play(place(1, 'c5'))
      .expectState({ racks: { ana: [6, 3, 4] } })
      .play(place(7, 'c1'))
      .play(place(6, 'b5'))
      .expectState({ racks: { ana: [3, 4, 5] } });
  });

  it('wind-up mouse places one more troop, or skips', () => {
    startWith({ racks: { ana: [2, 7] } })
      .play(place(2, 'c5'))
      .expectActive('ana')
      .play(place(7, 'c4'))
      .expectActive('boris');
    startWith({ racks: { ana: [2, 7] } })
      .play(place(2, 'c5'))
      .play({ type: 'SKIP' })
      .expectEvents([{ type: 'SKIPPED', player: 'ana' }])
      .expectActive('boris');
  });

  it('wind-up mouse with an empty rack ends the turn at once', () => {
    startWith({ racks: { ana: [2] } })
      .play(place(2, 'c5'))
      .expectActive('boris');
  });

  it('tin knight knocks a neighbouring enemy troop to the discard', () => {
    const match = startWith({ ana: { c5: 7 }, boris: { c3: 7, b4: 1 }, racks: { ana: [3] } }).play(
      place(3, 'c4'),
    );
    match.expectActive('ana');
    expect(match.session.getAvailableActions('ana')).toEqual([
      { type: 'KNOCK', base: 'c3' },
      { type: 'KNOCK', base: 'b4' },
    ]);
    match
      .play({ type: 'KNOCK', base: 'c3' })
      .expectState({ board: { c3: [] }, discard: [{ owner: 'boris', kind: 7 }] })
      .expectActive('boris');
  });

  it('sneaky cat sends a random troop of the enemy rack to the discard', () => {
    startWith({ racks: { ana: [5], boris: [3] } })
      .play(place(5, 'c5'))
      .expectState({ racks: { boris: [] }, discard: [{ owner: 'boris', kind: 3 }] })
      .expectEvents([
        { type: 'PLACED' },
        { type: 'SNATCHED', player: 'ana', from: 'boris', troop: 3 },
      ]);
  });
});

describe('the special bases', () => {
  it('a toy chest draws 1 after the troop effect', () => {
    startWith({
      specials: true,
      ana: { b5: 7, b4: 7 },
      racks: { ana: [6] },
      reserves: { ana: [1, 2, 3] },
    })
      .play(place(6, 'a4'))
      .expectEvents([
        { type: 'PLACED' },
        { type: 'DREW', troops: [3] },
        { type: 'DREW', troops: [2] },
      ]);
  });

  it('a quiet corner stops the troop effect', () => {
    startWith({ specials: true, ana: { c5: 7, c4: 7 }, racks: { ana: [1] } })
      .play(place(1, 'c3'))
      .expectEvents([{ type: 'PLACED' }])
      .expectActive('boris');
  });

  it('a narrow door lets only small troops through', () => {
    const match = startWith({ terrain: 'shelf', specials: true, racks: { ana: [4, 3] } });
    const view = match.view('ana');
    expect(listBases(view, 'ana', 4)).not.toContain('a1');
    expect(listBases(view, 'ana', 4)).toContain('b1');
  });

  it('the lost and found takes a troop back from the discard', () => {
    // On the shelf, d3 is a lost and found. Ana holds a path to it.
    const match = startWith({
      terrain: 'shelf',
      specials: true,
      ana: { c6: 7, c5: 7, c4: 7, d4: 7 },
      racks: { ana: [7] },
      change: {
        discard: [
          { owner: 'ana', kind: 5 },
          { owner: 'boris', kind: 6 },
          { owner: 'ana', kind: 1 },
        ],
      },
    }).play(place(7, 'd3'));
    expect(match.session.getAvailableActions('ana')).toEqual([
      { type: 'SALVAGE', troop: 1 },
      { type: 'SALVAGE', troop: 5 },
    ]);
    match
      .play({ type: 'SALVAGE', troop: 5 })
      .expectState({
        racks: { ana: [5] },
        discard: [
          { owner: 'boris', kind: 6 },
          { owner: 'ana', kind: 1 },
        ],
      })
      .expectActive('boris');
  });

  it('are plain bases when the option is off', () => {
    startWith({ specials: false, ana: { c5: 7, c4: 7 }, racks: { ana: [1] } })
      .play(place(1, 'c3'))
      .expectEvents([{ type: 'PLACED' }, { type: 'DREW' }]);
  });
});

describe('the log', () => {
  it('describes events as the Studio asks, with the reader and the names', () => {
    const names = { ana: 'Ana', boris: 'Boris' };
    expect(
      describeEvent(
        {
          type: 'CLAIMED',
          player: 'ana',
          region: 'r-b4',
          border: ['b4', 'c4', 'c5', 'b5'],
          medals: 1,
        },
        { playerId: 'boris', names },
      ),
    ).toBe('Ana won the region around b4, c4, c5, b5: 1 medal.');
    expect(
      describeEvent(
        { type: 'DREW', player: 'boris', troops: [null, null] },
        { playerId: 'ana', names },
      ),
    ).toBe('Boris drew 2 troops.');
  });
});

describe('regions', () => {
  it('surrounding a region wins its medals for good', () => {
    const match = startWith({ ana: { b5: 7, c5: 7, b4: 7 }, racks: { ana: [7] } })
      .play(place(7, 'c4'))
      .expectState({ medals: { ana: 1 }, claimed: { 'r-b4': 'ana' } })
      .expectEvents([
        { type: 'PLACED' },
        {
          type: 'CLAIMED',
          player: 'ana',
          region: 'r-b4',
          border: ['b4', 'c4', 'c5', 'b5'],
          medals: 1,
        },
      ]);
    // Losing a base later does not take the medals away.
    match.play({ type: 'DRAW' }).expectState({ medals: { ana: 1 } });
  });

  it('reaching the medal goal wins', () => {
    startWith({
      ana: { b5: 7, c5: 7, b4: 7 },
      racks: { ana: [7] },
      change: { medals: { ana: 6, boris: 0 } },
    })
      .play(place(7, 'c4'))
      .expectResult({ winners: ['ana'] })
      .expectState({ end: 'medals' });
  });
});

describe('a stuck player', () => {
  const stuck: Partial<State> = { medals: { ana: 0, boris: 0 } };

  it('loses with fewer medals', () => {
    startWith({
      racks: { ana: [7], boris: [] },
      reserves: { boris: [] },
      change: { ...stuck, medals: { ana: 1, boris: 0 } },
    })
      .play(place(7, 'c5'))
      .expectResult({ winners: ['ana'] })
      .expectState({ end: 'stuck' });
  });

  it('wins with more medals', () => {
    startWith({
      racks: { ana: [7], boris: [] },
      reserves: { boris: [] },
      change: { medals: { ana: 0, boris: 2 } },
    })
      .play(place(7, 'c5'))
      .expectResult({ winners: ['boris'] });
  });

  it('wins a tie, as the other player ended the match', () => {
    startWith({ racks: { ana: [7], boris: [] }, reserves: { boris: [] }, change: stuck })
      .play(place(7, 'c5'))
      .expectResult({ winners: ['boris'] });
  });
});

describe('privacy', () => {
  it('shows counts, not contents', () => {
    const match = createTestMatch(game, { players: ['ana', 'boris'] });
    const view = match.view('ana');
    expect(view.rack).toEqual(match.state.racks.ana);
    expect(view.rackSizes).toEqual({ ana: 3, boris: 4 });
    expect(view.removedSizes).toEqual({ ana: 4, boris: 4 });
    expect(JSON.stringify(view)).not.toContain('"removed"');
    expect(JSON.stringify(view)).not.toContain('"reserves"');
  });
});

describe('matches', () => {
  const invariants = {
    'every troop is in one place': (state: State) =>
      state.players.every((id) => {
        const onBoard = Object.values(state.board)
          .flat()
          .filter(({ owner }) => owner === id).length;
        const discarded = state.discard.filter(({ owner }) => owner === id).length;
        const count =
          onBoard +
          discarded +
          (state.racks[id]?.length ?? 0) +
          (state.reserves[id]?.length ?? 0) +
          (state.removed[id]?.length ?? 0);
        return count === 24;
      }),
    'no rack holds more than 8': (state: State) =>
      state.players.every((id) => (state.racks[id]?.length ?? 0) <= 8),
    'medals match the claimed regions': (state: State) => {
      const terrain = TERRAINS[state.terrain];
      return state.players.every(
        (id) =>
          state.medals[id] ===
          Object.entries(state.claimed)
            .filter(([, owner]) => owner === id)
            .reduce(
              (sum, [region]) => sum + (terrain.regions.find((r) => r.id === region)?.medals ?? 0),
              0,
            ),
      );
    },
  };

  it('keep the rules and the secrets with random players', { timeout: 120_000 }, () => {
    for (const terrain of TERRAIN_IDS) {
      checkGame(game, {
        matches: 6,
        options: { terrain },
        invariants,
        changeSecrets: changeHidden,
      });
    }
  });

  it('keep the rules with greedy players, without special bases', { timeout: 120_000 }, () => {
    for (const terrain of TERRAIN_IDS) {
      checkGame(game, {
        matches: 4,
        options: { terrain, specials: false },
        choose: chooseGreedy,
        invariants,
      });
    }
  });
});
