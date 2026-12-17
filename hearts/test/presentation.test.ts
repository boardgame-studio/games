import { startPhase } from '@boardgame-studio/game-sdk';
import {
  findNode,
  layoutScreen,
  listOfferedIntents,
  scheduleEffects,
  walkNodes,
  type PresentationEffect,
} from '@boardgame-studio/presentation-contract';
import { buildModel, type PresentationInput } from '@boardgame-studio/presentation-sdk';
import { checkPresentation, createTestMatch } from '@boardgame-studio/testkit';
import { describe, expect, it } from 'vitest';
import adapter, { type Marked } from '../src/presentation/index.js';
import game, { type Command, type State, type View } from '../src/rules/index.js';
import { getHiddenCards } from './privacy.js';

type Input = PresentationInput<View, Command, Marked>;
const DESKTOP = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };

const start = () => createTestMatch(game, { seed: 'adapter' });
type Match = ReturnType<typeof start>;

function inputFor(match: Match, playerId: string, change: Partial<Input> = {}): Input {
  return {
    playerId,
    view: match.view(playerId),
    actions: match.session.getAvailableActions(playerId),
    interaction: [],
    pendingCommand: null,
    activePlayers: match.session.activePlayers,
    result: match.session.result,
    names: { ana: 'Ana', boris: 'Boris', ceca: 'Ceca', dejan: 'Dejan' },
    screen: DESKTOP,
    ...change,
  };
}
const show = (input: Input) => buildModel(adapter, input, 0);

/** Lets every player pass their first three cards. */
function passAll(match: Match): Match {
  for (const playerId of match.session.players) {
    const cards = (match.state.hands[playerId] ?? []).slice(0, 3);
    match.send(playerId, { type: 'PASS_CARDS', cards: [...cards] });
  }
  return match;
}

describe('passing cards', () => {
  it('marks and unmarks cards, and passes exactly three', () => {
    const match = start();
    const hand = match.state.hands.ana ?? [];
    let input = inputFor(match, 'ana');
    const press = (nodeId: string) => {
      const outcome = adapter.mapIntent(
        { type: nodeId === 'pass' ? 'activate' : 'select', nodeId },
        input,
      );
      if (outcome && 'interaction' in outcome) input = { ...input, ...outcome };
      return outcome;
    };
    const idOf = (index: number) => `card-1-${hand[index] ?? ''}`;
    const offered = () => listOfferedIntents(show(input)).map(({ nodeId }) => nodeId);

    expect(findNode(show(input), 'status')).toMatchObject({ text: 'Choose three cards for Boris' });
    expect(offered()).toHaveLength(13);

    [5, 0, 1].forEach((index) => press(idOf(index)));
    expect(findNode(show(input), idOf(5))).toMatchObject({
      y: -14,
      interaction: { select: { selected: true } },
    });
    // Only the marked cards and the button work now.
    expect(offered().sort()).toEqual([idOf(0), idOf(1), idOf(5), 'pass'].sort());

    press(idOf(0));
    expect(offered()).not.toContain('pass');
    press(idOf(12));
    const outcome = press('pass');
    const cards = [1, 5, 12].map((index) => hand[index]);
    expect(outcome).toEqual({ command: { type: 'PASS_CARDS', cards } });
    expect(input.actions).toContainEqual({ type: 'PASS_CARDS', cards });
  });

  it('keeps the marks while other players choose', () => {
    const match = start();
    const interaction = (match.state.hands.ana ?? []).slice(0, 2);
    const cards = (match.state.hands.boris ?? []).slice(0, 3);
    match.send('boris', { type: 'PASS_CARDS', cards });
    expect(adapter.updateInteraction?.(inputFor(match, 'ana', { interaction }))).toBe(interaction);
    expect(adapter.updateInteraction?.(inputFor(passAll(start()), 'ana', { interaction }))).toEqual(
      [],
    );
  });

  it('shows the chosen cards while the player waits', () => {
    const match = start();
    const cards = (match.state.hands.ana ?? []).slice(0, 3);
    match.send('ana', { type: 'PASS_CARDS', cards });
    const model = show(inputFor(match, 'ana'));
    expect(listOfferedIntents(model)).toEqual([]);
    expect(findNode(model, `card-1-${cards[0] ?? ''}`)).toMatchObject({ y: -14 });
    expect(findNode(model, 'status')).toMatchObject({ text: 'Waiting for Boris, Ceca, and Dejan' });
  });
});

describe('playing cards', () => {
  it('shows the own hand, the number of other cards, the scores, and the trick', () => {
    const match = passAll(start());
    const [leader = ''] = match.session.activePlayers;
    match.play({ type: 'PLAY_CARD', card: '2C' });
    const viewer = leader === 'ana' ? 'boris' : 'ana';
    const seat = match.session.players.indexOf(leader);
    const model = show(inputFor(match, viewer));
    const ids = [...walkNodes(model)].map(({ id }) => id);
    for (const card of match.state.hands[viewer] ?? []) expect(ids).toContain(`card-1-${card}`);
    expect(findNode(model, `player-${seat}-count`)).toMatchObject({ text: '12' });
    expect(findNode(model, `player-${seat}-score`)).toMatchObject({ text: '0 points' });
    expect(findNode(model, 'card-1-2C')).toMatchObject({ kind: 'card', face: { symbol: '♣' } });
  });

  it('offers only legal cards', () => {
    const match = passAll(start());
    const [leader = ''] = match.session.activePlayers;
    const input = inputFor(match, leader);
    const intent = { type: 'activate', nodeId: 'card-1-2C' } as const;
    expect(listOfferedIntents(show(input))).toEqual([intent]);
    expect(adapter.mapIntent(intent, input)).toEqual({
      command: { type: 'PLAY_CARD', card: '2C' },
    });
    const pending = show({ ...input, pendingCommand: { type: 'PLAY_CARD', card: '2C' } });
    expect(findNode(pending, 'card-1-2C')).toMatchObject({ opacity: 0.6, width: 90 });
  });
});

describe('the end of a round', () => {
  const deal = createTestMatch(game, {
    from: (state): State => ({
      ...state,
      phase: startPhase('PLAY', ['ana']),
      hands: { ana: ['2H'], boris: ['3H'], ceca: ['4H'], dejan: ['QS'] },
      heartsBroken: true,
      trick: [],
    }),
  })
    .play({ type: 'PLAY_CARD', card: '2H' })
    .play({ type: 'PLAY_CARD', card: '3H' })
    .play({ type: 'PLAY_CARD', card: '4H' });

  it('stays visible after the new deal, and is animated', () => {
    const previous = show(inputFor(deal, 'dejan'));
    deal.play({ type: 'PLAY_CARD', card: 'QS' });
    const input = inputFor(deal, 'dejan');
    const next = show(input);
    expect(findNode(next, 'last-4H')).toMatchObject({ outline: { color: '#f7c948' } });
    expect(findNode(next, 'last-round')).toMatchObject({
      text: 'Last round: Ana 0, Boris 0, Ceca 16, Dejan 0',
    });
    const effect = adapter.mapEvents?.(deal.events, { previous, next, input });
    const effects: readonly PresentationEffect[] = effect
      ? scheduleEffects(effect).effects.map((scheduled) => scheduled.effect)
      : [];
    expect(effects.slice(0, 2)).toEqual([
      { kind: 'move', nodeId: 'last-QS', from: 'card-1-QS' },
      { kind: 'highlight', nodeId: 'last-4H', duration: 900 },
    ]);
    expect(effects.slice(2).map(({ kind }) => kind)).toEqual(Array(13).fill('fade'));
  });
});

describe('a phone', () => {
  it('shows a strip of every card that is wide enough for a finger', () => {
    const model = show(inputFor(start(), 'ana', { screen: PHONE }));
    const places = layoutScreen(model.screen, PHONE, ({ text }) => ({
      width: text.length * 10,
      height: 30,
    }));
    const cards = [...places].filter(([id]) => id.startsWith('card-')).map(([, place]) => place);
    expect(cards).toHaveLength(13);
    for (const [index, card] of cards.entries()) {
      const next = cards[index + 1];
      const visibleWidth = next?.y === card.y ? next.x - card.x : card.width;
      expect(visibleWidth).toBeGreaterThanOrEqual(44);
      expect(card.x).toBeGreaterThanOrEqual(0);
      expect(card.x + card.width).toBeLessThanOrEqual(PHONE.width);
    }
  });
});

describe('the hearts adapter', () => {
  it('is enough to play complete matches, and shows no hidden card', () => {
    checkPresentation(game, adapter, {
      matches: 4,
      options: { target: 50 },
      secrets: getHiddenCards,
    });
  }, 60_000);
});
