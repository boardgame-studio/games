import type { PlayerId } from '@boardgame-studio/sdk';
import game, { getValue, type Command, type Event, type View } from 'tablic/rules';
import type { PlayingCard } from '@boardgame-studio/plugin-playing-cards/core';
import { getCardName } from '@boardgame-studio/plugin-playing-cards/pixi';
import {
  checkRenderer,
  startRenderer,
  type RendererHarness,
  type UpdateInput,
} from '@boardgame-studio/renderer-testkit';
import { createTestMatch } from '@boardgame-studio/core-testkit';
import { createSoundControl, type BrowserHost } from '@boardgame-studio/renderer-protocol';
import { describe, expect, it, onTestFinished } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import renderer from '../../src/index.js';
import { createTable } from '../../src/table.js';
import { previewSets } from '../../src/sets.js';

type Harness = RendererHarness<View, Command, Event>;

const NAMES = { ana: 'Ana', boris: 'Boris', ceca: 'Ceca', dejan: 'Dejan' };
const ASSETS = {
  'playing-cards:card-back': `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 5 7"/>')}`,
};

const newMatch = (players = ['ana', 'boris'], target = 101) =>
  createTestMatch(game, { players, seed: 'pixi', options: { target } });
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

async function start(match: Match, playerId: PlayerId): Promise<Harness> {
  const harness = await startRenderer(renderer, {
    label: 'Tablić',
    assets: ASSETS,
    animationSpeed: 1000,
  });
  onTestFinished(() => harness.stop());
  await harness.update(updateOf(match, playerId));
  return harness;
}

const active = (match: Match): PlayerId => match.session.activePlayers[0] ?? '';

/** The first card in the hand of a player. */
function firstCard(match: Match, playerId: PlayerId): PlayingCard {
  const [card] = match.view(playerId).hands[playerId]?.cards ?? [];
  if (!card) throw new Error(`${playerId} has no cards`);
  return card;
}

/** Plays first cards until a played card can take a set. Returns the player who chooses. */
function playUntilChoosing(match: Match): PlayerId {
  for (let turn = 0; turn < 200; turn++) {
    const playerId = active(match);
    const actions = match.session.getAvailableActions(playerId);
    if (actions.some(({ type }) => type === 'TAKE')) return playerId;
    const [command] = actions;
    if (!command) break;
    match.send(playerId, command);
  }
  throw new Error('No card could take a set');
}

/** Plays first cards until the active player holds a card that takes a set. */
function playUntilCanTake(match: Match): {
  playerId: PlayerId;
  card: PlayingCard;
  set: PlayingCard[];
} {
  for (let turn = 0; turn < 200; turn++) {
    const playerId = active(match);
    const view = match.view(playerId);
    for (const card of view.hands[playerId]?.cards ?? []) {
      const [set] = previewSets(view.table, card);
      if (
        set &&
        match.session.getAvailableActions(playerId).some(({ type }) => type === 'PLAY_CARD')
      ) {
        return { playerId, card, set };
      }
    }
    const actions = match.session.getAvailableActions(playerId);
    const command = actions.find(({ type }) => type === 'FINISH') ?? actions[0];
    if (!command) break;
    match.send(playerId, command);
  }
  throw new Error('No card could take a set');
}

/** The invisible button over a card of the hand, or of the table. */
const card = (name: string) => page.getByRole('button', { name, exact: true });
const open = (name: string) => card(`${name}, on the table`);
/** A tap where the thing is drawn: it goes through the invisible button to the canvas. */
const tap = (name: string) => card(name).click({ force: true });
const status = (name: RegExp) => page.getByRole('img', { name });

describe('the Pixi renderer of Tablić', () => {
  it('passes the checks of the protocol', async () => {
    const match = newMatch();
    await checkRenderer(renderer, [updateOf(match, 'ana'), updateOf(match, 'boris')], {
      assets: ASSETS,
      animationSpeed: 1000,
    });
  });

  it('plays a card with a tap', async () => {
    const match = newMatch();
    const playerId = active(match);
    const harness = await start(match, playerId);
    await expect.element(status(/^Your turn/)).toBeInTheDocument();
    const played = firstCard(match, playerId);
    const sent = harness.nextCommand();
    await tap(getCardName(played));
    expect(await sent).toEqual({ type: 'PLAY_CARD', card: played });
  });

  it('plays a card by dragging it onto the table', async () => {
    const match = newMatch();
    const playerId = active(match);
    const harness = await start(match, playerId);
    const played = firstCard(match, playerId);
    const [target] = match.view(playerId).table;
    if (!target) throw new Error('The table is empty');
    const sent = harness.nextCommand();
    // The buttons are invisible, so Playwright must be told to drag where they are.
    await userEvent.dragAndDrop(card(getCardName(played)), open(getCardName(target)), {
      force: true,
    });
    expect(await sent).toEqual({ type: 'PLAY_CARD', card: played });
  });

  it('plays a card with the keys: the arrows along the hand, and Enter', async () => {
    const match = newMatch();
    const playerId = active(match);
    const harness = await start(match, playerId);
    const hand = [...(match.view(playerId).hands[playerId]?.cards ?? [])].sort(
      (a, b) => getValue(a) - getValue(b) || (a < b ? -1 : 1),
    );
    card(getCardName(hand[1] ?? '2C'))
      .element()
      .focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(card(getCardName(hand[0] ?? '2C'))).toHaveFocus();
    const sent = harness.nextCommand();
    await userEvent.keyboard('{Enter}');
    expect(await sent).toEqual({ type: 'PLAY_CARD', card: hand[0] });
  });

  it('sends nothing when it is not the turn of the player', async () => {
    const match = newMatch();
    const other = match.session.activePlayers.includes('ana') ? 'boris' : 'ana';
    const harness = await start(match, other);
    await tap(getCardName(firstCard(match, other)));
    expect(harness.commands).toEqual([]);
  });

  it('takes the chosen cards with the played card, by itself', async () => {
    const match = newMatch();
    const { playerId, card: played, set } = playUntilCanTake(match);
    const harness = await start(match, playerId);
    for (const taken of set) await open(getCardName(taken)).click({ force: true });
    await expect.element(open(getCardName(set[0] ?? '2C'))).toHaveAttribute('aria-pressed', 'true');
    await expect.element(status(/^Now play a card/)).toBeInTheDocument();
    const playing = harness.nextCommand();
    await tap(getCardName(played));
    expect(await playing).toEqual({ type: 'PLAY_CARD', card: played });
    match.send(playerId, { type: 'PLAY_CARD', card: played });
    const taking = harness.nextCommand();
    await harness.update(updateOf(match, playerId));
    expect(await taking).toEqual({ type: 'TAKE', cards: [...set].sort() });
  });

  it('takes a set with taps on its cards, after the card is played', async () => {
    const match = newMatch();
    const playerId = playUntilChoosing(match);
    const harness = await start(match, playerId);
    const [first] = match.session
      .getAvailableActions(playerId)
      .flatMap((action) => (action.type === 'TAKE' ? [action] : []));
    if (!first) throw new Error('No set');
    await expect.element(status(/^Take cards that add up to/)).toBeInTheDocument();
    const sent = harness.nextCommand();
    for (const taken of first.cards) {
      if (harness.commands.length > 0) break;
      await open(getCardName(taken)).click({ force: true });
    }
    expect(await sent).toEqual(first);
  });

  it('takes nothing with its own button', async () => {
    const match = newMatch();
    const playerId = playUntilChoosing(match);
    const harness = await start(match, playerId);
    const sent = harness.nextCommand();
    await page.getByRole('button', { name: 'Take nothing' }).click({ force: true });
    expect(await sent).toEqual({ type: 'FINISH' });
  });

  it('goes on when the answer to a command comes while it is sent', async () => {
    const match = newMatch();
    const playerId = playUntilChoosing(match);
    const element = document.createElement('div');
    element.style.cssText = 'position: fixed; inset: 0';
    document.body.append(element);
    const host: BrowserHost = {
      element,
      label: 'Tablić',
      assets: ASSETS,
      sound: createSoundControl().sound,
      getAnimationSpeed: () => 2,
      reportNotice: () => undefined,
      reportError: () => undefined,
    };
    let revision = 0;
    const next = (events: readonly Event[] = []) => {
      revision += 1;
      return {
        type: 'update' as const,
        revision,
        playerId,
        view: match.view(playerId),
        actions: match.session.getAvailableActions(playerId),
        activePlayers: match.session.activePlayers,
        result: match.session.result,
        names: NAMES,
        remainingMs: null,
        commandId: null,
        events,
      };
    };
    let answer: Promise<number | null> | null = null;
    const table = await createTable(host, (command) => {
      match.send(playerId, command);
      // As the Studio does it: at once, not after a way through a network.
      answer = table.receive(next(match.session.getPlayerEvents(match.events, playerId)));
    });
    onTestFinished(() => {
      table.stop();
      element.remove();
    });
    await table.receive(next());
    const take = match.session.getAvailableActions(playerId).find(({ type }) => type === 'TAKE');
    if (take?.type !== 'TAKE') throw new Error('No card can be taken');
    for (const taken of take.cards) {
      if (answer !== null) break;
      const button = open(getCardName(taken)).element();
      if (button instanceof HTMLElement) button.click();
    }
    // A card that was thrown away too early would stop the animation, and there is no answer then.
    const late = new Promise((resolve) => setTimeout(resolve, 3000, 'too late'));
    expect(await Promise.race([answer, late])).toBe(2);
  });

  it('shows partners and the piles of the teams with four players', async () => {
    const match = newMatch(['ana', 'boris', 'ceca', 'dejan']);
    await start(match, 'ana');
    await expect.element(page.getByRole('img', { name: /^Ceca \(partner\)/ })).toBeInTheDocument();
    await expect
      .element(page.getByRole('img', { name: /^Your team: 0 points/ }))
      .toBeInTheDocument();
    await expect
      .element(page.getByRole('img', { name: /^Boris and Dejan: 0 points/ }))
      .toBeInTheDocument();
    expect(document.querySelectorAll('[data-id^="seat-"]')).toHaveLength(3);
  });

  it('follows a match to its end, and shows the result', { timeout: 60_000 }, async () => {
    const match = newMatch(['ana', 'boris'], 10);
    const harness = await start(match, 'ana');
    for (let turn = 0; turn < 3000 && match.session.result === null; turn++) {
      const playerId = active(match);
      const actions = match.session.getAvailableActions(playerId);
      const command = actions.find(({ type }) => type === 'TAKE') ?? actions[0];
      if (!command) break;
      const before = match.events.length;
      match.send(playerId, command);
      if (turn % 25 === 0) {
        await harness.update(
          updateOf(match, 'ana', match.session.getPlayerEvents(match.events.slice(before), 'ana')),
        );
      }
    }
    expect(match.session.result).not.toBeNull();
    await harness.update(updateOf(match, 'ana'));
    await expect.element(status(/win|draw/i)).toBeInTheDocument();
    expect(harness.errors).toEqual([]);
  });
});
