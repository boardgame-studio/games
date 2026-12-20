import type { PlayerId } from '@boardgame-studio/sdk';
import game, { type Command, type Event, type View } from 'ne-ljuti-se-covece/rules';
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
const die = (value: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text y="8">${String(value)}</text></svg>`)}`;
const ASSETS = Object.fromEntries(
  [1, 2, 3, 4, 5, 6].map((value) => [`die-${String(value)}`, die(value)]),
);

const newMatch = (players = PLAYERS) =>
  createTestMatch(game, { players, seed: 'pixi', options: { startWithPiece: true } });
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
    label: 'Ne ljuti se čoveče',
    assets: ASSETS,
    animationSpeed: 1000,
  });
  onTestFinished(() => harness.stop());
  await harness.update(updateOf(match, playerId));
  return harness;
}

const active = (match: Match): PlayerId => match.session.activePlayers[0] ?? '';

/** Plays until the player at turn has rolled and can move a piece. Returns that player. */
function rollUntilMove(match: Match): PlayerId {
  for (let turn = 0; turn < 500; turn++) {
    const playerId = active(match);
    const actions = match.session.getAvailableActions(playerId);
    if (actions.some(({ type }) => type === 'MOVE')) return playerId;
    const [command] = actions;
    if (!command) break;
    match.send(playerId, command);
  }
  throw new Error('No piece could move');
}

/** The invisible buttons over the own pieces that can move. */
const movablePieces = () =>
  [...document.querySelectorAll<HTMLElement>('[data-id^="piece-"]')].filter(
    (element) => element.getAttribute('aria-disabled') !== 'true',
  );
const status = (name: string | RegExp) => page.getByRole('img', { name });

describe('the Pixi renderer of Ne ljuti se čoveče', () => {
  it('passes the checks of the protocol', async () => {
    const match = newMatch();
    await checkRenderer(renderer, [updateOf(match, 'ana'), updateOf(match, 'boris')], {
      assets: ASSETS,
      animationSpeed: 1000,
    });
  });

  it('rolls the die with its button', async () => {
    const match = newMatch();
    const harness = await start(match, active(match));
    await expect.element(status('Your turn. Roll the die.')).toBeInTheDocument();
    const sent = harness.nextCommand();
    await page.getByRole('button', { name: 'Roll the die' }).click({ force: true });
    expect(await sent).toEqual({ type: 'ROLL' });
  });

  it('marks the pieces that can move, and moves one with a tap', async () => {
    const match = newMatch();
    const playerId = rollUntilMove(match);
    const harness = await start(match, playerId);
    const moves = match.session
      .getAvailableActions(playerId)
      .flatMap((action) => (action.type === 'MOVE' ? [action.piece] : []));
    await expect.element(status(/^You rolled a \d\. Move a marked piece\.$/)).toBeInTheDocument();
    expect(movablePieces()).toHaveLength(moves.length);
    const sent = harness.nextCommand();
    // A tap where the piece is drawn: it goes through the invisible button to the canvas.
    await userEvent.click(movablePieces()[0] ?? document.body, { force: true });
    expect(await sent).toEqual({ type: 'MOVE', piece: moves[0] });
  });

  it('moves a piece with the keys', async () => {
    const match = newMatch();
    const playerId = rollUntilMove(match);
    const harness = await start(match, playerId);
    await expect.element(status(/^You rolled/)).toBeInTheDocument();
    movablePieces()[0]?.focus();
    const sent = harness.nextCommand();
    await userEvent.keyboard('{Enter}');
    expect(await sent).toMatchObject({ type: 'MOVE' });
  });

  it('shows the target of a piece while the player focuses it', async () => {
    const match = newMatch();
    const playerId = rollUntilMove(match);
    await start(match, playerId);
    await expect.element(status(/^You rolled/)).toBeInTheDocument();
    const piece = movablePieces()[0];
    if (!piece) throw new Error('No piece to move');
    piece.focus();
    await expect.element(page.getByRole('img', { name: /^Target: / })).toBeInTheDocument();
  });

  it('moves a piece that is dragged to its target', async () => {
    const match = newMatch();
    const playerId = rollUntilMove(match);
    const harness = await start(match, playerId);
    await expect.element(status(/^You rolled/)).toBeInTheDocument();
    const piece = movablePieces()[0];
    if (!piece) throw new Error('No piece to move');
    piece.focus();
    const target = page.getByRole('img', { name: /^Target: / });
    await expect.element(target).toBeInTheDocument();
    const sent = harness.nextCommand();
    await userEvent.dragAndDrop(piece, target, { force: true });
    expect(await sent).toEqual({ type: 'MOVE', piece: Number(piece.dataset.id?.slice(6)) });
  });

  it('sends nothing for a piece of another player', async () => {
    const match = newMatch();
    const playerId = rollUntilMove(match);
    const harness = await start(match, playerId);
    const other = document.querySelector<HTMLElement>('[data-id^="other-"]');
    if (!other) throw new Error('No other piece');
    await userEvent.click(other, { force: true });
    expect(harness.commands).toEqual([]);
  });

  it('lists the players, and whose turn it is', async () => {
    const match = newMatch();
    const playerId = active(match);
    await start(match, 'ana');
    await expect.element(page.getByRole('img', { name: /^Ana \(you\), red/ })).toBeInTheDocument();
    const name = NAMES[playerId as 'ana'];
    await expect
      .element(page.getByRole('img', { name: new RegExp(`^${name}.*, playing:`) }))
      .toBeInTheDocument();
  });

  it('follows a match of two players to its end', { timeout: 60_000 }, async () => {
    const match = newMatch(['ana', 'boris']);
    const harness = await start(match, 'ana');
    for (let turn = 0; turn < 20_000 && match.session.result === null; turn++) {
      const playerId = active(match);
      const [command] = match.session.getAvailableActions(playerId);
      if (!command) break;
      const before = match.events.length;
      match.send(playerId, command);
      if (turn % 200 === 0) {
        await harness.update(
          updateOf(match, 'ana', match.session.getPlayerEvents(match.events.slice(before), 'ana')),
        );
      }
    }
    expect(match.session.result).not.toBeNull();
    await harness.update(updateOf(match, 'ana'));
    await expect.element(status(/win/)).toBeInTheDocument();
    expect(harness.errors).toEqual([]);
  });
});
