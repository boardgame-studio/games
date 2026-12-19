import { parseManifest } from '@boardgame-studio/sdk';
import { createPlayingCards, type PlayingCard } from '@boardgame-studio/plugin-playing-cards/core';
import { checkGame, createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it } from 'vitest';
import manifest from '../../game.json' with { type: 'json' };
import { addsUpTo, findSets, getCardPoints } from '../src/rules/cards.js';
import game, { type State } from '../src/rules/index.js';
import { changeHiddenCards, getHiddenCards } from './privacy.js';

const play = (card: PlayingCard) => ({ type: 'PLAY_CARD', card }) as const;
const take = (...cards: PlayingCard[]) => ({ type: 'TAKE', cards }) as const;
const finish = { type: 'FINISH' } as const;

/** Starts in the middle of a deal. Ana is next, and Boris is the dealer. */
function startWith(
  table: readonly PlayingCard[],
  hand: readonly PlayingCard[],
  change: Partial<State> = {},
  players = ['ana', 'boris'],
) {
  return createTestMatch(game, {
    players,
    from: (state) => ({
      ...state,
      current: 'ana',
      dealer: 'boris',
      table,
      hands: { ...Object.fromEntries(players.map((id) => [id, ['3S']])), ana: hand },
      deck: [],
      ...change,
    }),
  });
}

describe('the values of the cards', () => {
  it('count aces on the table as 1 or 11', () => {
    expect(addsUpTo(['AS', 'TD'], 11)).toBe(true);
    expect(addsUpTo(['AS', 'TD'], 12)).toBe(false);
    expect(addsUpTo(['AS', 'AD'], 12)).toBe(true);
    expect(addsUpTo(['AS', 'AD'], 2)).toBe(true);
    expect(addsUpTo([], 0)).toBe(false);
  });

  it('give every set only once', () => {
    expect(findSets(['7S', '3D', '4C', 'TH', 'QC'], 'TD')).toEqual([['3D', '7S'], ['TH']]);
    expect(findSets(['AS', 'AD', 'TH'], 'JD')).toEqual([
      ['AD', 'AS', 'TH'],
      ['AD', 'AS'],
    ]);
    expect(findSets(['AS', 'TH', '9C'], 'AD')).toEqual([['AS', 'TH'], ['AS']]);
    expect(findSets(['JS', 'AC', 'AH', 'QD'], 'KD')).toEqual([
      ['AC', 'AH', 'JS'],
      ['AC', 'QD'],
      ['AH', 'QD'],
    ]);
  });

  it('are worth 22 points together', () => {
    const points = createPlayingCards().map(getCardPoints);
    expect(points.reduce((sum, value) => sum + value, 0)).toBe(22);
    expect([getCardPoints('TD'), getCardPoints('2C'), getCardPoints('2D')]).toEqual([2, 1, 0]);
  });
});

describe('the deal', () => {
  it.each([
    [2, 36],
    [3, 30],
    [4, 24],
  ])('with %i players leaves %i cards', (count, deckCount) => {
    const players = ['ana', 'boris', 'ceca', 'dejan'].slice(0, count);
    const { state, session } = createTestMatch(game, { players });
    expect(state.deck).toHaveLength(deckCount);
    expect(state.table).toHaveLength(4);
    expect(Object.values(state.hands).map(({ length }) => length)).toEqual(players.map(() => 6));
    const dealer = players.indexOf(state.dealer);
    expect(session.activePlayers).toEqual([players[(dealer + 1) % count]]);
  });

  it('gives new hands when all hands are empty', () => {
    const deck = createPlayingCards().slice(0, 12);
    const match = startWith(['2D'], ['KS'], { deck }, ['ana', 'boris', 'ceca'])
      .play(play('KS'), play('3S'), play('3S'), finish)
      .expectEvents([{ type: 'HANDS_DEALT', count: 4 }])
      .expectActive('ana');
    expect(match.state.deck).toEqual([]);
    expect(match.state.table).toContain('2D');
  });
});

describe('a turn', () => {
  it('leaves a card that can take nothing', () => {
    startWith(['7S'], ['KS', '2S'])
      .expectRefused('ana', play('QS'), 'NOT_IN_HAND')
      .expectRefused('ana', take('7S'), 'PLAY_FIRST')
      .expectRefused('ana', finish, 'PLAY_FIRST')
      .play(play('KS'))
      .expectState({ table: ['7S', 'KS'], play: { status: 'LEFT' }, lastTaker: null })
      .expectActive('boris');
  });

  it('takes several sets, one after another', () => {
    startWith(['7S', '3D', 'TH', '9C', 'AS', 'QC'], ['TD', '2S'])
      .play(play('TD'))
      .expectActive('ana')
      .expectActions('ana', [take('3D', '7S'), take('TH'), take('9C', 'AS'), finish])
      .expectRefused('ana', play('2S'), 'CARD_ALREADY_PLAYED')
      .expectRefused('ana', take('QC'), 'WRONG_SUM')
      .expectRefused('ana', take('TH', 'TS'), 'NOT_ON_TABLE')
      .expectRefused('ana', take('TH', 'TH'), 'NOT_ON_TABLE')
      .play(take('TH'), take('7S', '3D'))
      .expectActive('ana')
      .play(take('AS', '9C'))
      // No other set is possible, so the turn is over.
      .expectActive('boris')
      .expectState({
        table: ['QC'],
        play: { status: 'TAKEN', taken: ['TH', '7S', '3D', 'AS', '9C'] },
        lastTaker: 'ana',
        tablas: [0, 0],
      });
  });

  it('can take less than possible, or nothing', () => {
    startWith(['7S', '3D', 'TH'], ['TD', '2S'])
      .play(play('TD'), take('TH'), finish)
      .expectState({ table: ['7S', '3D'], play: { status: 'TAKEN' } })
      .expectActive('boris');
    startWith(['7S', '3D', 'TH'], ['TD', '2S'])
      .play(play('TD'), finish)
      .expectState({ table: ['7S', '3D', 'TH', 'TD'], play: { status: 'LEFT' }, lastTaker: null });
  });

  it('counts a tabla for an empty table', () => {
    startWith(['7S', '3D'], ['TD', '2S'])
      .play(play('TD'), take('3D', '7S'))
      .expectEvents([{ type: 'CARDS_TAKEN' }, { type: 'TABLA', playerId: 'ana' }])
      .expectState({ table: [], tablas: [1, 0], piles: [['3D', '7S', 'TD'], []] });
  });
});

describe('the end of a deal', () => {
  /** Boris plays the last card. */
  const last = (table: readonly PlayingCard[], change: Partial<State> = {}) =>
    startWith(table, [], {
      current: 'boris',
      hands: { ana: [], boris: ['3S'] },
      target: 500,
      ...change,
    });

  it('gives the rest to the last player who took cards', () => {
    last(['KS', 'QS'], {
      lastTaker: 'ana',
      piles: [
        ['TD', 'TS'],
        ['2C', '4C'],
      ],
    })
      .play(play('3S'))
      .expectEvents([
        { type: 'CARD_PLAYED' },
        { type: 'REST_TAKEN', playerId: 'ana', cards: ['KS', 'QS', '3S'] },
        {
          type: 'DEAL_SCORED',
          teams: [
            { cards: 5, cardPoints: 5, mostCards: 3, total: 8 },
            { cards: 2, cardPoints: 1, mostCards: 0, total: 1 },
          ],
        },
        { type: 'DEAL_STARTED', dealer: 'ana' },
      ])
      .expectState({ scores: [8, 1], deal: 2, lastTaker: null, tablas: [0, 0] })
      .expectActive('boris');
  });

  it('gives the rest to the dealer when nobody took cards', () => {
    last(['KS', 'QS'])
      .play(play('3S'))
      .expectState({ scores: [0, 5] });
  });

  it('counts no tabla for the last card', () => {
    last(['3D'], { tablas: [2, 0] })
      .play(play('3S'), take('3D'))
      .expectState({
        scores: [2, 3],
        lastDeal: [{ tablas: 2 }, { tablas: 0, mostCards: 3 }],
      });
  });

  it('gives no points for the most cards after a tie', () => {
    last(['3D'], { piles: [['4D', '5D'], []] })
      .play(play('3S'), take('3D'))
      .expectState({ scores: [0, 0] });
  });

  it('ends the match only with a single best score', () => {
    last(['3D'], { target: 10, scores: [9, 7] })
      .play(play('3S'), take('3D'))
      .expectResult({ winners: ['boris'], scores: { ana: 9, boris: 10 } })
      .expectActive();
    last(['3D'], { target: 10, scores: [10, 7] })
      .play(play('3S'), take('3D'))
      .expectResult(null)
      .expectState({ deal: 2, scores: [10, 10] });
  });

  it('gives partners the same result', () => {
    const players = ['ana', 'boris', 'ceca', 'dejan'];
    startWith(
      ['3D'],
      [],
      {
        current: 'ceca',
        target: 3,
        hands: { ana: [], boris: [], ceca: ['3S'], dejan: [] },
      },
      players,
    )
      .play(play('3S'), take('3D'))
      .expectResult({
        winners: ['ana', 'ceca'],
        ranking: [
          ['ana', 'ceca'],
          ['boris', 'dejan'],
        ],
      });
  });
});

describe('tablić', () => {
  it('keeps the rules of the platform, and hides the cards', { timeout: 60_000 }, () => {
    checkGame(game, {
      matches: 6,
      invariants: {
        'each of the 52 cards is in one place': (state) => {
          const { deck, hands, table, piles, play: last } = state;
          const all = [...deck, ...Object.values(hands).flat(), ...table, ...piles.flat()];
          if (last?.status === 'CHOOSING') all.push(last.card, ...last.taken);
          return all.length === 52 && new Set(all).size === 52;
        },
        'a complete deal has at least 22 points': ({ lastDeal }) =>
          lastDeal === null || lastDeal.reduce((sum, { total }) => sum + total, 0) >= 22,
      },
      secrets: getHiddenCards,
      // Everybody sees the cards of all events. They can be dealt again at the same moment.
      eventSecrets: () => [],
      changeSecrets: changeHiddenCards,
    });
  });

  it('has a valid manifest', () => {
    expect(parseManifest(manifest)).toMatchObject({ ok: true });
  });
});
