import type { PlayerId } from '@boardgame-studio/sdk';
import game, { type Command, type MarkPlaced, type View } from 'tic-tac-toe/rules';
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

type Harness = RendererHarness<View, Command, MarkPlaced>;

const NAMES = { ana: 'Ana', boris: 'Boris' };

const newMatch = () => createTestMatch(game, { players: ['ana', 'boris'], seed: 'dom' });
type Match = ReturnType<typeof newMatch>;

function updateOf(
  match: Match,
  playerId: PlayerId,
  events: readonly MarkPlaced[] = [],
): UpdateInput<View, Command, MarkPlaced> {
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
  const harness = await startRenderer(renderer, { label: 'Tic-tac-toe', animationSpeed: 50 });
  onTestFinished(() => harness.stop());
  await harness.update(updateOf(match, playerId));
  return harness;
}

const cell = (row: number, column: number) =>
  page.getByRole('button', { name: new RegExp(`^row ${String(row)}, column ${String(column)},`) });

/** Plays a command in the core, and shows the change to the harness. */
async function play(match: Match, harness: Harness, playerId: PlayerId, command: Command) {
  match.send(playerId, command);
  await harness.update(updateOf(match, 'ana', match.session.getPlayerEvents(match.events, 'ana')));
}

describe('the DOM renderer of Tic-tac-toe', () => {
  it('passes the checks of the protocol', async () => {
    const match = newMatch();
    await checkRenderer(renderer, [updateOf(match, 'ana'), updateOf(match, 'boris')], {
      animationSpeed: 50,
    });
  });

  it('shows every update of a saved match', async () => {
    const match = newMatch();
    for (const cell of [4, 0, 8, 2, 1, 7, 6, 5, 3]) {
      const [playerId = 'ana'] = match.session.activePlayers;
      if (match.session.result === null) match.send(playerId, { type: 'PLACE_MARK', cell });
    }
    const updates = getPlayerUpdates(game, match.session.save(), 'ana', { names: NAMES });
    await checkRenderer(renderer, updates, { animationSpeed: 50 });
  });

  it('places a mark with a click, and shows whose turn it is', async () => {
    const match = newMatch();
    const harness = await start(match);
    await expect.element(page.getByText('Your turn. You play X.')).toBeInTheDocument();
    const sent = harness.nextCommand();
    await cell(2, 2).click();
    expect(await sent).toEqual({ type: 'PLACE_MARK', cell: 4 });
    await play(match, harness, 'ana', { type: 'PLACE_MARK', cell: 4 });
    await expect.element(cell(2, 2)).toHaveAccessibleName('row 2, column 2, X of Ana');
    await expect.element(page.getByText('Boris plays O.')).toBeInTheDocument();
    expect(harness.illegalCommands).toEqual([]);
  });

  it('moves between the cells with the arrow keys, and places a mark with Enter', async () => {
    const match = newMatch();
    const harness = await start(match);
    const first = harness.nextCommand();
    await cell(1, 1).click();
    expect(await first).toEqual({ type: 'PLACE_MARK', cell: 0 });
    await play(match, harness, 'ana', { type: 'PLACE_MARK', cell: 0 });
    await play(match, harness, 'boris', { type: 'PLACE_MARK', cell: 4 });
    // The focus stays on the first cell, which is taken now.
    await userEvent.keyboard('{ArrowRight}{ArrowDown}{ArrowLeft}');
    await expect.element(cell(2, 1)).toHaveFocus();
    const sent = harness.nextCommand();
    await userEvent.keyboard('{Enter}');
    expect(await sent).toEqual({ type: 'PLACE_MARK', cell: 3 });
  });

  it('sends nothing for a taken cell, or when it is not the turn of the player', async () => {
    const match = newMatch();
    match.send('ana', { type: 'PLACE_MARK', cell: 0 });
    const harness = await start(match, 'ana');
    // Playwright waits for a cell that is not aria-disabled, so the clicks are forced.
    await cell(1, 1).click({ force: true });
    await cell(3, 3).click({ force: true });
    expect(harness.commands).toEqual([]);
    await expect.element(cell(3, 3)).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows the winning line and the result', async () => {
    const match = newMatch();
    const harness = await start(match);
    for (const [playerId, square] of [
      ['ana', 0],
      ['boris', 3],
      ['ana', 1],
      ['boris', 4],
      ['ana', 2],
    ] as const) {
      await play(match, harness, playerId, { type: 'PLACE_MARK', cell: square });
    }
    await expect.element(page.getByText('You win!')).toBeInTheDocument();
    await expect.element(cell(1, 3)).toHaveClass(/is-winning/);
    await expect.element(cell(2, 1)).not.toHaveClass(/is-winning/);
  });

  it('shows a refusal, and lets the player choose again', async () => {
    const match = newMatch();
    const harness = await start(match);
    const first = harness.nextCommand();
    await cell(1, 1).click();
    harness.refuse(await first, { code: 'CELL_OCCUPIED', message: 'Taken.' });
    await expect.element(page.getByRole('alert')).toHaveTextContent('Taken.');
    const sent = harness.nextCommand();
    await cell(1, 2).click();
    expect(await sent).toEqual({ type: 'PLACE_MARK', cell: 1 });
  });
});
