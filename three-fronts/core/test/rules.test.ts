import { parseManifest } from '@boardgame-studio/sdk';
import { checkGame, createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it } from 'vitest';
import manifest from '../../game.json' with { type: 'json' };
import { chooseGreedy } from '../src/agents/index.js';
import game, {
  CARDS,
  FRONTS,
  getCard,
  getFrontStrength,
  getWithdrawalPoints,
  type CardId,
  type State,
} from '../src/rules/index.js';
import { changeHiddenCards, getHiddenCards, startWith, uidOf, whereIs } from './helpers.js';

const cardsOf = (state: State) => [
  ...state.deck,
  ...Object.values(state.hands).flat(),
  ...state.fronts.flatMap((table) =>
    Object.values(table.stacks)
      .flat()
      .map(({ card }) => card),
  ),
  ...state.tasks.flatMap((task) =>
    task.kind === 'step' && 'card' in task.step && task.step.card ? [task.step.card] : [],
  ),
];

const strengths = (state: State, front: number) => [
  getFrontStrength(state.fronts, state.mode, 'ana', front),
  getFrontStrength(state.fronts, state.mode, 'boris', front),
];

describe('the game', () => {
  it('has a valid manifest', () => {
    expect(parseManifest(manifest)).toMatchObject({ ok: true });
  });

  it('has 36 cards, six for each front, with the strengths 1 to 6', () => {
    expect(CARDS).toHaveLength(36);
    for (const front of FRONTS) {
      const own = CARDS.filter((card) => card.front === front);
      expect(own.map(({ strength }) => strength)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(own[5]?.ability).toBeNull();
    }
  });

  it('deals six cards to each player from the cards of three fronts', () => {
    const { state } = createTestMatch(game, { players: ['ana', 'boris'] });
    expect(state.fronts.map(({ front }) => front).sort()).toEqual(['ground', 'sea', 'sky']);
    expect(state.hands.ana).toHaveLength(6);
    expect(state.hands.boris).toHaveLength(6);
    expect(state.deck).toHaveLength(6);
  });

  it('uses five fronts and ten cards in Epic mode', () => {
    const { state } = createTestMatch(game, {
      players: ['ana', 'boris'],
      options: { mode: 'epic' },
    });
    expect(state.fronts).toHaveLength(5);
    expect(state.hands.ana).toHaveLength(10);
    expect(state.deck).toHaveLength(10);
  });

  it('plays the expansion fronts when they are chosen', () => {
    const { state } = createTestMatch(game, {
      players: ['ana', 'boris'],
      options: { fronts: 'expansion' },
    });
    expect(state.fronts.map(({ front }) => front).sort()).toEqual(['council', 'market', 'shadows']);
  });
});

describe('playing a card', () => {
  it('puts a card face up only in its own front, but face down anywhere', () => {
    const match = startWith({ hands: { ana: ['sky-6', 'sea-6'], boris: ['ground-6'] } });
    const actions = match.session.getAvailableActions('ana');
    expect(actions).toContainEqual({ type: 'DEPLOY', card: 'sky-6', front: 0 });
    expect(actions).not.toContainEqual({ type: 'DEPLOY', card: 'sky-6', front: 1 });
    expect(actions).toContainEqual({ type: 'IMPROVISE', card: 'sky-6', front: 1 });
    match.send('ana', { type: 'IMPROVISE', card: 'sky-6', front: 1 });
    expect(strengths(match.state, 1)).toEqual([2, 0]);
    expect(match.state.turn).toBe('boris');
  });

  it('hides a face-down card from the other player', () => {
    const match = startWith({ hands: { ana: ['sky-6', 'sea-6'], boris: ['ground-6'] } });
    match.send('ana', { type: 'IMPROVISE', card: 'sky-6', front: 1 });
    const seen = match.view('boris').fronts[1]?.stacks.ana?.[0];
    expect(seen).toMatchObject({ card: null, faceUp: false, strength: 2 });
    expect(match.view('boris').unknown).toContain('sky-6');
  });
});

describe('the end of a battle', () => {
  it('gives 6 points to the player with more fronts when the cards run out', () => {
    const match = startWith({
      ana: [['sky-6'], [], []],
      boris: [[], ['ground-6'], []],
      hands: { ana: ['sea-1'], boris: ['sea-6'] },
    });
    match.play(
      { type: 'IMPROVISE', card: 'sea-1', front: 2 },
      { type: 'DEPLOY', card: 'sea-6', front: 2 },
    );
    expect(match.state.scores).toEqual({ ana: 0, boris: 6 });
    expect(match.state.history[0]).toMatchObject({ winner: 'boris', points: 6, how: 'fronts' });
    expect(match.state.battle).toBe(2);
    expect(match.state.first).toBe('boris');
  });

  it('gives ties and empty fronts to the first player', () => {
    const match = startWith({
      ana: [['sky-6'], [], []],
      boris: [['~sea-6', '~sea-5', '~ground-3'], [], []],
      hands: { ana: ['sea-1'], boris: ['sea-2'] },
    });
    expect(match.view('ana').fronts.map(({ controller }) => controller)).toEqual([
      'ana',
      'ana',
      'ana',
    ]);
    match.play(
      { type: 'IMPROVISE', card: 'sea-1', front: 1 },
      { type: 'IMPROVISE', card: 'sea-2', front: 1 },
    );
    expect(match.state.history[0]?.winner).toBe('ana');
  });

  it('moves the fronts one place to the right in the next battle', () => {
    const match = startWith({ hands: { ana: ['sky-6'], boris: ['sea-6'] } });
    match.send('ana', { type: 'WITHDRAW' });
    expect(match.state.fronts.map(({ front }) => front)).toEqual(['sea', 'sky', 'ground']);
  });

  it.each([
    ['first', 6, 2],
    ['first', 4, 2],
    ['first', 3, 3],
    ['first', 1, 4],
    ['first', 0, 6],
    ['second', 5, 2],
    ['second', 3, 3],
    ['second', 2, 4],
    ['second', 1, 6],
  ] as const)('a %s player who withdraws with %i cards gives %i points', (role, cards, points) => {
    expect(getWithdrawalPoints('standard', role, cards)).toBe(points);
  });

  it('gives the points of the table to the other player after a withdrawal', () => {
    const match = startWith({ hands: { ana: ['sky-6', 'sky-5', 'sky-4'], boris: ['sea-6'] } });
    match.send('ana', { type: 'WITHDRAW' });
    expect(match.state.scores).toEqual({ ana: 0, boris: 3 });
    expect(match.state.history[0]).toMatchObject({ how: 'withdrawal', winner: 'boris' });
  });

  it('ends the match at 12 points', () => {
    const match = startWith({
      hands: { ana: ['sky-6'], boris: ['sea-6'] },
      change: { scores: { ana: 0, boris: 10 } },
    });
    match.send('ana', { type: 'WITHDRAW' });
    expect(match.state.winner).toBe('boris');
    expect(match.session.result?.winners).toEqual(['boris']);
  });
});

describe('the abilities of the Sky', () => {
  it('Escort adds 3 in each adjacent front', () => {
    const match = startWith({ ana: [[], ['sky-1'], []] });
    expect([0, 1, 2].map((front) => strengths(match.state, front)[0])).toEqual([3, 1, 3]);
  });

  it('Paradrop lets the next card go face up anywhere', () => {
    const match = startWith({
      hands: { ana: ['sky-2', 'sea-5'], boris: ['ground-6', 'ground-5'] },
    });
    match.play(
      { type: 'DEPLOY', card: 'sky-2', front: 0 },
      { type: 'IMPROVISE', card: 'ground-6', front: 2 },
    );
    expect(match.session.getAvailableActions('ana')).toContainEqual({
      type: 'DEPLOY',
      card: 'sea-5',
      front: 0,
    });
  });

  it('Airfield lets weak cards go face up anywhere', () => {
    const match = startWith({
      ana: [['sky-4'], [], []],
      hands: { ana: ['sea-3', 'sea-4'], boris: ['ground-6'] },
    });
    const actions = match.session.getAvailableActions('ana');
    expect(actions).toContainEqual({ type: 'DEPLOY', card: 'sea-3', front: 0 });
    expect(actions).not.toContainEqual({ type: 'DEPLOY', card: 'sea-4', front: 0 });
  });

  it('Interceptor destroys a card that is played face down', () => {
    const match = startWith({ boris: [['sky-5'], [], []], hands: { ana: ['sea-6', 'sea-1'] } });
    match.send('ana', { type: 'IMPROVISE', card: 'sea-6', front: 2 });
    expect(match.state.fronts[2]?.stacks.ana).toEqual([]);
    expect(match.state.deck.at(-1)).toBe('sea-6');
  });

  it('Flyby flips a card in an adjacent front, and the flipped card uses its ability', () => {
    const match = startWith({
      boris: [[], ['~ground-2'], ['~sea-4']],
      hands: { ana: ['sky-3', 'sky-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'sky-3', front: 0 });
    expect(match.session.getAvailableActions('ana')).toEqual([
      { type: 'FLIP', uid: uidOf(match.state, 'ground-2') },
    ]);
    match.send('ana', { type: 'FLIP', uid: uidOf(match.state, 'ground-2') });
    // Boris's Sniper is face up now, so Boris flips any uncovered card.
    expect(match.session.activePlayers).toEqual(['boris']);
    match.send('boris', { type: 'FLIP', uid: uidOf(match.state, 'sky-3') });
    expect(whereIs(match.state, 'sky-3').faceUp).toBe(false);
    expect(match.state.turn).toBe('boris');
  });
});

describe('the abilities of the Ground', () => {
  it('Reserves draws a card and plays it face down to an adjacent front', () => {
    const match = startWith({ hands: { ana: ['ground-1', 'sky-6'] }, deck: ['sea-6'] });
    match.send('ana', { type: 'DEPLOY', card: 'ground-1', front: 1 });
    expect(match.session.getAvailableActions('ana')).toEqual([
      { type: 'PLACE', front: 0 },
      { type: 'PLACE', front: 2 },
    ]);
    expect(match.view('boris').tasks.at(-1)).toMatchObject({ step: { card: null } });
    match.send('ana', { type: 'PLACE', front: 2 });
    expect(whereIs(match.state, 'sea-6')).toMatchObject({ front: 2, faceUp: false });
  });

  it('Barrage makes the covered cards strength 4', () => {
    const match = startWith({ ana: [[], ['sky-1', '~sea-6', 'ground-4'], []] });
    expect(strengths(match.state, 1)[0]).toBe(4 + 4 + 4);
  });

  it('Sabotage makes each player flip one of their own cards', () => {
    const match = startWith({
      ana: [['sky-6'], [], []],
      boris: [[], [], ['sea-6']],
      hands: { ana: ['ground-5', 'sky-1'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'ground-5', front: 1 });
    match.send('ana', { type: 'FLIP', uid: uidOf(match.state, 'sky-6') });
    expect(match.session.activePlayers).toEqual(['boris']);
    match.send('boris', { type: 'FLIP', uid: uidOf(match.state, 'sea-6') });
    expect(whereIs(match.state, 'sea-6').faceUp).toBe(false);
  });
});

describe('the abilities of the Sea', () => {
  it('Ferry moves a card of the player to another front', () => {
    const match = startWith({ ana: [['sky-6'], [], []], hands: { ana: ['sea-1', 'sky-1'] } });
    match.send('ana', { type: 'DEPLOY', card: 'sea-1', front: 2 });
    match.send('ana', { type: 'MOVE', uid: uidOf(match.state, 'sky-6'), front: 1 });
    expect(whereIs(match.state, 'sky-6').front).toBe(1);
  });

  it('Mobilize makes the face-down cards of its owner strength 4', () => {
    const match = startWith({ ana: [['~sky-6'], [], ['sea-2']], boris: [['~sky-5'], [], []] });
    expect(strengths(match.state, 0)).toEqual([4, 2]);
  });

  it('Recall returns a face-down card to the hand and plays a card', () => {
    const match = startWith({ ana: [['~sky-6'], [], []], hands: { ana: ['sea-4', 'sky-1'] } });
    match.send('ana', { type: 'DEPLOY', card: 'sea-4', front: 2 });
    match.send('ana', { type: 'RETURN', uid: uidOf(match.state, 'sky-6') });
    expect(match.state.hands.ana).toContain('sky-6');
    match.send('ana', { type: 'DEPLOY', card: 'sky-6', front: 0 });
    expect(match.state.turn).toBe('boris');
  });

  it('Minefield destroys a card played to an adjacent front with 3 cards', () => {
    const match = startWith({
      ana: [[], ['sky-2', 'sky-3'], []],
      boris: [[], ['ground-2'], ['sea-5']],
      hands: { ana: ['ground-3', 'sky-6'] },
    });
    match.send('ana', { type: 'IMPROVISE', card: 'ground-3', front: 1 });
    expect(match.state.fronts[1]?.stacks.ana).toHaveLength(2);
  });
});

describe('the abilities of the Council', () => {
  const order = ['council', 'market', 'shadows'] as const;

  it('Sacrifice destroys an own card to destroy any uncovered card', () => {
    const match = startWith({
      order,
      ana: [[], ['market-6'], []],
      boris: [[], [], ['shadows-6']],
      hands: { ana: ['council-1', 'council-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'council-1', front: 0 });
    match.send('ana', { type: 'DESTROY', uid: uidOf(match.state, 'market-6') });
    match.send('ana', { type: 'DESTROY', uid: uidOf(match.state, 'shadows-6') });
    expect(match.state.fronts[2]?.stacks.boris).toEqual([]);
  });

  it('Courier moves onto a card played to an adjacent front', () => {
    const match = startWith({
      order,
      ana: [['council-2'], [], []],
      hands: { ana: ['market-6', 'council-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'market-6', front: 1 });
    expect(match.session.getAvailableActions('ana')).toEqual([
      { type: 'COURIER' },
      { type: 'SKIP' },
    ]);
    match.send('ana', { type: 'COURIER' });
    expect(match.state.fronts[1]?.stacks.ana?.map(({ card }) => card)).toEqual([
      'market-6',
      'council-2',
    ]);
  });

  it('Bargain reveals a card to flip a card that is not stronger', () => {
    const match = startWith({
      order,
      boris: [[], ['market-5'], []],
      hands: { ana: ['council-4', 'shadows-5', 'council-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'council-4', front: 0 });
    const uid = uidOf(match.state, 'market-5');
    expect(match.session.getAvailableActions('ana')).toContainEqual({
      type: 'BARGAIN',
      card: 'shadows-5',
      uid,
    });
    match.send('ana', { type: 'BARGAIN', card: 'shadows-5', uid });
    expect(match.view('boris').revealed.ana).toEqual(['shadows-5']);
  });

  it('Exchange gives a drawn card away, and the player draws another', () => {
    const match = startWith({
      order,
      hands: { ana: ['council-5', 'council-6'] },
      deck: ['market-1', 'market-2'],
    });
    match.send('ana', { type: 'DEPLOY', card: 'council-5', front: 0 });
    expect(match.view('boris').tasks.at(-1)).toMatchObject({ step: { card: null } });
    match.send('ana', { type: 'GIVE' });
    expect(match.state.hands.boris).toEqual(['ground-6', 'market-1']);
    expect(match.state.hands.ana).toEqual(['council-6', 'market-2']);
  });
});

describe('the abilities of the Market', () => {
  const order = ['council', 'market', 'shadows'] as const;

  it('Salvage gains supplies and flips the card', () => {
    const match = startWith({
      order,
      ana: [['council-4'], [], []],
      hands: { ana: ['market-1', 'market-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'market-1', front: 1 });
    match.send('ana', { type: 'SALVAGE', uid: uidOf(match.state, 'council-4') });
    expect(match.state.fronts[0]?.supplies.ana).toBe(4);
    expect(whereIs(match.state, 'council-4').faceUp).toBe(false);
    expect(strengths(match.state, 0)[0]).toBe(4 + 2);
  });

  it('Trade Route lets cards go face up anywhere and gives the other player a supply', () => {
    const match = startWith({
      order,
      ana: [[], ['market-2'], []],
      hands: { ana: ['shadows-6', 'market-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'shadows-6', front: 0 });
    expect(match.state.fronts[0]?.supplies.boris).toBe(1);
  });

  it('Stockpile gives 2 supplies to each player in different fronts', () => {
    const match = startWith({ order, hands: { ana: ['market-5', 'market-6'] } });
    match.send('ana', { type: 'DEPLOY', card: 'market-5', front: 1 });
    match.send('ana', { type: 'SUPPLY', front: 2 });
    expect(match.session.getAvailableActions('boris')).toEqual([
      { type: 'SUPPLY', front: 0 },
      { type: 'SUPPLY', front: 1 },
    ]);
  });
});

describe('the abilities of the Shadows', () => {
  const order = ['council', 'market', 'shadows'] as const;

  it('Spy Ring adds 3 for each face-down card in adjacent fronts', () => {
    const match = startWith({
      order,
      ana: [['~council-6'], ['shadows-2', '~market-6'], ['~shadows-6']],
    });
    expect(strengths(match.state, 1)[0]).toBe(2 + 2 + 3 * 2);
  });

  it('Disarm forces a named card to be played face down', () => {
    const match = startWith({
      order,
      hands: { ana: ['shadows-4', 'shadows-6'], boris: ['market-6', 'council-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'shadows-4', front: 2 });
    match.send('ana', { type: 'NAME', card: 'market-6' });
    expect(match.session.getAvailableActions('boris')).toEqual([
      { type: 'IMPROVISE', card: 'market-6', front: 0 },
      { type: 'IMPROVISE', card: 'market-6', front: 1 },
      { type: 'IMPROVISE', card: 'market-6', front: 2 },
      { type: 'WITHDRAW' },
    ]);
  });

  it('Watch makes the other player reveal a card', () => {
    const match = startWith({
      order,
      ana: [['council-6'], [], []],
      hands: { ana: ['shadows-5', 'market-1'], boris: ['market-4', 'council-5'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'shadows-5', front: 2 });
    match.send('boris', { type: 'REVEAL', card: 'market-4' });
    match.send('ana', { type: 'WATCH', card: 'market-1', uid: uidOf(match.state, 'council-6') });
    expect(whereIs(match.state, 'council-6').faceUp).toBe(false);
  });

  it('Mimic uses the ability of another face-up card', () => {
    const match = startWith({
      order,
      boris: [['council-3'], ['~market-6'], []],
      hands: { ana: ['shadows-1', 'market-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'shadows-1', front: 2 });
    match.send('ana', { type: 'MIMIC', uid: uidOf(match.state, 'council-3') });
    // Persuade flips a card next to the Mimic.
    expect(match.session.getAvailableActions('ana')).toEqual([
      { type: 'FLIP', uid: uidOf(match.state, 'market-6') },
    ]);
  });
});

describe('matches', () => {
  const invariants = {
    'every card is in one place': (state: State) => {
      const all = cardsOf(state);
      const expected = CARDS.filter(({ front }) =>
        state.fronts.some((table) => table.front === front),
      );
      return all.length === expected.length && new Set(all).size === all.length;
    },
    'only known cards are revealed': (state: State) =>
      state.revealed.every((id) => Object.values(state.hands).some((hand) => hand.includes(id))),
  };

  it('keep the rules and the secrets with computer players', { timeout: 120_000 }, () => {
    for (const options of [{}, { mode: 'epic' }, { fronts: 'expansion' }, { fronts: 'random' }]) {
      checkGame(game, {
        matches: 8,
        options,
        choose: chooseGreedy,
        invariants,
        changeSecrets: changeHiddenCards,
      });
    }
  });

  it('keep the rules with random players', { timeout: 120_000 }, () => {
    checkGame(game, { matches: 30, options: { fronts: 'random' }, invariants });
  });

  it('do not show a hidden card to the other player', () => {
    const match = createTestMatch(game, { players: ['ana', 'boris'] });
    const hidden: CardId[] = getHiddenCards(match.state, 'ana');
    expect(hidden).toHaveLength(12);
    expect(match.view('ana').unknown).toHaveLength(12);
    expect(getCard('sky-1').ability).toBe('escort');
  });
});
