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
import { page, userEvent } from 'vitest/browser';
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
  await page.viewport(1200, 900);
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

/** The invisible button over a thing on the canvas. */
const thing = (name: string | RegExp) =>
  page.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name }).first();
const base = (id: string) => thing(new RegExp(`^Base ${id}[:,.]`));
/** A tap where the thing is drawn: it goes through the invisible button to the canvas. */
const tap = (name: string | RegExp) => thing(name).click({ force: true });
const said = (name: string | RegExp) => page.getByText(name);

describe('the 3D renderer of Playroom Clash', () => {
  it('passes the checks of the protocol', async () => {
    const match = createTestMatch(game, { players: ['ana', 'boris'], seed: 'three' });
    await checkRenderer(renderer, [updateOf(match, 'ana'), updateOf(match, 'boris')], {
      assets: ASSETS,
      animationSpeed: 1000,
    });
  });

  it('shows every update of a played match', async () => {
    const match = createTestMatch(game, { players: ['ana', 'boris'], seed: 'replay' });
    for (let moves = 0; moves < 12 && !match.session.result; moves++) {
      const [playerId = 'ana'] = match.session.activePlayers;
      match.send(playerId, match.session.getAvailableActions(playerId).at(-1)!);
    }
    const updates = getPlayerUpdates(game, match.session.save(), 'boris', { names: NAMES });
    await checkRenderer(renderer, updates, { assets: ASSETS, animationSpeed: 1000 });
  });

  it('places a troop with a tap on it and a tap on a lit base', async () => {
    const match = startWith({ racks: { ana: [7, 1] } });
    const harness = await start(match);
    await expect.element(said(/^Your turn: drag a troop/)).toBeInTheDocument();
    await tap('Toy Tank (7)');
    await expect.element(said('Choose a lit base for the Toy Tank (7).')).toBeInTheDocument();
    await expect.element(base('c5')).toHaveAttribute('aria-disabled', 'false');
    await expect.element(base('c3')).toHaveAttribute('aria-disabled', 'true');
    const sent = harness.nextCommand();
    await base('c5').click({ force: true });
    expect(await sent).toEqual({ type: 'PLACE', troop: 7, base: 'c5' });
    await play(match, harness, 'ana', { type: 'PLACE', troop: 7, base: 'c5' });
    await expect.element(base('c5')).toHaveAccessibleName(/^Base c5: your Toy Tank \(7\)/);
    await expect.element(said('Boris plays.')).toBeInTheDocument();
    expect(harness.illegalCommands).toEqual([]);
  });

  it('places a troop by dragging it to a base', async () => {
    const match = startWith({ racks: { ana: [6] } });
    const harness = await start(match);
    const sent = harness.nextCommand();
    await userEvent.dragAndDrop(thing('Teddy Bear (6)'), base('d5'), { force: true });
    expect(await sent).toEqual({ type: 'PLACE', troop: 6, base: 'd5' });
  });

  it('plays with the keys', async () => {
    const harness = await start(startWith({ racks: { ana: [6] } }));
    thing('Teddy Bear (6)').element().focus();
    await userEvent.keyboard('{Enter}');
    base('b5').element().focus();
    const sent = harness.nextCommand();
    await userEvent.keyboard('{Enter}');
    expect(await sent).toEqual({ type: 'PLACE', troop: 6, base: 'b5' });
  });

  it('draws with a button under the table', async () => {
    const harness = await start(startWith());
    const sent = harness.nextCommand();
    await page.getByRole('button', { name: 'Draw 2' }).click();
    expect(await sent).toEqual({ type: 'DRAW' });
  });

  it('lets the tin knight knock a troop off', async () => {
    const match = startWith({ ana: { c5: 7 }, boris: { c3: 7 }, racks: { ana: [3] } });
    const harness = await start(match);
    await play(match, harness, 'ana', { type: 'PLACE', troop: 3, base: 'c4' });
    await expect.element(said(/tin knight knocks/)).toBeInTheDocument();
    const sent = harness.nextCommand();
    await base('c3').click({ force: true });
    expect(await sent).toEqual({ type: 'KNOCK', base: 'c3' });
  });

  it('sends nothing when it is the turn of the other player', async () => {
    const harness = await start(startWith({ racks: { boris: [7] } }), 'boris');
    await expect.element(said('Ana plays.')).toBeInTheDocument();
    await tap('Toy Tank (7)');
    await base('c1').click({ force: true });
    expect(harness.commands).toEqual([]);
  });

  it('shows the enemy rack face down, the discards and the boxes', async () => {
    const match = startWith({
      racks: { ana: [7], boris: [1, 2, 3] },
      change: {
        removed: { ana: [5, 5], boris: [6, 6, 6, 6] },
        discard: [{ owner: 'boris', kind: 7 }],
      },
    });
    await start(match);
    const read = (name: string) => page.getByRole('img', { name, exact: true });
    await expect.element(read("Boris's rack: 3 hidden troops")).toBeInTheDocument();
    await expect.element(read("Boris's discard: Toy Tank (7)")).toBeInTheDocument();
    await expect.element(read('Your discard is empty')).toBeInTheDocument();
    await expect.element(read("In the box: 4 of Boris's troops, unseen")).toBeInTheDocument();
    await expect.element(read('In the box: 2 of your troops, unseen')).toBeInTheDocument();
  });

  it('reads the stack of a base', async () => {
    const match = startWith({
      stacks: {
        c5: [
          { owner: 'boris', kind: 1 },
          { owner: 'ana', kind: 5 },
        ],
      },
    });
    await start(match);
    await expect
      .element(base('c5'))
      .toHaveAccessibleName("Base c5: your Sneaky Cat (5), on top of Boris's Bouncy Ball (1)");
  });

  it('shows a refusal, and the winner', async () => {
    const match = startWith({ ana: { c5: 7, c4: 7, c3: 7, c2: 7, c1: 7 }, racks: { ana: [1] } });
    const harness = await start(match);
    const first = harness.nextCommand();
    await page.getByRole('button', { name: 'Draw 2' }).click();
    harness.refuse(await first, { code: 'NOT_ALLOWED', message: 'Not now.' });
    await expect.element(page.getByRole('alert')).toHaveTextContent('Not now.');
    await play(match, harness, 'ana', { type: 'PLACE', troop: 1, base: 'hq-2' });
    await expect.element(said('You win!')).toBeInTheDocument();
  });
});
