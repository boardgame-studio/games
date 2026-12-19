import { findNode, listOfferedIntents } from '@boardgame-studio/presentation-contract';
import { buildModel } from '@boardgame-studio/presentation-sdk';
import { checkPresentation } from '@boardgame-studio/testkit';
import { describe, expect, it } from 'vitest';
import adapter, { describeEvent, NOTHING, type Marked } from '../src/presentation/index.js';
import game from '../src/rules/index.js';
import { getHiddenCards, startWith } from './helpers.js';

type Match = ReturnType<typeof startWith>;

function show(match: Match, interaction: Marked = NOTHING, playerId = 'ana') {
  const input = {
    playerId,
    view: match.view(playerId),
    actions: match.session.getAvailableActions(playerId),
    interaction,
    pendingCommand: null,
    activePlayers: match.session.activePlayers,
    result: match.session.result,
    names: { ana: 'Ana', boris: 'Boris' },
    screen: { width: 1280, height: 800 },
  };
  return { input, model: buildModel(adapter, input, 0) };
}
const offered = (shown: ReturnType<typeof show>) => [
  ...new Set(listOfferedIntents(shown.model).map(({ nodeId }) => nodeId)),
];

describe('the picture', () => {
  it('plays a chosen card face up to a lit front', () => {
    const match = startWith({ hands: { ana: ['sky-6', 'sea-5'], boris: ['ground-6'] } });
    const first = show(match);
    expect(offered(first)).toEqual(['hand-sky-6', 'hand-sea-5', 'withdraw', 'results']);
    const chosen = adapter.mapIntent({ type: 'select', nodeId: 'hand-sky-6' }, first.input);
    expect(chosen).toEqual({ interaction: { ...NOTHING, card: 'sky-6' } });
    const lit = show(match, { ...NOTHING, card: 'sky-6' });
    expect(offered(lit)).toContain('front-0');
    expect(offered(lit)).not.toContain('front-1');
    expect(adapter.mapIntent({ type: 'activate', nodeId: 'front-0' }, lit.input)).toEqual({
      command: { type: 'DEPLOY', card: 'sky-6', front: 0 },
    });
    const down = show(match, { ...NOTHING, card: 'sky-6', faceDown: true });
    expect(adapter.mapIntent({ type: 'activate', nodeId: 'front-2' }, down.input)).toEqual({
      command: { type: 'IMPROVISE', card: 'sky-6', front: 2 },
    });
  });

  it('asks before a withdrawal, and says what it costs', () => {
    const match = startWith({ hands: { ana: ['sky-6', 'sea-5'], boris: ['ground-6'] } });
    const asked = show(match, { ...NOTHING, panel: 'withdraw' });
    expect(findNode(asked.model, 'withdraw-text')).toMatchObject({
      text: expect.stringContaining('Boris gets 3 points') as string,
    });
    expect(
      adapter.mapIntent({ type: 'activate', nodeId: 'confirm-withdraw' }, asked.input),
    ).toEqual({
      command: { type: 'WITHDRAW' },
    });
  });

  it('shows the results of the battles in a drawer', () => {
    const match = startWith({ hands: { ana: ['sky-6'], boris: ['ground-6'] } });
    match.send('ana', { type: 'WITHDRAW' });
    const shown = show(match, { ...NOTHING, panel: 'results' });
    expect(shown.model.screen.overlays?.[0]).toMatchObject({ id: 'results-panel' });
    expect(adapter.mapIntent({ type: 'dismiss', nodeId: 'results-panel' }, shown.input)).toEqual({
      interaction: NOTHING,
    });
  });

  it('flips a card with a click during an ability', () => {
    const match = startWith({
      boris: [[], ['~ground-6'], []],
      hands: { ana: ['sky-3', 'sky-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'sky-3', front: 0 });
    const shown = show(match);
    expect(findNode(shown.model, 'status')).toMatchObject({
      text: 'Flip an uncovered card next to Sky',
    });
    expect(adapter.mapIntent({ type: 'activate', nodeId: 'card-1' }, shown.input)).toEqual({
      command: { type: 'FLIP', uid: 1 },
    });
  });

  it('names a card in a dialog', () => {
    const match = startWith({
      order: ['council', 'market', 'shadows'],
      hands: { ana: ['shadows-4', 'shadows-6'], boris: ['market-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'shadows-4', front: 2 });
    const shown = show(match);
    expect(shown.model.screen.overlays?.[0]).toMatchObject({ id: 'disarm-dialog' });
    expect(adapter.mapIntent({ type: 'activate', nodeId: 'name-market6' }, shown.input)).toEqual({
      command: { type: 'NAME', card: 'market-6' },
    });
  });

  it('writes the log of moves without secrets', () => {
    const match = startWith({ hands: { ana: ['sky-6', 'sea-5'], boris: ['ground-6'] } });
    match.send('ana', { type: 'IMPROVISE', card: 'sky-6', front: 1 });
    const names = { names: { ana: 'Ana', boris: 'Boris' } };
    const [played] = match.events;
    if (!played) throw new Error('The card was not played.');
    expect(describeEvent(played, names)).toBe('Ana played Squadron (Sky 6) face down in Ground');
    const seen = game.getPlayerEvent(played, 'boris');
    expect(seen && describeEvent(seen, names)).toBe('Ana played a card face down in Ground');
  });

  it('is enough to play complete matches, and shows no secrets', { timeout: 120_000 }, () => {
    checkPresentation(game, adapter, { matches: 3, secrets: getHiddenCards });
    checkPresentation(game, adapter, {
      matches: 2,
      options: { mode: 'epic' },
      secrets: getHiddenCards,
    });
  });
});
