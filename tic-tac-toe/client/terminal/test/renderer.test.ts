import game, { type Command, type MarkPlaced, type View } from 'tic-tac-toe/rules';
import type { PlayerId } from '@boardgame-studio/sdk';
import { createTestMatch, getPlayerUpdates } from '@boardgame-studio/core-testkit';
import {
  checkTerminalRenderer,
  startTerminalRenderer,
  type TerminalHarness,
  type UpdateInput,
} from '@boardgame-studio/renderer-testkit';
import { describe, expect, it, onTestFinished } from 'vitest';
import renderer from '../src/index.js';

const newMatch = () => createTestMatch(game, { players: ['ana', 'boris'], seed: 'terminal' });
type Match = ReturnType<typeof newMatch>;

const NAMES = { ana: 'Ana', boris: 'Boris' };

function updateOf(match: Match, playerId: PlayerId): UpdateInput<View, Command, MarkPlaced> {
  return {
    playerId,
    view: match.view(playerId),
    actions: match.session.getAvailableActions(playerId),
    activePlayers: match.session.activePlayers,
    result: match.session.result,
    names: NAMES,
  };
}

async function start(): Promise<TerminalHarness<View, Command, MarkPlaced>> {
  const harness = await startTerminalRenderer(renderer);
  onTestFinished(() => harness.stop());
  return harness;
}

describe('the terminal client of Tic-tac-toe', () => {
  it('draws the board, and sends the cell that the player types', async () => {
    const match = newMatch();
    const harness = await start();
    await harness.update(updateOf(match, 'ana'));
    expect(harness.output).toContain(' 1 | 2 | 3\n---+---+---\n 4 | 5 | 6');
    expect(harness.output).toContain('Your turn. You play X.\nWhich cell? ');
    harness.type('5');
    expect(await harness.nextCommand()).toEqual({ type: 'PLACE_MARK', cell: 4 });
    expect(harness.illegalCommands).toEqual([]);
  });

  it('asks again for a taken cell or a word', async () => {
    const match = newMatch();
    match.send('ana', { type: 'PLACE_MARK', cell: 4 });
    const harness = await start();
    await harness.update(updateOf(match, 'boris'));
    expect(harness.output).toContain(' 4 | X | 6');
    harness.type('5');
    harness.type('middle');
    harness.type('1');
    expect(await harness.nextCommand()).toEqual({ type: 'PLACE_MARK', cell: 0 });
    expect(harness.output).toContain('Type the number of a free cell: 1, 2, 3, 4, 6, 7, 8, 9.');
  });

  it('asks nothing while the other player plays', async () => {
    const match = newMatch();
    const harness = await start();
    await harness.update(updateOf(match, 'boris'));
    expect(harness.output).toContain('Ana plays.');
    expect(harness.output).not.toContain('Which cell?');
  });

  it('passes the checks of the protocol with every update of a saved match', async () => {
    const match = newMatch();
    for (const cell of [4, 0, 8, 2, 1, 7, 6, 5, 3]) {
      const [playerId = 'ana'] = match.session.activePlayers;
      if (match.session.result === null) match.send(playerId, { type: 'PLACE_MARK', cell });
    }
    for (const playerId of ['ana', 'boris']) {
      const updates = getPlayerUpdates(game, match.session.save(), playerId, { names: NAMES });
      await checkTerminalRenderer(renderer, updates);
    }
  });

  it('plays a whole match against a player who takes the first free cell', async () => {
    const match = newMatch();
    const harness = await start();
    while (match.session.result === null) {
      const [playerId = 'ana'] = match.session.activePlayers;
      if (playerId === 'boris') {
        const [command] = match.session.getAvailableActions('boris');
        if (command) match.send('boris', command);
        continue;
      }
      await harness.update(updateOf(match, 'ana'));
      const [free] = match.session.getAvailableActions('ana');
      harness.type(String((free?.cell ?? 0) + 1));
      match.send('ana', await harness.nextCommand());
    }
    await harness.update(updateOf(match, 'ana'));
    expect(harness.output).toMatch(/(You win!|Boris wins\.|A draw\.)/);
    expect(harness.errors).toEqual([]);
  });
});
