import type { PlayerId } from '@boardgame-studio/sdk';
import game, { type Command, type Event, type View } from 'hearts/rules';
import {
  checkRenderer,
  startRenderer,
  type RendererHarness,
  type UpdateInput,
} from '@boardgame-studio/renderer-testkit';
import { createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it, onTestFinished } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import renderer from '../../src/index.js';

type Harness = RendererHarness<View, Command, Event>;

const PLAYERS = ['ana', 'boris', 'ceca', 'dejan'];
const NAMES = { ana: 'Ana', boris: 'Boris', ceca: 'Ceca', dejan: 'Dejan' };
const ASSETS = {
  'playing-cards:card-back': `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 5 7"/>')}`,
};

const newMatch = (target = 100) =>
  createTestMatch(game, { players: PLAYERS, seed: 'pixi', options: { target } });
type Match = ReturnType<typeof newMatch>;

function updateOf(
  match: Match,
  playerId: PlayerId,
  events: readonly Event[] = [],
): UpdateInput<View, Command, Event> {
  return {
    playerId,
    view: match.view(playerId),
    actions: match.session.getAvailableActions(playerId),
    activePlayers: match.session.activePlayers,
    result: match.session.result,
    names: NAMES,
    events,
  };
}

async function start(match: Match, playerId: PlayerId = 'ana'): Promise<Harness> {
  const harness = await startRenderer(renderer, {
    label: 'Hearts',
    assets: ASSETS,
    animationSpeed: 1000,
  });
  onTestFinished(() => harness.stop());
  await harness.update(updateOf(match, playerId));
  return harness;
}

/** Each player passes their first three cards, so that the round can start. */
function passAll(match: Match): void {
  for (const playerId of PLAYERS) {
    const [command] = match.session.getAvailableActions(playerId);
    if (command) match.send(playerId, command);
  }
}

/** The invisible button over a card of the hand. */
const card = (name: string) => page.getByRole('button', { name, exact: true });
/** A tap where the thing is drawn: it goes through the invisible button to the canvas. */
const tap = (name: string) => card(name).click({ force: true });
const status = (name: RegExp) => page.getByRole('img', { name });
const handNames = () =>
  [...document.querySelectorAll<HTMLElement>('[data-id^="card-"]')].map(
    (element) => element.getAttribute('aria-label') ?? '',
  );

describe('the Pixi renderer of Hearts', () => {
  it('passes the checks of the protocol', async () => {
    const match = newMatch();
    await checkRenderer(renderer, [updateOf(match, 'ana'), updateOf(match, 'boris')], {
      assets: ASSETS,
      animationSpeed: 1000,
    });
  });

  it('marks three cards with taps, and passes them with the button', async () => {
    const match = newMatch();
    const harness = await start(match);
    const hand = match.view('ana').hands.ana?.cards ?? [];
    const button = page.getByRole('button', { name: /^Pass 3 cards to/ });
    await expect.element(button).toHaveAttribute('aria-disabled', 'true');
    const names = handNames();
    for (const name of names.slice(0, 3)) await tap(name);
    await expect.element(card(names[0] ?? '')).toHaveAttribute('aria-pressed', 'true');
    // A fourth card is not marked.
    await tap(names[3] ?? '');
    await expect.element(card(names[3] ?? '')).toHaveAttribute('aria-pressed', 'false');
    // A second tap takes the mark away.
    await tap(names[2] ?? '');
    await tap(names[3] ?? '');
    const sent = harness.nextCommand();
    await button.click({ force: true });
    expect(await sent).toEqual({
      type: 'PASS_CARDS',
      cards: [hand[0], hand[1], hand[3]],
    });
  });

  it('plays a card with a tap', async () => {
    const match = newMatch();
    passAll(match);
    const [first] = match.session.activePlayers;
    const harness = await start(match, first);
    await expect.element(status(/^Your turn/)).toBeInTheDocument();
    const sent = harness.nextCommand();
    await tap('2 of clubs');
    expect(await sent).toEqual({ type: 'PLAY_CARD', card: '2C' });
  });

  it('plays a card by dragging it to the table', async () => {
    const match = newMatch();
    passAll(match);
    const [first] = match.session.activePlayers;
    const harness = await start(match, first);
    const sent = harness.nextCommand();
    // The buttons are invisible, so Playwright must be told to drag where they are.
    await userEvent.dragAndDrop(card('2 of clubs'), page.getByRole('img', { name: /^Table/ }), {
      force: true,
    });
    expect(await sent).toEqual({ type: 'PLAY_CARD', card: '2C' });
  });

  it('plays a card with the keys: the arrows along the hand, and Enter', async () => {
    const match = newMatch();
    passAll(match);
    const [first] = match.session.activePlayers;
    const harness = await start(match, first);
    const names = handNames();
    card(names[1] ?? '')
      .element()
      .focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(card(names[0] ?? '')).toHaveFocus();
    card('2 of clubs').element().focus();
    const sent = harness.nextCommand();
    await userEvent.keyboard('{Enter}');
    expect(await sent).toEqual({ type: 'PLAY_CARD', card: '2C' });
  });

  it('sends nothing for a card that cannot be played', async () => {
    const match = newMatch();
    passAll(match);
    const [first = 'ana'] = match.session.activePlayers;
    const harness = await start(match, first);
    const other = handNames().find((name) => name !== '2 of clubs') ?? '';
    await expect.element(card(other)).toHaveAttribute('aria-disabled', 'true');
    await tap(other);
    expect(harness.commands).toEqual([]);
  });

  it('shows the played cards, takes the trick, and keeps the scores next to the players', async () => {
    const match = newMatch();
    passAll(match);
    const harness = await start(match, 'ana');
    for (let turn = 0; turn < 3; turn++) {
      const [playerId = 'ana'] = match.session.activePlayers;
      const [command] = match.session.getAvailableActions(playerId);
      if (command) match.send(playerId, command);
    }
    await harness.update(updateOf(match, 'ana'));
    await expect
      .element(page.getByRole('img', { name: /^Table: .+ played the 2 of clubs/ }))
      .toBeInTheDocument();
    const [playerId = 'ana'] = match.session.activePlayers;
    const [command] = match.session.getAvailableActions(playerId);
    if (command) match.send(playerId, command);
    await harness.update(
      updateOf(match, 'ana', match.session.getPlayerEvents(match.events, 'ana').slice(-2)),
    );
    await expect
      .element(page.getByRole('img', { name: 'Table: no cards yet' }))
      .toBeInTheDocument();
    await expect
      .element(
        page.getByRole('img', {
          name: /^Boris(, playing)?: 12 cards, \d+ points? this round, 0 in all$/,
        }),
      )
      .toBeInTheDocument();
    expect(match.view('ana').lastTrick?.cards).toHaveLength(4);
  });

  it('plays a whole match of four players, and shows the result', { timeout: 60_000 }, async () => {
    const match = newMatch(20);
    const harness = await start(match);
    for (let turn = 0; turn < 2000 && match.session.result === null; turn++) {
      const [playerId = 'ana'] = match.session.activePlayers;
      const [command] = match.session.getAvailableActions(playerId);
      if (!command) break;
      match.send(playerId, command);
    }
    expect(match.session.result).not.toBeNull();
    await harness.update(updateOf(match, 'ana'));
    await expect.element(status(/win/)).toBeInTheDocument();
    expect(harness.errors).toEqual([]);
  });
});
