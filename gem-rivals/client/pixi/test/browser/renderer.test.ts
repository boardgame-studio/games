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

const newMatch = (seed = 'pixi') => createTestMatch(game, { players: ['ana', 'boris'], seed });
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
): Promise<Harness> {
  const harness = await startRenderer(renderer, {
    assets: ASSETS,
    label: 'Gem Rivals',
    animationSpeed: 50,
  });
  onTestFinished(() => harness.stop());
  shown = harness.element;
  await harness.update(updateOf(match, playerId));
  return harness;
}

/** The table that the test looks at. Each test shows one, except the whole match. */
let shown: HTMLElement = document.body;

/** The invisible element over a thing of the canvas, by its ID. */
function thing(id: string): HTMLElement {
  const element = shown.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
  if (!element) throw new Error(`There is no "${id}".`);
  return element;
}
/** A tap on a thing: it goes through the invisible button to the canvas. */
const tap = (id: string) => userEvent.click(thing(id), { force: true });
const press = (name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).click({ force: true });

/** Does a command with the mouse, as a player would. */
async function perform(command: Command): Promise<void> {
  switch (command.type) {
    case 'TAKE':
      for (const index of command.spaces) await tap(`space-${String(index)}`);
      await tap('take');
      return;
    case 'USE_PRIVILEGE':
      await tap(`space-${String(command.space)}`);
      await tap('privilege');
      return;
    case 'TAKE_TOKEN':
      await tap(`space-${String(command.space)}`);
      return;
    case 'REFILL':
      await tap('refill');
      return;
    case 'PASS':
      await tap('pass');
      return;
    case 'RESERVE':
      await tap(`space-${String(command.gold)}`);
      await tap(`card-${command.card}`);
      await tap('reserve');
      return;
    case 'RESERVE_FROM_DECK':
      await tap(`space-${String(command.gold)}`);
      await tap(`deck-${String(command.level)}`);
      await tap('reserve');
      return;
    case 'BUY':
      await tap(`card-${command.card}`);
      await tap('buy');
      if (command.color) await tap(`buy-${command.color}`);
      return;
    case 'STEAL':
      await tap(`steal-${command.token}`);
      return;
    case 'DISCARD':
      await tap(`discard-${command.token}`);
      return;
    case 'CHOOSE_ROYAL':
      await tap(`royal-${command.royal}`);
      return;
  }
}

describe('the Pixi renderer of Gem Rivals', () => {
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
      harnesses.boris.element.style.display = 'none';
      await expect
        .element(page.getByRole('img', { name: /wins with/ }).first())
        .toBeInTheDocument();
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
    for (const index of take.spaces.slice(0, 2)) await tap(`space-${String(index)}`);
    await expect.element(page.getByRole('img', { name: '2 of 3 chosen' })).toBeInTheDocument();
    expect(thing(`space-${String(take.spaces[0])}`).getAttribute('aria-pressed')).toBe('true');
    await tap(`space-${String(take.spaces[2])}`);
    await press('Take 3 tokens');
    expect(harness.commands).toEqual([take]);
  });

  it('takes the chosen gems when one is dragged to the own panel', async () => {
    const match = newMatch();
    const harness = await start(match);
    const take = harness.last?.actions.find(
      (command): command is Extract<Command, { type: 'TAKE' }> =>
        command.type === 'TAKE' && command.spaces.length === 2,
    );
    if (!take) throw new Error('No line of two.');
    await tap(`space-${String(take.spaces[0])}`);
    await userEvent.dragAndDrop(thing(`space-${String(take.spaces[1])}`), thing('zone-buy'), {
      force: true,
    });
    expect(harness.commands).toEqual([take]);
  });

  it('buys or reserves a card with the keyboard', async () => {
    const match = newMatch();
    const harness = await start(match);
    const reserve = harness.last?.actions.find((command) => command.type === 'RESERVE');
    if (reserve?.type !== 'RESERVE') throw new Error('No reservation.');
    thing(`card-${reserve.card}`).focus();
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByRole('button', { name: 'Reserve', exact: true })).toBeEnabled();
    expect(thing('buy').getAttribute('aria-disabled')).toBe('true');
    thing(`card-${reserve.card}`).focus();
    await userEvent.keyboard('{Escape}');
    await expect
      .element(page.getByRole('button', { name: 'Reserve', exact: true }))
      .not.toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    thing('reserve').focus();
    await userEvent.keyboard('{Enter}');
    expect(harness.commands).toEqual([reserve]);
    expect(harness.illegalCommands).toEqual([]);
  });

  it('reserves the top of a deck that is dragged to the own panel', async () => {
    const match = newMatch();
    const harness = await start(match);
    await userEvent.dragAndDrop(thing('deck-3'), thing('zone-reserve'), { force: true });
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
    await expect.element(page.getByRole('alert')).toHaveTextContent('');
  });

  it('shows the points and bonuses of both players', async () => {
    const match = newMatch();
    await start(match, 'ana');
    await expect
      .element(page.getByRole('img', { name: /^Ana \(you\): 0 points/ }))
      .toBeInTheDocument();
    await expect.element(page.getByRole('img', { name: /^Boris: 0 points/ })).toBeInTheDocument();
  });
});
