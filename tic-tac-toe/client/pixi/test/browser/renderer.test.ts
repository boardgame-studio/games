import type { PlayerId } from '@boardgame-studio/sdk';
import game, { type Command, type MarkPlaced, type View } from 'tic-tac-toe/rules';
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

type Harness = RendererHarness<View, Command, MarkPlaced>;

const NAMES = { ana: 'Ana', boris: 'Boris' };

const newMatch = () => createTestMatch(game, { players: ['ana', 'boris'], seed: 'pixi' });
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
/**
 * A click where the cell is drawn. The buttons over the cells let the pointer through, so the click
 * reaches the canvas, as a player's click does.
 */
const clickCell = (row: number, column: number) => cell(row, column).click({ force: true });
const status = (text: string) => page.getByRole('img', { name: text });

/** Plays a command in the core, and shows the change to the harness. */
async function play(match: Match, harness: Harness, playerId: PlayerId, command: Command) {
  match.send(playerId, command);
  await harness.update(updateOf(match, 'ana', match.session.getPlayerEvents(match.events, 'ana')));
}

describe('the Pixi renderer of Tic-tac-toe', () => {
  it('passes the checks of the protocol', async () => {
    const match = newMatch();
    await checkRenderer(renderer, [updateOf(match, 'ana'), updateOf(match, 'boris')], {
      animationSpeed: 50,
    });
  });

  it('places a mark with a click, and shows whose turn it is', async () => {
    const match = newMatch();
    const harness = await start(match);
    await expect.element(status('Your turn. You play X.')).toBeInTheDocument();
    const sent = harness.nextCommand();
    await clickCell(2, 2);
    expect(await sent).toEqual({ type: 'PLACE_MARK', cell: 4 });
    await play(match, harness, 'ana', { type: 'PLACE_MARK', cell: 4 });
    await expect.element(cell(2, 2)).toHaveAccessibleName('row 2, column 2, X of Ana');
    await expect.element(status('Boris plays O.')).toBeInTheDocument();
    expect(harness.illegalCommands).toEqual([]);
  });

  it('moves between the cells with the arrow keys, and places a mark with Enter', async () => {
    const match = newMatch();
    const harness = await start(match);
    const first = harness.nextCommand();
    await clickCell(1, 1);
    expect(await first).toEqual({ type: 'PLACE_MARK', cell: 0 });
    await play(match, harness, 'ana', { type: 'PLACE_MARK', cell: 0 });
    await play(match, harness, 'boris', { type: 'PLACE_MARK', cell: 4 });
    // The keys start from the first cell, which is taken now.
    cell(1, 1).element().focus();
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
    await clickCell(1, 1);
    await clickCell(3, 3);
    expect(harness.commands).toEqual([]);
    await expect.element(cell(3, 3)).toHaveAttribute('aria-disabled', 'true');
  });

  it('shows the result and the winner', async () => {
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
    await expect.element(status('You win!')).toBeInTheDocument();
    await expect
      .element(page.getByRole('img', { name: /^▶? ?X Ana \(you\) ★/ }))
      .toBeInTheDocument();
    expect(harness.errors).toEqual([]);
  });

  it('shows a refusal, and lets the player choose again', async () => {
    const match = newMatch();
    const harness = await start(match);
    const first = harness.nextCommand();
    await clickCell(1, 1);
    harness.refuse(await first, { code: 'CELL_OCCUPIED', message: 'Taken.' });
    await expect.element(page.getByRole('alert')).toHaveTextContent('Taken.');
    const sent = harness.nextCommand();
    await clickCell(1, 2);
    expect(await sent).toEqual({ type: 'PLACE_MARK', cell: 1 });
  });
});
