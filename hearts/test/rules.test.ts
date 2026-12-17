import {
  createPlayingCards,
  parseManifest,
  startPhase,
  type PlayerId,
  type PlayingCard,
  type Random,
} from '@boardgame-studio/game-sdk';
import { checkGame, createTestMatch } from '@boardgame-studio/testkit';
import { describe, expect, it } from 'vitest';
import manifest from '../game.json' with { type: 'json' };
import game, { type Command, type Event, type State } from '../src/rules/index.js';

const PLAYERS = ['ana', 'boris', 'ceca', 'dejan'];
const ALL_CARDS = createPlayingCards();

const play = (card: PlayingCard): Command => ({ type: 'PLAY_CARD', card });
const pass = (...cards: PlayingCard[]): Command => ({ type: 'PASS_CARDS', cards });
const cards = (text: string) => text.split(' ').filter(Boolean) as PlayingCard[];
const byPlayer = <Value>(values: readonly Value[]) =>
  Object.fromEntries(PLAYERS.map((playerId, seat) => [playerId, values[seat] as Value]));

interface Situation extends Partial<Omit<State, 'hands' | 'taken' | 'scores'>> {
  /** The hands of ana, boris, ceca, and dejan. */
  readonly hands: readonly [string, string, string, string];
  /** Cards that were taken earlier. The player who leads next is ana. */
  readonly taken?: readonly [string, string, string, string];
  readonly scores?: readonly [number, number, number, number];
}

/** Starts in the middle of a round, when ana leads a trick. */
function startWith({ hands, taken = ['', '', '', ''], scores = [0, 0, 0, 0], ...rest }: Situation) {
  return createTestMatch(game, {
    from: (state) => ({
      ...state,
      phase: startPhase('PLAY', ['ana']),
      hands: byPlayer(hands.map(cards)),
      taken: byPlayer(taken.map(cards)),
      scores: byPlayer(scores),
      ...rest,
    }),
  });
}

describe('passing', () => {
  const hands = byPlayer([
    cards('2C 3C 4C 5C 6C 7C 8C 9C TC JC QC KC AC'),
    cards('2D 3D 4D 5D 6D 7D 8D 9D TD JD QD KD AD'),
    cards('2H 3H 4H 5H 6H 7H 8H 9H TH JH QH KH AH'),
    cards('2S 3S 4S 5S 6S 7S 8S 9S TS JS QS KS AS'),
  ]);
  const startRound = (round: number) =>
    createTestMatch(game, { from: (state) => ({ ...state, hands, round }) });

  it('deals 13 cards to each player', () => {
    const { state, session } = createTestMatch(game);
    expect(Object.values(state.hands).map(({ length }) => length)).toEqual([13, 13, 13, 13]);
    expect(Object.values(state.hands).flat().sort()).toEqual([...ALL_CARDS].sort());
    expect(session.activePlayers).toEqual(PLAYERS);
  });

  it('lets everybody choose in any order, and then exchanges all cards at once', () => {
    const match = startRound(1)
      .send('ceca', pass('QH', 'KH', 'AH'))
      .expectEvents([{ type: 'PASS_CHOSEN', playerId: 'ceca' }])
      .expectActive('ana', 'boris', 'dejan')
      .expectView('ceca', { passing: { to: 'dejan', cards: ['QH', 'KH', 'AH'] } })
      // dejan must not know yet what ceca chose.
      .expectView('dejan', { passing: { to: 'ana', cards: null }, received: null })
      .expectRefused('ceca', pass('2H', '3H', '4H'), 'NOT_ACTIVE')
      .send('ana', pass('2C', 'KC', 'AC'))
      .send('dejan', pass('QS', 'KS', 'AS'))
      .send('boris', pass('QD', 'KD', 'AD'));

    match
      .expectState({
        hands: {
          ana: cards('3C 4C 5C 6C 7C 8C 9C TC JC QC QS KS AS'),
          boris: cards('2C KC AC 2D 3D 4D 5D 6D 7D 8D 9D TD JD'),
        },
      })
      .expectActive('boris')
      .expectView('boris', {
        phase: 'PLAY',
        received: { from: 'ana', cards: ['2C', 'KC', 'AC'] },
        hands: { ana: { count: 13, cards: null } },
      });
  });

  it('shows passed cards only to the players who gave or received them', () => {
    const match = startRound(1)
      .send('ana', pass('2C', 'KC', 'AC'))
      .send('boris', pass('QD', 'KD', 'AD'))
      .send('ceca', pass('QH', 'KH', 'AH'))
      .send('dejan', pass('QS', 'KS', 'AS'));
    const fromAna = { type: 'CARDS_PASSED', from: 'ana', to: 'boris', count: 3 } as const;
    const seenBy = (playerId: string) =>
      match.session
        .getPlayerEvents(match.events, playerId)
        .find((event) => event.type === 'CARDS_PASSED' && event.from === 'ana');
    expect(seenBy('ana')).toEqual({ ...fromAna, cards: ['2C', 'KC', 'AC'] });
    expect(seenBy('boris')).toEqual({ ...fromAna, cards: ['2C', 'KC', 'AC'] });
    expect(seenBy('ceca')).toEqual({ ...fromAna, cards: null });
  });

  it('changes the direction with each round, and skips every fourth', () => {
    const target = (round: number) => startRound(round).view('ana').passing?.to;
    expect([1, 2, 3, 5].map(target)).toEqual(['boris', 'dejan', 'ceca', 'boris']);

    const { state } = createTestMatch(game, { options: { target: 1000 } });
    expect(state.round).toBe(1);
  });

  it('refuses cards from other hands, the same card twice, and a wrong number of cards', () => {
    startRound(1)
      .expectRefused('ana', pass('2C', '3C', '2D'), 'NOT_IN_HAND')
      .expectRefused('ana', pass('2C', '2C', '3C'), 'NOT_IN_HAND')
      .expectRefused('ana', pass('2C', '3C'), 'INVALID_COMMAND')
      .expectRefused('ana', { type: 'PASS_CARDS', cards: ['1X', '2C', '3C'] }, 'INVALID_COMMAND')
      .expectRefused('ana', play('2C'), 'WRONG_PHASE');
  });

  it('lists every way to choose three of 13 cards', () => {
    expect(startRound(1).session.getAvailableActions('ana')).toHaveLength(286);
  });
});

describe('playing', () => {
  it('starts with the two of clubs', () => {
    startWith({
      hands: [
        '2C 3C 4C 5C 6C 7C 8C 9C TC JC QC KC AC',
        '2D 3D 4D 5D 6D 7D 8D 9D TD JD QD KD AD',
        '2H 3H 4H 5H 6H 7H 8H 9H TH JH QH KH AH',
        'QS 3H 4S 5S 6S 7S 8S 9S TS JS 2S KS AS',
      ],
    })
      .expectRefused('ana', play('3C'), 'MUST_LEAD_TWO_OF_CLUBS')
      .expectActions('ana', [play('2C')])
      .play(play('2C'), play('2D'))
      // ceca has only hearts, so even the first trick can contain one.
      .play(play('2H'))
      .expectState({ heartsBroken: true })
      .expectRefused('dejan', play('QS'), 'NO_POINTS_IN_FIRST_TRICK')
      .expectRefused('dejan', play('3H'), 'NO_POINTS_IN_FIRST_TRICK')
      .play(play('2S'))
      .expectEvents([{ type: 'CARD_PLAYED' }, { type: 'TRICK_TAKEN', playerId: 'ana', points: 1 }]);
  });

  it('requires players to follow suit', () => {
    startWith({ hands: ['5C 2S', '6C 3S', '4D 4S', 'AC 5S'] })
      .play(play('5C'))
      .expectRefused('boris', play('3S'), 'MUST_FOLLOW_SUIT')
      .expectRefused('boris', play('AC'), 'NOT_IN_HAND')
      .expectActions('boris', [play('6C')])
      .play(play('6C'))
      .expectActions('ceca', [play('4D'), play('4S')]);
  });

  it('gives the trick to the highest card of the leading suit', () => {
    startWith({ hands: ['5C 2S', '6C 3S', 'AD 4S', 'TC 5S'] })
      .play(play('5C'), play('6C'), play('AD'), play('TC'))
      .expectEvents([
        { type: 'CARD_PLAYED' },
        { type: 'TRICK_TAKEN', playerId: 'dejan', points: 0 },
      ])
      .expectActive('dejan')
      .expectState({
        trick: [],
        lastTrick: { winner: 'dejan' },
        taken: { dejan: cards('5C 6C AD TC') },
      });
  });

  it('does not allow hearts to lead before they are broken', () => {
    const hands = ['2H 3C', '3H 4C', '4H 5C', '5H 6C'] as const;
    startWith({ hands })
      .expectRefused('ana', play('2H'), 'HEARTS_NOT_BROKEN')
      .expectActions('ana', [play('3C')]);
    startWith({ hands, heartsBroken: true }).expectActions('ana', [play('2H'), play('3C')]);
    startWith({ hands: ['2H 3H', '4H 4C', '5H 5C', '6H 6C'] }).expectActions('ana', [
      play('2H'),
      play('3H'),
    ]);
  });

  it('does not break hearts with the queen of spades', () => {
    startWith({ hands: ['2S 3S', 'QS 4C', '4S 5C', '5S 6C'] })
      .play(play('2S'), play('QS'))
      .expectState({ heartsBroken: false });
  });
});

describe('scoring', () => {
  const lastTrick = ['2H', '3H', '4H', 'QS'] as const;
  const others = ALL_CARDS.filter((card) => !(lastTrick as readonly string[]).includes(card));
  const hearts = others.filter((card) => card.endsWith('H')).join(' ');
  const harmless = others.filter((card) => !card.endsWith('H')).join(' ');
  const finishRound = (situation: Partial<Situation>) =>
    startWith({ hands: lastTrick, heartsBroken: true, ...situation }).play(...lastTrick.map(play));

  it('counts hearts and the queen of spades, and starts the next round', () => {
    finishRound({ taken: [hearts, harmless, '', ''], scores: [1, 2, 3, 4] })
      .expectEvents([
        { type: 'CARD_PLAYED' },
        { type: 'TRICK_TAKEN', playerId: 'ceca', points: 16 },
        { points: { ana: 10, boris: 0, ceca: 16, dejan: 0 }, moonShooter: null },
        { type: 'ROUND_STARTED', round: 2 },
      ])
      .expectState({ round: 2, scores: { ana: 11, boris: 2, ceca: 19, dejan: 4 } })
      .expectState({ heartsBroken: false, trick: [], passes: {} })
      // Players can still see how the round ended.
      .expectView('ana', {
        lastTrick: { winner: 'ceca' },
        lastRound: { points: { ana: 10, boris: 0, ceca: 16, dejan: 0 }, moonShooter: null },
      })
      .expectActive(...PLAYERS)
      .expectResult(null);
  });

  it('gives 26 points to everybody else after shooting the moon', () => {
    finishRound({ taken: ['', harmless, hearts, ''], scores: [1, 2, 3, 4] })
      .expectState({ scores: { ana: 27, boris: 28, ceca: 3, dejan: 30 } })
      .expectEvents([
        { type: 'CARD_PLAYED' },
        { type: 'TRICK_TAKEN' },
        { type: 'ROUND_SCORED', moonShooter: 'ceca' },
        { type: 'ROUND_STARTED' },
      ]);
  });

  it('ends the match at the target, and the lowest score wins', () => {
    finishRound({ taken: [hearts, harmless, '', ''], scores: [95, 20, 30, 20] })
      .expectResult({
        winners: ['boris', 'dejan'],
        ranking: [['boris', 'dejan'], ['ceca'], ['ana']],
        scores: { ana: 105, boris: 20, ceca: 46, dejan: 20 },
      })
      .expectActive();
  });

  it('starts the fourth round without passing', () => {
    const match = finishRound({ taken: [hearts, harmless, '', ''], round: 3 });
    const [leader = ''] = match.session.activePlayers;
    expect(match.state.hands[leader]).toContain('2C');
    match
      .expectState({ round: 4, phase: { name: 'PLAY', waitingFor: [leader] } })
      .expectView('ana', { passing: null, received: null })
      .expectActions(leader, [play('2C')]);
  });
});

/** Returns the cards in other hands, without those that the player passed on and still knows. */
function getHiddenCards(
  { hands, passes, phase, lastTrick }: State,
  playerId: PlayerId,
): PlayingCard[] {
  // The last trick can be from the previous round, so its cards can be hidden again.
  const known = (lastTrick?.cards ?? []).map(({ card }) => card);
  if (phase.name === 'PLAY') known.push(...(passes[playerId] ?? []));
  return Object.keys(hands)
    .filter((owner) => owner !== playerId)
    .flatMap((owner) => hands[owner] ?? [])
    .filter((card) => !known.includes(card));
}

/** Deals the hidden cards again. The two of clubs stays, because its owner leads the first trick. */
function changeHiddenCards(state: State, playerId: PlayerId, random: Random): State {
  const hidden = getHiddenCards({ ...state, lastTrick: null }, playerId).filter(
    (card): boolean => card !== '2C',
  );
  const shuffled = random.shuffle(hidden);
  const replacement = new Map(hidden.map((card, index) => [card, shuffled[index] ?? card]));
  const hands = Object.fromEntries(
    Object.entries(state.hands).map(([owner, hand]) => [
      owner,
      owner === playerId ? hand : hand.map((card) => replacement.get(card) ?? card),
    ]),
  );
  return { ...state, hands };
}

describe('hearts', () => {
  it('keeps the rules of the platform, and hides the cards of other players', () => {
    checkGame(game, {
      matches: 10,
      invariants: {
        'each of the 52 cards is in one place': ({ hands, trick, taken }) => {
          const all = [...Object.values(hands), ...Object.values(taken)].flat();
          all.push(...trick.map(({ card }) => card));
          return all.length === 52 && new Set(all).size === 52;
        },
        'a round gives 26 or 78 points': ({ scores }) =>
          Object.values(scores).reduce((sum, score) => sum + score, 0) % 26 === 0,
      },
      secrets: getHiddenCards,
      eventSecrets: (event: Event, playerId) =>
        event.type === 'CARDS_PASSED' && event.from !== playerId && event.to !== playerId
          ? (event.cards ?? [])
          : [],
      changeSecrets: changeHiddenCards,
    });
  }, 30_000);

  it('has a valid manifest', () => {
    expect(parseManifest(manifest)).toMatchObject({ ok: true });
  });
});
