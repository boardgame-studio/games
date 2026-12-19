import type { PlayerId } from '@boardgame-studio/sdk';
import game, { type Command, type Event, type View } from 'tablic/rules';
import type { PlayingCard } from '@boardgame-studio/plugin-playing-cards/core';
import { getCardName } from '@boardgame-studio/plugin-playing-cards/dom';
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

const NAMES = { ana: 'Ana', boris: 'Boris', ceca: 'Ceca', dejan: 'Dejan' };
const ASSETS = {
  'playing-cards:card-back': `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 5 7"/>')}`,
};

const newMatch = (players = ['ana', 'boris'], target = 101) =>
  createTestMatch(game, { players, seed: 'dom', options: { target } });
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

const card = (name: string) =>
  page.getByRole('group', { name: 'Your hand' }).getByRole('button', { name, exact: true });

describe('the DOM renderer of Tablić', () => {
  it('passes the checks of the protocol', async () => {
    const match = newMatch();
    await checkRenderer(renderer, [updateOf(match, 'ana'), updateOf(match, 'boris')], {
      assets: ASSETS,
      animationSpeed: 1000,
    });
  });

  it('plays a card by a double tap', async () => {
    const match = newMatch();
    const playerId = active(match);
    const harness = await start(match, playerId);
    await expect.element(page.getByText(/^Your turn/)).toBeInTheDocument();
    const played = firstCard(match, playerId);
    const sent = harness.nextCommand();
    await card(getCardName(played)).dblClick();
    expect(await sent).toEqual({ type: 'PLAY_CARD', card: played });
  });

  it('plays a card by dragging it to the table', async () => {
    const match = newMatch();
    const playerId = active(match);
    const harness = await start(match, playerId);
    const played = firstCard(match, playerId);
    const sent = harness.nextCommand();
    await card(getCardName(played)).dropTo(page.getByRole('group', { name: 'Table' }));
    expect(await sent).toEqual({ type: 'PLAY_CARD', card: played });
  });

  it('plays a card with the keys: Enter on the card, and Enter on the table', async () => {
    const match = newMatch();
    const playerId = active(match);
    const harness = await start(match, playerId);
    const played = firstCard(match, playerId);
    card(getCardName(played)).element().focus();
    await userEvent.keyboard('{Enter}');
    harness.element.querySelector<HTMLElement>('.tb-open')?.focus();
    const sent = harness.nextCommand();
    await userEvent.keyboard('{Enter}');
    expect(await sent).toEqual({ type: 'PLAY_CARD', card: played });
  });

  it('sends nothing when it is not the turn of the player', async () => {
    const match = newMatch();
    const other = match.session.activePlayers.includes('ana') ? 'boris' : 'ana';
    const harness = await start(match, other);
    await card(getCardName(firstCard(match, other))).dblClick({ force: true });
    expect(harness.commands).toEqual([]);
  });

  it('lists each set that the played card can take, and takes the chosen one', async () => {
    const match = newMatch();
    const playerId = playUntilChoosing(match);
    const harness = await start(match, playerId);
    const sets = match.session
      .getAvailableActions(playerId)
      .flatMap((action) => (action.type === 'TAKE' ? [action] : []));
    const [first] = sets;
    if (!first) throw new Error('No set');
    await expect.element(page.getByText(/^Take cards that add up to/)).toBeInTheDocument();
    const buttons = page.getByRole('group', { name: 'Sets to take' }).getByRole('button');
    expect(buttons.elements()).toHaveLength(sets.length + 1);
    const sent = harness.nextCommand();
    await page
      .getByRole('button', { name: `Take ${first.cards.map(getCardName).join(', ')}`, exact: true })
      .click();
    expect(await sent).toEqual(first);
  });

  it('takes nothing with its own button', async () => {
    const match = newMatch();
    const playerId = playUntilChoosing(match);
    const harness = await start(match, playerId);
    const sent = harness.nextCommand();
    await page.getByRole('button', { name: 'Take nothing' }).click();
    expect(await sent).toEqual({ type: 'FINISH' });
  });

  it('shows partners and team scores with four players', async () => {
    const match = newMatch(['ana', 'boris', 'ceca', 'dejan']);
    const harness = await start(match, 'ana');
    await expect.element(page.getByText('Ceca (partner)')).toBeInTheDocument();
    await expect
      .element(page.getByRole('cell', { name: 'Ana (you) and Ceca' }))
      .toBeInTheDocument();
    expect(harness.element.querySelectorAll('.tb-seat')).toHaveLength(3);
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
    expect(harness.element.querySelector('.tb-status')?.textContent).toMatch(/win|draw/i);
    expect(harness.errors).toEqual([]);
  });
});
