import { parseManifest, type PlayerId } from '@boardgame-studio/sdk';
import { checkGame, createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it } from 'vitest';
import manifest from '../../game.json' with { type: 'json' };
import { greedy } from '../src/agents/index.js';
import game, {
  CARDS,
  countTokens,
  findLines,
  getCard,
  SPIRAL,
  TOKENS,
  type CardId,
  type Command,
  type Owned,
  type Seat,
  type State,
} from '../src/rules/index.js';
import { boardOf, tokensOf } from './helpers.js';
import { changeHiddenCards, getHiddenCards } from './privacy.js';

const EMPTY = '..... ..... ..... ..... .....';

interface Start {
  readonly board?: string;
  readonly ana?: Partial<Seat> & { readonly owned?: readonly CardId[] };
  readonly boris?: Partial<Seat>;
  readonly change?: Partial<State>;
}

const own = (ids: readonly CardId[]): Owned[] =>
  ids.map((id) => {
    const { color } = getCard(id);
    return { id, color: color === 'joker' ? 'white' : color };
  });

/** Ana is next. The board is empty unless a test gives one, and so is the bag. */
function startWith({ board = EMPTY, ana = {}, boris = {}, change = {} }: Start = {}) {
  return createTestMatch(game, {
    players: ['ana', 'boris'],
    from: (state): State => {
      const seat = (_playerId: PlayerId, changes: Partial<Seat>): Seat => ({
        tokens: tokensOf(),
        cards: [],
        reserved: [],
        royals: [],
        privileges: 0,
        ...changes,
      });
      const { owned = [], ...anaSeat } = ana;
      return {
        ...state,
        current: 'ana',
        board: boardOf(board),
        bag: tokensOf(),
        privileges: 3,
        seats: {
          ana: seat('ana', { cards: own(owned), ...anaSeat }),
          boris: seat('boris', boris),
        },
        ...change,
      };
    },
  });
}

const take = (...spaces: number[]): Command => ({ type: 'TAKE', spaces });

describe('the cards', () => {
  it('are 67, in three levels', () => {
    const count = (level: number) => CARDS.filter((card) => card.level === level).length;
    expect([CARDS.length, count(1), count(2), count(3)]).toEqual([67, 30, 24, 13]);
    expect(new Set(CARDS.map(({ id }) => id)).size).toBe(67);
  });

  it.each([
    [1, { white: 5, blue: 5, green: 5, red: 5, black: 5, joker: 4, none: 1 }],
    [2, { white: 4, blue: 4, green: 4, red: 4, black: 4, joker: 3, none: 1 }],
    [3, { white: 2, blue: 2, green: 2, red: 2, black: 2, joker: 2, none: 1 }],
  ])('of level %i have the colors of the card list', (level, colors) => {
    const counts: Record<string, number> = {};
    for (const card of CARDS.filter((each) => each.level === level)) {
      const key = card.color ?? 'none';
      counts[key] = (counts[key] ?? 0) + 1;
    }
    expect(counts).toEqual(colors);
  });

  it('have the costs, points and abilities of the card list', () => {
    expect(getCard('L1-02')).toMatchObject({
      color: 'black',
      ability: 'turn',
      cost: { pearl: 1, blue: 2, white: 2 },
    });
    expect(getCard('L1-26')).toMatchObject({ color: null, points: 3, cost: { pearl: 1, red: 4 } });
    expect(getCard('L2-06')).toMatchObject({
      color: 'red',
      bonus: 2,
      cost: { black: 5, white: 2 },
    });
    expect(getCard('L2-24')).toMatchObject({
      color: 'joker',
      crowns: 2,
      cost: { pearl: 1, blue: 6 },
    });
    expect(getCard('L3-13')).toMatchObject({ color: 'joker', points: 3, ability: 'turn' });
    const abilities = CARDS.map(({ ability }) => ability).filter((ability) => ability !== null);
    expect(abilities).toHaveLength(5 + 5 + 5 + 5 + 1);
  });
});

describe('the board', () => {
  it('fills in a spiral from the middle', () => {
    expect(SPIRAL[0]).toBe(12);
    expect(SPIRAL.slice(1, 4)).toEqual([13, 18, 17]);
    expect([...SPIRAL].sort((a, b) => a - b)).toEqual([...Array(25).keys()]);
  });

  it('has lines without gaps and without gold', () => {
    const lines = findLines(boardOf('wuo.. ..... ..... ..... .....'));
    expect(lines).toEqual([[0], [0, 1], [1]]);
    const diagonal = findLines(boardOf('w.... .u... ..g.. ..... .....'));
    expect(diagonal).toContainEqual([0, 6, 12]);
  });

  it('is full at the start, and the second player has a privilege', () => {
    const { state } = createTestMatch(game, { players: ['ana', 'boris'] });
    expect(state.board.every((token) => token !== null)).toBe(true);
    expect(countTokens(state.bag)).toBe(0);
    expect([state.pyramid[1].length, state.pyramid[2].length, state.pyramid[3].length]).toEqual([
      5, 4, 3,
    ]);
    expect([state.decks[1].length, state.decks[2].length, state.decks[3].length]).toEqual([
      25, 20, 10,
    ]);
    const second = state.players.find((id) => id !== state.current) ?? '';
    expect(state.seats[second]?.privileges).toBe(1);
    expect(state.seats[state.current]?.privileges).toBe(0);
    expect(state.privileges).toBe(2);
  });
});

describe('taking tokens', () => {
  it('takes a line, and three of a color give the other a privilege', () => {
    startWith({ board: 'rrr.. ..... ..... ..... .....' })
      .play(take(0, 1, 2))
      .expectState({ seats: { ana: { tokens: tokensOf({ red: 3 }) }, boris: { privileges: 1 } } })
      .expectActive('boris');
  });

  it('gives a privilege for both pearls', () => {
    startWith({ board: 'pp... ..... ..... ..... .....' })
      .play(take(0, 1))
      .expectState({ privileges: 2, seats: { boris: { privileges: 1 } } });
  });

  it('refuses gaps, gold, and unsorted spaces', () => {
    startWith({ board: 'w.u.. ow... ..... ..... .....' })
      .expectRefused('ana', take(0, 2), 'NOT_ALLOWED')
      .expectRefused('ana', take(0, 5), 'NOT_ALLOWED')
      .expectRefused('ana', take(6, 0), 'NOT_ALLOWED')
      .play(take(0, 6));
  });

  it('uses privileges first, and not after a refill', () => {
    startWith({
      board: 'wu... ..... ..... ..... .....',
      ana: { privileges: 2 },
      change: { privileges: 1, bag: tokensOf({ red: 2 }) },
    })
      .play({ type: 'USE_PRIVILEGE', space: 1 })
      .expectState({
        privileges: 2,
        seats: { ana: { privileges: 1, tokens: tokensOf({ blue: 1 }) } },
      })
      .play({ type: 'REFILL' })
      .expectState({
        board: boardOf('w.... ..... ..rr. ..... .....'),
        seats: { boris: { privileges: 1 } },
      })
      .expectRefused('ana', { type: 'USE_PRIVILEGE', space: 0 }, 'NOT_ALLOWED')
      .expectRefused('ana', { type: 'REFILL' }, 'NOT_ALLOWED');
  });

  it('takes the privilege from the other player when none is left', () => {
    startWith({
      board: 'w.... ..... ..... ..... .....',
      ana: { privileges: 3 },
      change: { privileges: 0, bag: tokensOf({ red: 1 }) },
    })
      .play({ type: 'REFILL' })
      .expectState({ seats: { ana: { privileges: 2 }, boris: { privileges: 1 } } });
  });

  it('returns tokens over 10', () => {
    startWith({ board: 'rrr.. ..... ..... ..... .....', ana: { tokens: tokensOf({ blue: 9 }) } })
      .play(take(0, 1, 2))
      .expectActive('ana')
      .expectView('ana', { step: { type: 'DISCARD' } })
      .play({ type: 'DISCARD', token: 'blue' }, { type: 'DISCARD', token: 'red' })
      .expectActive('boris')
      .expectState({ bag: tokensOf({ blue: 1, red: 1 }) });
  });
});

describe('cards', () => {
  it('cost less with bonuses, and gold pays for the rest', () => {
    // L2-03: black, 2 points, a crown, for a pearl and 2 red, 2 green and 2 blue.
    startWith({
      ana: {
        owned: ['L1-06'],
        tokens: tokensOf({ pearl: 1, red: 2, green: 2, blue: 1, gold: 1 }),
      },
      change: { pyramid: { 1: [], 2: ['L2-03'], 3: [] }, decks: { 1: [], 2: ['L2-01'], 3: [] } },
    })
      .play({ type: 'BUY', card: 'L2-03' })
      .expectEvents([
        {
          type: 'CARD_BOUGHT',
          card: 'L2-03',
          paid: { pearl: 1, red: 1, green: 2, blue: 1, gold: 1 },
        },
      ])
      .expectState({
        bag: tokensOf({ pearl: 1, red: 1, green: 2, blue: 1, gold: 1 }),
        pyramid: { 2: ['L2-01'] },
        seats: { ana: { tokens: tokensOf({ red: 1 }) } },
      });
  });

  it('needs a card with a bonus for a joker, which takes its color', () => {
    const joker = { type: 'BUY', card: 'L1-28', color: 'red' } as const;
    const ana = { tokens: tokensOf({ pearl: 1, white: 4 }) };
    const pyramid = { 1: ['L1-28' as CardId], 2: [], 3: [] };
    startWith({ ana, change: { pyramid } }).expectRefused('ana', joker, 'NOT_ALLOWED');
    startWith({ ana: { ...ana, owned: ['L1-10'] }, change: { pyramid } })
      .play(joker)
      .expectView('ana', { seats: { ana: { bonuses: { red: 2 }, crowns: 2 } } });
  });

  it('lets the player take a token of the color, or steal one', () => {
    startWith({
      board: 'kr... ..... ..... ..... .....',
      ana: { tokens: tokensOf({ red: 2, green: 2 }) },
      change: { pyramid: { 1: ['L1-03'], 2: [], 3: [] } },
    })
      .play({ type: 'BUY', card: 'L1-03' })
      .expectActions('ana', [{ type: 'TAKE_TOKEN', space: 0 }])
      .play({ type: 'TAKE_TOKEN', space: 0 })
      .expectState({ seats: { ana: { tokens: tokensOf({ black: 1 }) } } })
      .expectActive('boris');

    startWith({
      board: 'k.... ..... ..... ..... .....',
      ana: { tokens: tokensOf({ green: 3, white: 4 }) },
      boris: { tokens: tokensOf({ pearl: 1, gold: 1 }) },
      change: { pyramid: { 1: [], 2: ['L2-01'], 3: [] } },
    })
      .play({ type: 'BUY', card: 'L2-01' })
      .expectActions('ana', [{ type: 'STEAL', token: 'pearl' }])
      .play({ type: 'STEAL', token: 'pearl' })
      .expectState({ seats: { boris: { tokens: tokensOf({ gold: 1 }) } } });
  });

  it('gives another turn', () => {
    startWith({
      board: 'k.... ..... ..... ..... .....',
      ana: { tokens: tokensOf({ pearl: 1, blue: 2, white: 2 }) },
      change: { pyramid: { 1: ['L1-02'], 2: [], 3: [] } },
    })
      .play({ type: 'BUY', card: 'L1-02' })
      .expectActive('ana')
      .play(take(0))
      .expectActive('boris');
  });

  it('gives a royal card at 3 crowns', () => {
    startWith({
      ana: { owned: ['L1-05', 'L1-10'], tokens: tokensOf({ red: 3 }) },
      change: { pyramid: { 1: ['L1-15'], 2: [], 3: [] } },
    })
      .play({ type: 'BUY', card: 'L1-15' })
      .expectView('ana', { step: { type: 'CHOOSE_ROYAL' } })
      .play({ type: 'CHOOSE_ROYAL', royal: 'R4' })
      .expectState({ royals: ['R1', 'R2', 'R3'], seats: { ana: { royals: ['R4'] } } })
      // The royal card gives another turn.
      .expectActive('ana');
  });

  it('can be reserved from a deck without showing them to the other player', () => {
    const match = startWith({
      board: 'o.... ..... ..... ..... .....',
      change: { decks: { 1: ['L1-07', 'L1-08'], 2: [], 3: [] } },
    }).play({ type: 'RESERVE_FROM_DECK', gold: 0, level: 1 });
    match
      .expectState({ seats: { ana: { reserved: [{ id: 'L1-07', isPublic: false }] } } })
      .expectView('ana', { seats: { ana: { reserved: [{ id: 'L1-07' }] } } })
      .expectView('boris', {
        seats: { ana: { reserved: [{ id: null, level: 1 }] } },
        lastAction: { type: 'RESERVE', card: null },
      })
      .expectEvents([{ type: 'CARD_RESERVED', card: null }], 'boris');
  });

  it('must refill the board when nothing else is possible, and passes when not even that is', () => {
    startWith({ change: { bag: tokensOf({ red: 1 }) } }).expectActions('ana', [{ type: 'REFILL' }]);
    startWith({ change: { pyramid: { 1: [], 2: [], 3: [] } } })
      .expectActions('ana', [{ type: 'PASS' }])
      .play({ type: 'PASS' })
      .expectActive('boris');
  });
});

describe('winning', () => {
  it.each([
    ['points' as const, ['L3-02', 'L3-04', 'L3-06', 'L3-08', 'L3-11'] as CardId[]],
    ['crowns' as const, ['L3-01', 'L3-03', 'L3-05', 'L3-12', 'L1-05'] as CardId[]],
    ['color' as const, ['L3-02', 'L2-04', 'L2-03', 'L2-01', 'L1-04'] as CardId[]],
  ])('ends the match with %s at the end of the turn', (reason, owned) => {
    startWith({ board: 'w.... ..... ..... ..... .....', ana: { owned } })
      .play(take(0))
      .expectState({ winner: { playerId: 'ana', reason } })
      .expectResult({ winners: ['ana'], ranking: [['ana'], ['boris']] });
  });
});

describe('gem rivals', () => {
  const invariants = {
    'there are always 25 tokens': (state: State) => {
      const seats = Object.values(state.seats).map(({ tokens }) => countTokens(tokens));
      const board = state.board.filter((token) => token !== null).length;
      return board + countTokens(state.bag) + seats.reduce((a, b) => a + b, 0) === 25;
    },
    'each card is in one place': (state: State) => {
      const ids = [
        ...Object.values(state.decks).flat(),
        ...Object.values(state.pyramid).flat(),
        ...Object.values(state.seats).flatMap(({ cards, reserved }) => [
          ...cards.map(({ id }) => id),
          ...reserved.map(({ id }) => id),
        ]),
      ].filter((id) => id !== null);
      return ids.length === 67 && new Set(ids).size === 67;
    },
    'there are 3 privileges': (state: State) =>
      state.privileges +
        Object.values(state.seats).reduce((sum, seat) => sum + seat.privileges, 0) ===
      3,
    // During a turn, the active player can have more.
    'the player who waits has at most 10 tokens': (state: State) =>
      Object.entries(state.seats).every(
        ([playerId, seat]) => playerId === state.current || countTokens(seat.tokens) <= 10,
      ),
  };

  it('keeps the rules of the platform, and hides the cards', { timeout: 60_000 }, () => {
    checkGame(game, {
      matches: 8,
      choose: (choice) => greedy.chooseCommand(choice) as Command,
      invariants,
      secrets: getHiddenCards,
      changeSecrets: changeHiddenCards,
    });
  });

  it('ends also between random players', { timeout: 60_000 }, () => {
    checkGame(game, { matches: 3, invariants });
  });

  it('has a computer player that beats a random one', () => {
    let wins = 0;
    for (let round = 0; round < 10; round++) {
      const match = createTestMatch(game, { players: ['ana', 'boris'], seed: `round-${round}` });
      for (let turn = 0; turn < 2000 && match.session.status === 'active'; turn++) {
        const [playerId = ''] = match.session.activePlayers;
        const actions = match.session.getAvailableActions(playerId);
        const choice = { playerId, view: match.view(playerId), actions, random: random(turn) };
        const other = actions[(turn * 7919) % actions.length];
        const command = playerId === 'ana' ? (greedy.chooseCommand(choice) as Command) : other;
        if (!command) throw new Error('Nothing to do.');
        match.send(playerId, command);
      }
      if (match.session.result?.winners.includes('ana')) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(8);
  });

  it('has a valid manifest', () => {
    expect(parseManifest(manifest)).toMatchObject({ ok: true });
    expect(TOKENS).toHaveLength(7);
  });
});

/** A simple random source for the computer player. */
function random(seed: number) {
  let value = seed + 1;
  const next = () => (value = (value * 16807) % 2147483647) / 2147483647;
  return {
    integer: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    rollDice: (count: number, sides = 6) =>
      Array.from({ length: count }, () => 1 + Math.floor(next() * sides)),
    shuffle: <Item>(items: readonly Item[]) => [...items].sort(() => next() - 0.5),
    pick: <Item>(items: readonly Item[]) => items[Math.floor(next() * items.length)] as Item,
    pickWeighted: <Item>(choices: readonly { item: Item }[]) => (choices[0] as { item: Item }).item,
  };
}
