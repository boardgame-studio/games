import type { PlayerId } from '@boardgame-studio/sdk';
import game, { SPECIALS, type Command, type Event, type View } from 'playroom-clash/rules';
import {
  checkRenderer,
  startRenderer,
  type RendererHarness,
  type UpdateInput,
} from '@boardgame-studio/renderer-testkit';
import { createTestMatch, getPlayerUpdates } from '@boardgame-studio/core-testkit';
import { describe, expect, it, onTestFinished } from 'vitest';
import { page } from 'vitest/browser';
import renderer from '../../src/index.js';
import { startWith } from '../../../../core/test/helpers.js';

type Harness = RendererHarness<View, Command, Event>;
type Match = ReturnType<typeof startWith>;

const NAMES = { ana: 'Ana', boris: 'Boris' };
const IMAGE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"/>')}`;
const ASSETS: Record<string, string> = Object.fromEntries(
  [
    ...Array.from({ length: 8 }, (_item, kind) => `toys/${String(kind)}`),
    ...Object.keys(SPECIALS).map((special) => `bases/${special}`),
  ].map((asset) => [asset, IMAGE]),
);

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
    label: 'Playroom Clash',
    assets: ASSETS,
    animationSpeed: 1000,
  });
  onTestFinished(() => harness.stop());
  await harness.update(updateOf(match, playerId));
  return harness;
}

/** Plays a command in the core, and shows the change to the harness. */
async function play(
  match: Match,
  harness: Harness,
  playerId: PlayerId,
  command: Command,
  viewer: PlayerId = 'ana',
) {
  match.send(playerId, command);
  await harness.update(
    updateOf(match, viewer, match.session.getPlayerEvents(match.events, viewer)),
  );
}

const toy = (name: string) =>
  page.getByRole('group', { name: 'Your rack' }).getByRole('button', { name }).first();
const base = (id: string) => page.getByRole('button', { name: new RegExp(`^Base ${id}[:,]`) });

describe('the DOM renderer of Playroom Clash', () => {
  it('passes the checks of the protocol', async () => {
    const match = createTestMatch(game, { players: ['ana', 'boris'], seed: 'dom' });
    await checkRenderer(renderer, [updateOf(match, 'ana'), updateOf(match, 'boris')], {
      assets: ASSETS,
      animationSpeed: 1000,
    });
  });

  it('shows every update of a played match', async () => {
    const match = createTestMatch(game, { players: ['ana', 'boris'], seed: 'replay' });
    for (let moves = 0; moves < 12 && !match.session.result; moves++) {
      const [playerId = 'ana'] = match.session.activePlayers;
      const actions = match.session.getAvailableActions(playerId);
      match.send(playerId, actions.at(-1)!);
    }
    const updates = getPlayerUpdates(game, match.session.save(), 'boris', { names: NAMES });
    await checkRenderer(renderer, updates, { assets: ASSETS, animationSpeed: 1000 });
  });

  it('places a troop by dragging it to a base', async () => {
    const match = startWith({ racks: { ana: [7, 1] } });
    const harness = await start(match);
    await expect.element(page.getByText(/^Your turn: drag a troop/)).toBeInTheDocument();
    const sent = harness.nextCommand();
    await toy('Toy Tank (7)').dropTo(base('c5'));
    expect(await sent).toEqual({ type: 'PLACE', troop: 7, base: 'c5' });
    await play(match, harness, 'ana', { type: 'PLACE', troop: 7, base: 'c5' });
    await expect.element(base('c5')).toHaveAccessibleName(/^Base c5: your Toy Tank \(7\)/);
    await expect.element(page.getByText('Boris plays.')).toBeInTheDocument();
    expect(harness.illegalCommands).toEqual([]);
  });

  it('places a troop with a tap on it and then on a base', async () => {
    const match = startWith({ racks: { ana: [6] } });
    const harness = await start(match);
    await toy('Teddy Bear (6)').click();
    await expect
      .element(page.getByText('Choose a lit base for the Teddy Bear (6).'))
      .toBeInTheDocument();
    await expect.element(base('b5')).toHaveClass(/is-target/);
    await expect.element(base('b4')).not.toHaveClass(/is-target/);
    const sent = harness.nextCommand();
    await base('b5').click();
    expect(await sent).toEqual({ type: 'PLACE', troop: 6, base: 'b5' });
  });

  it('draws with a button', async () => {
    const harness = await start(startWith());
    const sent = harness.nextCommand();
    await page.getByRole('button', { name: 'Draw 2' }).click();
    expect(await sent).toEqual({ type: 'DRAW' });
  });

  it('lets the tin knight knock a troop off with a tap on its base', async () => {
    const match = startWith({ ana: { c5: 7 }, boris: { c3: 7 }, racks: { ana: [3] } });
    const harness = await start(match);
    await play(match, harness, 'ana', { type: 'PLACE', troop: 3, base: 'c4' });
    await expect.element(page.getByText(/tin knight knocks/)).toBeInTheDocument();
    await expect.element(base('c3')).toHaveClass(/is-usable/);
    const sent = harness.nextCommand();
    await base('c3').click();
    expect(await sent).toEqual({ type: 'KNOCK', base: 'c3' });
    await play(match, harness, 'ana', { type: 'KNOCK', base: 'c3' });
    await expect.element(base('c3')).toHaveAccessibleName('Base c3: empty');
    await expect
      .element(page.getByRole('img', { name: "Boris's discard: Toy Tank (7)" }))
      .toBeInTheDocument();
  });

  it('tells what a stack holds when pointing at its base', async () => {
    const match = startWith({
      stacks: {
        c5: [
          { owner: 'boris', kind: 1 },
          { owner: 'ana', kind: 5 },
        ],
      },
    });
    await start(match);
    await base('c5').hover();
    await expect
      .element(page.getByText("Base c5: your Sneaky Cat (5), on top of Boris's Bouncy Ball (1)"))
      .toBeInTheDocument();
  });

  it('shows the enemy rack face down, and the box of each player', async () => {
    const match = startWith({
      racks: { ana: [7], boris: [1, 2, 3] },
      change: { removed: { ana: [5, 5], boris: [6, 6, 6, 6] } },
    });
    await start(match);
    await expect
      .element(page.getByRole('img', { name: "Boris's rack: 3 hidden troops" }))
      .toBeInTheDocument();
    await expect
      .element(page.getByRole('img', { name: "In the box: 4 of Boris's troops, unseen" }))
      .toBeInTheDocument();
    await expect
      .element(page.getByRole('img', { name: 'In the box: 2 of your troops, unseen' }))
      .toBeInTheDocument();
  });

  it('shows the board from the side of the second player', async () => {
    const match = startWith();
    match.send('ana', { type: 'DRAW' });
    await start(match, 'boris');
    const home = page.getByRole('button', { name: 'Your headquarters' }).element() as HTMLElement;
    const away = page.getByRole('button', { name: 'Enemy headquarters' }).element() as HTMLElement;
    expect(home.getBoundingClientRect().top).toBeGreaterThan(away.getBoundingClientRect().top);
  });

  it('shows a refusal, and lets the player choose again', async () => {
    const harness = await start(startWith());
    const first = harness.nextCommand();
    await page.getByRole('button', { name: 'Draw 2' }).click();
    harness.refuse(await first, { code: 'NOT_ALLOWED', message: 'Not now.' });
    await expect.element(page.getByRole('alert')).toHaveTextContent('Not now.');
    const sent = harness.nextCommand();
    await page.getByRole('button', { name: 'Draw 2' }).click();
    expect(await sent).toEqual({ type: 'DRAW' });
  });

  it('shows the winner', async () => {
    const match = startWith({ ana: { c5: 7, c4: 7, c3: 7, c2: 7, c1: 7 }, racks: { ana: [1] } });
    const harness = await start(match);
    await play(match, harness, 'ana', { type: 'PLACE', troop: 1, base: 'hq-2' });
    await expect.element(page.getByText('You win!')).toBeInTheDocument();
  });
});
