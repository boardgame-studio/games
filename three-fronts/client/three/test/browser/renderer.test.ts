import type { PlayerId } from '@boardgame-studio/sdk';
import game, { CARDS, FRONTS, type Command, type Event, type View } from 'three-fronts/rules';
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
import { startWith, uidOf } from '../../../../core/test/helpers.js';

type Harness = RendererHarness<View, Command, Event>;
type Match = ReturnType<typeof startWith>;

const NAMES = { ana: 'Ana', boris: 'Boris' };
const IMAGE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 134"/>')}`;
const ASSETS: Record<string, string> = Object.fromEntries(
  [
    'back',
    'supply',
    ...FRONTS.map((front) => `fronts/${front}`),
    ...CARDS.map(({ id }) => `cards/${id}`),
  ].map((asset) => [asset, IMAGE]),
);
const COUNCIL = ['council', 'market', 'shadows'] as const;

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
    label: 'Three Fronts',
    assets: ASSETS,
    animationSpeed: 1000,
  });
  onTestFinished(() => harness.stop());
  await harness.update(updateOf(match, playerId));
  return harness;
}

/** The invisible button over a thing on the canvas, or a button below the table. */
const thing = (name: string | RegExp) =>
  page.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name });
const front = (name: string) => thing(new RegExp(`^${name}:`));
/** A tap where the thing is drawn: it goes through the invisible button to the canvas. */
const tap = (name: string | RegExp) => thing(name).click({ force: true });

// Software WebGL draws each frame slowly while the other browser tests run beside these.
describe('the 3D client of Three Fronts', { timeout: 30_000 }, () => {
  it('passes the checks of the protocol', async () => {
    const match = createTestMatch(game, { players: ['ana', 'boris'], seed: 'dom' });
    await checkRenderer(renderer, [updateOf(match, 'ana'), updateOf(match, 'boris')], {
      assets: ASSETS,
      animationSpeed: 1000,
    });
  });

  it('plays a card face up with a tap on it and a tap on its front', async () => {
    const match = startWith({ hands: { ana: ['sky-6', 'ground-6'] } });
    const harness = await start(match);
    await expect.element(page.getByText(/^Your turn/)).toBeInTheDocument();
    await tap('Squadron (Sky 6)');
    const sent = harness.nextCommand();
    await front('Sky').click({ force: true });
    expect(await sent).toEqual({ type: 'DEPLOY', card: 'sky-6', front: 0 });
  });

  it('plays a card by dragging it to a front', async () => {
    const match = startWith({ hands: { ana: ['sky-6', 'ground-6'] } });
    const harness = await start(match);
    const sent = harness.nextCommand();
    // The buttons are invisible, so Playwright must be told to drag where they are.
    await userEvent.dragAndDrop(thing('Squadron (Sky 6)'), front('Sky'), { force: true });
    expect(await sent).toEqual({ type: 'DEPLOY', card: 'sky-6', front: 0 });
  });

  it('lights only the fronts where the picked card may go face up', async () => {
    const match = startWith({ hands: { ana: ['sky-6', 'ground-6'] } });
    await start(match);
    await tap('Squadron (Sky 6)');
    await expect.element(front('Sky')).toHaveAttribute('aria-disabled', 'false');
    await expect.element(front('Ground')).toHaveAttribute('aria-disabled', 'true');
    await expect
      .element(page.getByText('Tap a lit front for the card face up.'))
      .toBeInTheDocument();
  });

  it('plays a card face down with the keys', async () => {
    const match = startWith({ hands: { ana: ['sky-6', 'ground-6'] } });
    const harness = await start(match);
    thing('Squadron (Sky 6)').element().focus();
    await userEvent.keyboard('{Enter}');
    thing(/^Playing face up/)
      .element()
      .focus();
    await userEvent.keyboard('{Enter}');
    front('Sea').element().focus();
    const sent = harness.nextCommand();
    await userEvent.keyboard('{Enter}');
    expect(await sent).toEqual({ type: 'IMPROVISE', card: 'sky-6', front: 2 });
  });

  it('sends nothing when it is the turn of the other player', async () => {
    const match = startWith({ hands: { ana: ['sky-6'], boris: ['ground-6'] } });
    const harness = await start(match, 'boris');
    await expect.element(page.getByText('Ana plays.')).toBeInTheDocument();
    await tap('Battalion (Ground 6)');
    await front('Ground').click({ force: true });
    expect(harness.commands).toEqual([]);
  });

  it('flips a card with a tap during an ability', async () => {
    const match = startWith({
      boris: [[], ['~ground-2'], ['~sea-4']],
      hands: { ana: ['sky-3', 'sky-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'sky-3', front: 0 });
    const harness = await start(match);
    const sent = harness.nextCommand();
    await tap("Boris's face-down card in Ground");
    expect(await sent).toEqual({ type: 'FLIP', uid: uidOf(match.state, 'ground-2') });
  });

  it('moves a card of the player to another front with Ferry', async () => {
    const match = startWith({ ana: [['sky-6'], [], []], hands: { ana: ['sea-1', 'sky-1'] } });
    match.send('ana', { type: 'DEPLOY', card: 'sea-1', front: 2 });
    const harness = await start(match);
    await tap('Your Squadron (Sky 6) in Sky');
    const sent = harness.nextCommand();
    await front('Ground').click({ force: true });
    expect(await sent).toEqual({ type: 'MOVE', uid: uidOf(match.state, 'sky-6'), front: 1 });
  });

  it('reveals a card onto a card on the table with Bargain', async () => {
    const match = startWith({
      order: COUNCIL,
      boris: [[], ['market-5'], []],
      hands: { ana: ['council-4', 'shadows-5', 'council-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'council-4', front: 0 });
    const harness = await start(match);
    await tap('Watch (Shadows 5)');
    const sent = harness.nextCommand();
    await tap("Boris's Stockpile (Market 5) in Market");
    expect(await sent).toEqual({
      type: 'BARGAIN',
      card: 'shadows-5',
      uid: uidOf(match.state, 'market-5'),
    });
  });

  it('names a card with Disarm', async () => {
    const match = startWith({
      order: COUNCIL,
      hands: { ana: ['shadows-4', 'shadows-6'], boris: ['market-6', 'council-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'shadows-4', front: 2 });
    const harness = await start(match);
    const sent = harness.nextCommand();
    await tap('Name Treasury (Market 6)');
    expect(await sent).toEqual({ type: 'NAME', card: 'market-6' });
  });

  it('keeps the withdrawal table on the table, and asks before a withdrawal', async () => {
    const match = startWith({ hands: { ana: ['sky-6', 'ground-6'] } });
    const harness = await start(match);
    await expect
      .element(page.getByText(/^If you withdraw now, Boris gets 3 points\./))
      .toBeInTheDocument();
    await tap('Withdraw');
    await tap('Fight on');
    expect(harness.commands).toEqual([]);
    await tap('Withdraw');
    const sent = harness.nextCommand();
    await tap('Withdraw now');
    expect(await sent).toEqual({ type: 'WITHDRAW' });
  });

  it('follows a match to its end, and shows the result', { timeout: 60_000 }, async () => {
    const match = createTestMatch(game, { players: ['ana', 'boris'], seed: 'end' });
    const harness = await start(match);
    for (let turn = 0; turn < 3000 && match.session.result === null; turn++) {
      const playerId = match.session.activePlayers[0] ?? 'ana';
      const actions = match.session.getAvailableActions(playerId);
      const command = actions.find(({ type }) => type !== 'WITHDRAW') ?? actions[0];
      if (!command) break;
      const before = match.events.length;
      match.send(playerId, command);
      if (turn % 10 === 0) {
        await harness.update(
          updateOf(match, 'ana', match.session.getPlayerEvents(match.events.slice(before), 'ana')),
        );
      }
    }
    expect(match.session.result).not.toBeNull();
    await harness.update(updateOf(match, 'ana'));
    await expect.element(page.getByText(/win/).first()).toBeInTheDocument();
    expect(harness.errors).toEqual([]);
  });
});
