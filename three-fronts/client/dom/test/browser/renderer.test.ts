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
  const harness = await startRenderer(renderer, {
    label: 'Three Fronts',
    assets: ASSETS,
    animationSpeed: 1000,
  });
  onTestFinished(() => harness.stop());
  await harness.update(updateOf(match, playerId));
  return harness;
}

const handCard = (name: string) =>
  page.getByRole('group', { name: 'Your hand' }).getByRole('button', { name, exact: true });
const front = (name: string) => page.getByRole('group', { name, exact: true });

describe('the DOM renderer of Three Fronts', () => {
  it('passes the checks of the protocol', async () => {
    const match = createTestMatch(game, { players: ['ana', 'boris'], seed: 'dom' });
    await checkRenderer(renderer, [updateOf(match, 'ana'), updateOf(match, 'boris')], {
      assets: ASSETS,
      animationSpeed: 1000,
    });
  });

  it('plays a card face up by dragging it to its own front', async () => {
    const match = startWith({ hands: { ana: ['sky-6', 'ground-6'] } });
    const harness = await start(match);
    await expect.element(page.getByText(/^Your turn/)).toBeInTheDocument();
    const sent = harness.nextCommand();
    await handCard('Squadron (Sky 6)').dropTo(front('Sky'));
    expect(await sent).toEqual({ type: 'DEPLOY', card: 'sky-6', front: 0 });
  });

  it('lights only the fronts where the picked card may go face up', async () => {
    const match = startWith({ hands: { ana: ['sky-6', 'ground-6'] } });
    const harness = await start(match);
    await handCard('Squadron (Sky 6)').click();
    const targets = [...harness.element.querySelectorAll('.tf-front.is-target')];
    expect(targets.map((element) => element.getAttribute('aria-label'))).toEqual(['Sky']);
    await expect.element(page.getByText('Choose a lit front for the card face up.')).toBeVisible();
  });

  it('plays a card face down with the keys: Enter on the card, Face down, Enter on a front', async () => {
    const match = startWith({ hands: { ana: ['sky-6', 'ground-6'] } });
    const harness = await start(match);
    handCard('Squadron (Sky 6)').element().focus();
    await userEvent.keyboard('{Enter}');
    await page.getByRole('button', { name: 'Face down' }).click();
    page.getByRole('button', { name: /^Sea:/ }).element().focus();
    const sent = harness.nextCommand();
    await userEvent.keyboard('{Enter}');
    expect(await sent).toEqual({ type: 'IMPROVISE', card: 'sky-6', front: 2 });
  });

  it('sends nothing when it is the turn of the other player', async () => {
    const match = startWith({ hands: { ana: ['sky-6'], boris: ['ground-6'] } });
    const harness = await start(match, 'boris');
    await expect.element(page.getByText('Ana plays.')).toBeInTheDocument();
    await handCard('Battalion (Ground 6)').click({ force: true });
    await page.getByRole('button', { name: /^Ground:/ }).click();
    expect(harness.commands).toEqual([]);
  });

  it('flips a card with a tap during an ability', async () => {
    const match = startWith({
      boris: [[], ['~ground-2'], ['~sea-4']],
      hands: { ana: ['sky-3', 'sky-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'sky-3', front: 0 });
    const harness = await start(match);
    await expect.element(page.getByText('Flip an uncovered card next to Sky.')).toBeVisible();
    const sent = harness.nextCommand();
    await page.getByRole('button', { name: "Boris's face-down card in Ground" }).click();
    expect(await sent).toEqual({ type: 'FLIP', uid: uidOf(match.state, 'ground-2') });
  });

  it('moves a card of the player to another front with Ferry', async () => {
    const match = startWith({ ana: [['sky-6'], [], []], hands: { ana: ['sea-1', 'sky-1'] } });
    match.send('ana', { type: 'DEPLOY', card: 'sea-1', front: 2 });
    const harness = await start(match);
    const sent = harness.nextCommand();
    await page
      .getByRole('button', { name: 'Your Squadron (Sky 6) in Sky' })
      .dropTo(front('Ground'));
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
    await handCard('Watch (Shadows 5)').click();
    const sent = harness.nextCommand();
    await page.getByRole('button', { name: "Boris's Stockpile (Market 5) in Market" }).click();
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
    await page.getByRole('button', { name: 'Name Treasury (Market 6)' }).click();
    expect(await sent).toEqual({ type: 'NAME', card: 'market-6' });
  });

  it('asks before a withdrawal, and tells the points', async () => {
    const match = startWith({ hands: { ana: ['sky-6', 'ground-6'] } });
    const harness = await start(match);
    await page.getByRole('button', { name: 'Withdraw' }).click();
    await expect
      .element(page.getByText(/^Withdraw from this battle\? Boris gets 3 points/))
      .toBeVisible();
    await page.getByRole('button', { name: 'Fight on' }).click();
    expect(harness.commands).toEqual([]);
    await page.getByRole('button', { name: 'Withdraw' }).click();
    const sent = harness.nextCommand();
    await page.getByRole('button', { name: 'Withdraw' }).click();
    expect(await sent).toEqual({ type: 'WITHDRAW' });
  });

  it('keeps the hand above the panels on a narrow screen', async () => {
    await page.viewport(880, 830);
    onTestFinished(async () => {
      await page.viewport(1280, 900);
    });
    await start(
      startWith({
        ana: [['sky-6'], ['~ground-2'], ['sea-5', 'sea-3']],
        hands: { ana: ['sea-1', 'ground-3', 'ground-1', 'sky-4'], boris: ['sky-2'] },
      }),
    );
    const hand = page.getByRole('group', { name: 'Your hand' }).element().getBoundingClientRect();
    const cards = document.querySelector('.tf-hand-cards .tf-card')?.getBoundingClientRect();
    const side = document.querySelector('.tf-side')?.getBoundingClientRect();
    expect(cards && cards.bottom <= hand.bottom + 1).toBe(true);
    expect(side && side.top >= hand.bottom).toBe(true);
  });

  it('shows who won a battle', async () => {
    const match = startWith({ hands: { ana: ['sky-6', 'sea-6'], boris: ['ground-6'] } });
    const harness = await start(match);
    match.send('ana', { type: 'WITHDRAW' });
    const events = match.events.flatMap((event) => game.getPlayerEvent(event, 'ana') ?? []);
    await harness.update(updateOf(match, 'ana', events));
    const banner = document.querySelector<HTMLElement>('.tf-banner');
    expect(banner?.hidden).toBe(false);
    expect(banner?.textContent).toContain('Battle 1: Boris wins');
    expect(banner?.textContent).toContain('You withdrew.');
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
    expect(harness.element.querySelector('.tf-status')?.textContent).toMatch(/win/i);
    expect(harness.errors).toEqual([]);
  });
});
