import { findNode, listOfferedIntents } from '@boardgame-studio/scene-contract';
import { buildModel } from '@boardgame-studio/scene-sdk';
import { checkPresentation, createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it } from 'vitest';
import adapter, { type Marked } from '../src/index.js';
import game, { type State } from 'gem-rivals/rules';
import { getHiddenCards } from '../../../core/test/privacy.js';
import { boardOf, tokensOf } from '../../../core/test/helpers.js';

const NOTHING: Marked = { spaces: [], gold: null, card: null, deck: null };

function start(change: Partial<State> = {}) {
  return createTestMatch(game, {
    players: ['ana', 'boris'],
    from: (state): State => ({ ...state, current: 'ana', ...change }),
  });
}

function show(match: ReturnType<typeof start>, interaction = NOTHING, playerId = 'ana') {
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
const offered = (shown: ReturnType<typeof show>) =>
  listOfferedIntents(shown.model).map(({ nodeId }) => nodeId);

describe('the picture', () => {
  it('marks tokens in a line, and takes them with a button', () => {
    const match = start({
      board: boardOf('rgu.. ..... ..... ..... .....'),
      pyramid: { 1: [], 2: [], 3: [] },
    });
    const first = show(match);
    expect(offered(first)).toEqual(['token-0', 'token-1', 'token-2']);
    const marked = adapter.mapIntent({ type: 'select', nodeId: 'token-1' }, first.input);
    expect(marked).toEqual({ interaction: { ...NOTHING, spaces: [1] } });
    const two = show(match, { ...NOTHING, spaces: [0, 1] });
    expect(findNode(two.model, 'take')).toMatchObject({ text: 'Take 2 tokens' });
    expect(adapter.mapIntent({ type: 'activate', nodeId: 'take' }, two.input)).toEqual({
      command: { type: 'TAKE', spaces: [0, 1] },
    });
    expect(offered(show(match, NOTHING, 'boris'))).toEqual([]);
  });

  it('buys a selected card', () => {
    const match = start({
      pyramid: { 1: ['L1-15'], 2: [], 3: [] },
      seats: {
        ana: { tokens: tokensOf({ red: 3 }), cards: [], reserved: [], royals: [], privileges: 0 },
        boris: { tokens: tokensOf(), cards: [], reserved: [], royals: [], privileges: 1 },
      },
    });
    expect(offered(show(match))).toContain('card-L1-15');
    const selected = show(match, { ...NOTHING, card: 'L1-15' });
    expect(adapter.mapIntent({ type: 'activate', nodeId: 'buy' }, selected.input)).toEqual({
      command: { type: 'BUY', card: 'L1-15' },
    });
  });

  it('shows the cards that the other player reserved from a deck only as backs', () => {
    const match = start({
      seats: {
        ana: { tokens: tokensOf(), cards: [], reserved: [], royals: [], privileges: 0 },
        boris: {
          tokens: tokensOf({ gold: 1 }),
          cards: [],
          reserved: [{ id: 'L2-07', isPublic: false }],
          royals: [],
          privileges: 1,
        },
      },
    });
    const { model } = show(match);
    expect(findNode(model, 'p1-hidden-0')).toMatchObject({
      face: null,
      back: { asset: 'backs/2' },
    });
    expect(findNode(model, 'card-L2-07')).toBeNull();
  });

  it('is enough to play complete matches, and shows no secrets', { timeout: 120_000 }, () => {
    checkPresentation(game, adapter, { matches: 2, secrets: getHiddenCards });
  });
});
