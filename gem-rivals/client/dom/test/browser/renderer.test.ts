import type { PlayerId } from '@boardgame-studio/sdk';
import { greedy } from 'gem-rivals/agents';
import game, { CARDS, ROYALS, TOKENS, type Command, type Event, type View } from 'gem-rivals/rules';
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

const NAMES = { ana: 'Ana', boris: 'Boris' };

/** An image for each asset, so that no asset is missing. */
const ASSETS: Record<string, string> = Object.fromEntries(
  [
    'board',
    ...TOKENS.map((token) => `tokens/${token}`),
    ...CARDS.map(({ id }) => `cards/${id}`),
    ...ROYALS.map(({ id }) => `royals/${id}`),
    'backs/1',
    'backs/2',
    'backs/3',
  ].map((id) => [
    id,
    `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>')}`,
  ]),
);

const RANDOM = {
  integer: (min: number) => min,
  rollDice: (dice: number) => Array.from({ length: dice }, () => 1),
  shuffle: <Item>(items: readonly Item[]) => [...items],
  pick: <Item>(items: readonly Item[]) => {
    const [first] = items;
    if (first === undefined) throw new Error('Nothing to pick.');
    return first;
  },
  pickWeighted: <Item>(choices: readonly { item: Item }[]) => {
    const [first] = choices;
    if (!first) throw new Error('Nothing to pick.');
    return first.item;
  },
};

const newMatch = (seed = 'dom') => createTestMatch(game, { players: ['ana', 'boris'], seed });
type Match = ReturnType<typeof newMatch>;

/** What the player sees now in a match of the real rules. */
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
    names: NAMES,
    events,
  };
}

async function start(
  match: Match,
  playerId: PlayerId = match.session.activePlayers[0] ?? 'ana',
  animationSpeed = 50,
): Promise<Harness> {
  const harness = await startRenderer(renderer, {
    assets: ASSETS,
    label: 'Gem Rivals',
    animationSpeed,
  });
  onTestFinished(() => harness.stop());
  shown = harness.element;
  await harness.update(updateOf(match, playerId));
  return harness;
}

/** The table that the test looks at. Each test shows one, except the whole match. */
let shown: HTMLElement = document.body;
let marks = 0;
/** A locator for this element, which stays right when its text changes. */
function locate(element: Element) {
  if (!(element instanceof HTMLElement)) throw new Error('Not an HTML element.');
  element.dataset.testid ??= `element-${String(marks++)}`;
  return page.getByTestId(element.dataset.testid);
}
const table = () => locate(shown);
const space = (index: number) =>
  table().getByRole('group', { name: 'Board' }).getByRole('button').nth(index);
const action = (name: string | RegExp) =>
  table().getByRole('group', { name: 'Actions' }).getByRole('button', { name });
const cardButton = (id: string) => {
  const element = shown.querySelector(`[data-key="card-${id}"]`);
  if (!element) throw new Error(`There is no card ${id}.`);
  return locate(element);
};

/** Does a command with the mouse, as a player would. */
async function perform(command: Command): Promise<void> {
  switch (command.type) {
    case 'TAKE':
      for (const index of command.spaces) await space(index).click();
      await action(/^Take \d tokens?$/).click();
      return;
    case 'USE_PRIVILEGE':
      await space(command.space).click();
      await action('Use a privilege').click();
      return;
    case 'TAKE_TOKEN':
      await space(command.space).click();
      return;
    case 'REFILL':
      await action('Refill the board').click();
      return;
    case 'PASS':
      await action('Pass').click();
      return;
    case 'RESERVE':
      await space(command.gold).click();
      await cardButton(command.card).click();
      await action('Reserve with this gold').click();
      return;
    case 'RESERVE_FROM_DECK':
      await space(command.gold).click();
      await table()
        .getByRole('button', { name: new RegExp(`^Deck of level ${String(command.level)}`) })
        .click();
      await action('Reserve with this gold').click();
      return;
    case 'BUY':
      await cardButton(command.card).click();
      await action('Buy').click();
      if (command.color) await action(`Buy as ${command.color}`).click();
      return;
    case 'STEAL':
      await action(new RegExp(`^Take a ${command.token}`)).click();
      return;
    case 'DISCARD':
      await action(new RegExp(`^Return a ${command.token}`)).click();
      return;
    case 'CHOOSE_ROYAL':
      await table().getByRole('group', { name: 'Royal cards' }).getByRole('button').first().click();
      return;
  }
}

describe('the DOM renderer of Gem Rivals', () => {
  it('passes the checks of the protocol', async () => {
    const match = newMatch();
    const updates = [updateOf(match, 'ana'), updateOf(match, 'boris')];
    await checkRenderer(renderer, updates, { assets: ASSETS, animationSpeed: 50 });
  });

  it(
    'plays a whole match with the mouse, against the real rules',
    { timeout: 120_000 },
    async () => {
      const match = newMatch('whole');
      // One renderer for each player, as on two devices.
      const harnesses = { ana: await start(match, 'ana'), boris: await start(match, 'boris') };
      for (const harness of Object.values(harnesses)) harness.element.style.display = 'none';
      for (let turn = 0; turn < 400 && match.session.status === 'active'; turn++) {
        const [playerId = 'ana'] = match.session.activePlayers;
        const harness = playerId === 'ana' ? harnesses.ana : harnesses.boris;
        harnesses.ana.element.style.display = playerId === 'ana' ? '' : 'none';
        harnesses.boris.element.style.display = playerId === 'boris' ? '' : 'none';
        shown = harness.element;
        const actions = match.session.getAvailableActions(playerId);
        const command = greedy.chooseCommand({
          playerId,
          view: match.view(playerId),
          actions,
          random: RANDOM,
        }) as Command;
        const sent = harness.nextCommand();
        await perform(command);
        expect(await sent).toEqual(command);
        match.send(playerId, command);
        for (const [id, other] of Object.entries(harnesses)) {
          await other.update(updateOf(match, id, match.session.getPlayerEvents(match.events, id)));
        }
      }
      expect(match.session.status).toBe('finished');
      expect(harnesses.ana.illegalCommands).toEqual([]);
      expect(harnesses.boris.illegalCommands).toEqual([]);
      harnesses.ana.element.style.display = '';
      await expect.element(page.getByText(/wins with/).first()).toBeInTheDocument();
    },
  );

  it('counts the marked gems, and takes them with a button', async () => {
    const match = newMatch();
    const harness = await start(match);
    const take = harness.last?.actions.find(
      (command): command is Extract<Command, { type: 'TAKE' }> =>
        command.type === 'TAKE' && command.spaces.length === 3,
    );
    if (!take) throw new Error('No line of three.');
    for (const index of take.spaces.slice(0, 2)) await space(index).click();
    await expect.element(page.getByText('2 of 3 chosen')).toBeVisible();
    await expect.element(space(take.spaces[0] ?? 0)).toHaveAttribute('aria-pressed', 'true');
    await space(take.spaces[2] ?? 0).click();
    await action('Take 3 tokens').click();
    expect(harness.commands).toEqual([take]);
  });

  it('buys or reserves a card with the keyboard', async () => {
    const match = newMatch();
    const harness = await start(match);
    const reserve = harness.last?.actions.find((command) => command.type === 'RESERVE');
    if (reserve?.type !== 'RESERVE') throw new Error('No reservation.');
    const card = document.querySelector<HTMLElement>(`[data-key="card-${reserve.card}"]`);
    card?.focus();
    await userEvent.keyboard('{Enter}');
    await expect.element(action('Reserve')).toBeEnabled();
    await expect.element(action('Buy')).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    await expect.element(action('Reserve')).not.toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    document.querySelector<HTMLElement>('[data-key="place-reserve"]')?.focus();
    await userEvent.keyboard('{Enter}');
    expect(harness.commands).toEqual([reserve]);
    expect(harness.illegalCommands).toEqual([]);
  });

  it('reserves the top of a deck that is dragged to the own panel', async () => {
    const match = newMatch();
    const harness = await start(match);
    const deck = page.getByRole('button', { name: /^Deck of level 3/ });
    const zone = document.querySelector<HTMLElement>('[data-place="reserve"]');
    if (!zone) throw new Error('No place for reserved cards.');
    await userEvent.dragAndDrop(deck, locate(zone));
    const [command] = harness.commands;
    expect(command).toMatchObject({ type: 'RESERVE_FROM_DECK', level: 3 });
    expect(harness.illegalCommands).toEqual([]);
  });

  it('shows a refused command, and lets the player choose again', async () => {
    const match = newMatch();
    const harness = await start(match);
    const [first] = harness.last?.actions ?? [];
    if (!first) throw new Error('No actions.');
    harness.refuse(first, { message: 'Not now.' });
    await expect.element(page.getByRole('alert')).toHaveTextContent('Not now.');
    await harness.update(updateOf(match, 'ana'));
    expect(page.getByRole('alert').elements()).toHaveLength(0);
  });

  it('keeps the own panel open on a wide screen, and lets it close on a phone', async () => {
    await page.viewport(1200, 800);
    const match = newMatch();
    const harness = await start(match);
    harness.element.style.width = '100%';
    const own = table().getByText(/\(you\): 0 points/);
    const other = table().getByText(/^(Ana|Boris): 0 points/);
    const ownPanel = harness.element.querySelector<HTMLDetailsElement>('details');
    await expect.poll(() => ownPanel?.classList.contains('is-pinned')).toBe(true);
    await own.click();
    expect(ownPanel?.open).toBe(true);
    await other.click();
    await expect.element(page.getByRole('list', { name: /^Tokens/ }).nth(1)).toBeVisible();

    await page.viewport(400, 800);
    await expect.poll(() => ownPanel?.classList.contains('is-pinned')).toBe(false);
    await own.click();
    await expect.poll(() => ownPanel?.open).toBe(false);
    // On a phone the board comes first, and the cards scroll sideways.
    const board = page.getByRole('group', { name: 'Board' }).element().getBoundingClientRect();
    expect(board.right).toBeLessThanOrEqual(400);
    await page.viewport(1280, 720);
  });

  it('flies the taken gems from the board to the player, one after another', async () => {
    await page.viewport(1200, 800);
    const match = newMatch();
    const [first = 'ana'] = match.session.activePlayers;
    // Slow enough that the gems really fly; at the usual speed of the tests there is no motion.
    const harness = await start(match, first, 4);
    const take = harness.last?.actions.find(
      (command): command is Extract<Command, { type: 'TAKE' }> =>
        command.type === 'TAKE' && command.spaces.length === 3,
    );
    if (!take) throw new Error('No line of three.');
    // Notes each flight as it starts, with where it starts and how long it waits.
    const flights: { left: number; delay: number }[] = [];
    const animate = HTMLElement.prototype.animate;
    HTMLElement.prototype.animate = function (this: HTMLElement, keyframes, options) {
      if (this.classList.contains('gr-flying') && typeof options === 'object') {
        flights.push({ left: parseFloat(this.style.left), delay: Number(options.delay ?? 0) });
      }
      return animate.call(this, keyframes, options);
    };
    onTestFinished(() => {
      HTMLElement.prototype.animate = animate;
    });
    match.send(first, take);
    await harness.update(
      updateOf(match, first, match.session.getPlayerEvents(match.events, first)),
    );
    expect(flights).toHaveLength(3);
    expect(new Set(flights.map(({ delay }) => delay)).size).toBe(3);
    // The motion is over: nothing flies any more, and the gems are in the panel.
    expect(harness.element.querySelector('.gr-fx')).toBeNull();
    await expect.element(page.getByRole('list', { name: 'Tokens, 3 of 10' })).toBeInTheDocument();
  });

  it('shows the bonuses as a chip for each color', async () => {
    const match = newMatch('bonus');
    const harness = await start(match, 'ana');
    // Plays until somebody has bought a card.
    for (let turn = 0; turn < 60; turn++) {
      const [playerId = 'ana'] = match.session.activePlayers;
      const command = greedy.chooseCommand({
        playerId,
        view: match.view(playerId),
        actions: match.session.getAvailableActions(playerId),
        random: RANDOM,
      }) as Command;
      match.send(playerId, command);
      const seats = Object.values(match.view('ana').seats);
      if (seats.some((seat) => Object.values(seat.bonuses).some((bonus) => bonus > 0))) break;
    }
    await harness.update(updateOf(match, 'ana'));
    const chips = [...harness.element.querySelectorAll<HTMLElement>('.gr-chip')];
    expect(chips.length).toBeGreaterThan(0);
    const zone = harness.element.querySelector<HTMLElement>('[data-at^="buy-"][aria-label*="1 "]');
    expect(zone?.getAttribute('aria-label')).toMatch(/^Bonuses: \d+ \w+/);
  });
});
