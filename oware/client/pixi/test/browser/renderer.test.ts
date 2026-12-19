import type { PlayerId } from '@boardgame-studio/sdk';
import game, { type Command, type Event, type View } from 'oware/rules';
import {
  checkRenderer,
  startRenderer,
  type HarnessOptions,
  type RendererHarness,
  type UpdateInput,
} from '@boardgame-studio/renderer-testkit';
import { createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it, onTestFinished } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import renderer from '../../src/index.js';

type Harness = RendererHarness<View, Command, Event>;

const plural = (count: number) => `${String(count)} seed${count === 1 ? '' : 's'}`;

const NAMES = { ana: 'Ana', boris: 'Boris' };

const newMatch = () => createTestMatch(game, { players: ['ana', 'boris'], seed: 'pixi' });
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

async function start(
  match: Match,
  playerId: PlayerId = 'ana',
  options: HarnessOptions = {},
): Promise<Harness> {
  const harness = await startRenderer(renderer, {
    label: 'Oware',
    animationSpeed: 1000,
    ...options,
  });
  onTestFinished(() => harness.stop());
  await harness.update(updateOf(match, playerId));
  return harness;
}

/** The invisible button over a house on the canvas. */
const house = (name: string) => page.getByRole('button', { name, exact: true });
/** A tap where the house is drawn: it goes through the invisible button to the canvas. */
const tap = (name: string) => house(name).click({ force: true });
const status = (name: string | RegExp) => page.getByRole('img', { name });

describe('the Pixi renderer of Oware', () => {
  it('passes the checks of the protocol', async () => {
    const match = newMatch();
    await checkRenderer(renderer, [updateOf(match, 'ana'), updateOf(match, 'boris')], {
      animationSpeed: 1000,
    });
  });

  it('puts the own houses near, from left to right, and the houses of the other player far', async () => {
    await start(newMatch(), 'boris');
    const order = [...document.querySelectorAll<HTMLElement>('[data-id^="house-"]')].map(
      ({ dataset }) => Number(dataset.id?.slice(6)),
    );
    expect(order).toEqual([5, 4, 3, 2, 1, 0, 6, 7, 8, 9, 10, 11]);
    await expect.element(status('Ana plays.')).toBeInTheDocument();
    await expect
      .element(page.getByRole('img', { name: 'Your store: 0 seeds' }))
      .toBeInTheDocument();
  });

  it('sows a house with a click, and shows the seeds after the move', async () => {
    const match = newMatch();
    const harness = await start(match);
    await expect.element(status('Your turn.')).toBeInTheDocument();
    const sent = harness.nextCommand();
    await tap('Your house 3, 4 seeds');
    expect(await sent).toEqual({ type: 'SOW', house: 2 });
    match.send('ana', { type: 'SOW', house: 2 });
    await harness.update(
      updateOf(match, 'ana', match.session.getPlayerEvents(match.events, 'ana')),
    );
    await expect.element(house('Your house 3, 0 seeds')).toBeInTheDocument();
    await expect.element(house('Your house 4, 5 seeds')).toBeInTheDocument();
    await expect.element(house('House of Boris, 1, 5 seeds')).toBeInTheDocument();
    await expect.element(status('Boris plays.')).toBeInTheDocument();
  });

  it('moves one seed at a time, and reports the update as shown at the end', async () => {
    const match = newMatch();
    const harness = await start(match, 'ana', { animationSpeed: 4 });
    match.send('ana', { type: 'SOW', house: 0 });
    const shown = harness.update(
      updateOf(match, 'ana', match.session.getPlayerEvents(match.events, 'ana')),
    );
    // The first seed reaches house 2 after one step of 40 ms.
    await expect.element(house('Your house 2, 5 seeds')).toBeInTheDocument();
    await expect.element(house('Your house 5, 4 seeds')).toBeInTheDocument();
    await shown;
    await expect.element(house('Your house 5, 5 seeds')).toBeInTheDocument();
    expect(harness.shown.at(-1)).toBe(1);
  });

  it('moves along the houses with the arrow keys, and sows with Enter', async () => {
    const match = newMatch();
    const harness = await start(match);
    house('Your house 1, 4 seeds').element().focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    await expect.element(house('Your house 3, 4 seeds')).toHaveFocus();
    const sent = harness.nextCommand();
    await userEvent.keyboard('{Enter}');
    expect(await sent).toEqual({ type: 'SOW', house: 2 });
  });

  it('sends nothing for the houses of the opponent', async () => {
    const harness = await start(newMatch());
    await tap('House of Boris, 1, 4 seeds');
    expect(harness.commands).toEqual([]);
  });

  it('sows the seeds of a house that are dragged and let go anywhere', async () => {
    const harness = await start(newMatch());
    const sent = harness.nextCommand();
    // The buttons are invisible, so Playwright must be told to drag where they are.
    await userEvent.dragAndDrop(house('Your house 4, 4 seeds'), status('Your turn.'), {
      force: true,
    });
    expect(await sent).toEqual({ type: 'SOW', house: 3 });
  });

  it('shows the captures in the store, and the result', async () => {
    const match = newMatch();
    const harness = await start(match);
    for (let turn = 0; turn < 400 && match.session.result === null; turn++) {
      const [playerId = 'ana'] = match.session.activePlayers;
      const [command] = match.session.getAvailableActions(playerId);
      if (!command) break;
      match.send(playerId, command);
    }
    await harness.update(updateOf(match, 'ana'));
    const captured = match.view('ana').captured;
    expect(match.session.result).not.toBeNull();
    await expect
      .element(page.getByRole('img', { name: `Your store: ${plural(captured.ana ?? 0)}` }))
      .toBeInTheDocument();
    await expect.element(status(/wins\.|You win!|A draw\./)).toBeInTheDocument();
  });
});
