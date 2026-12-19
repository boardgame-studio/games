import game, { type Command, type Event, type View } from 'three-fronts/rules';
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
import { startWith, uidOf } from '../../../core/test/helpers.js';

type Harness = TerminalHarness<View, Command, Event>;
type Match = ReturnType<typeof startWith>;

const NAMES = { ana: 'Ana', boris: 'Boris' };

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
  const harness = await startTerminalRenderer(renderer, { shownTimeout: 1000 });
  onTestFinished(() => harness.stop());
  await harness.update(updateOf(match, playerId));
  return harness;
}

/** Types the number of the answer with this label in the newest list of moves. */
function answer(harness: Harness, label: string): void {
  const list = harness.output.slice(harness.output.lastIndexOf('Your move:'));
  const line = list.split('\n').find((candidate) => candidate.endsWith(`. ${label}`));
  if (!line) throw new Error(`There is no answer "${label}" in:\n${list}`);
  harness.type(line.trim().split('.')[0] ?? '');
}

describe('the terminal client of Three Fronts', () => {
  it('shows the fronts and the hand, and plays the chosen card', async () => {
    const match = startWith({ hands: { ana: ['sky-6', 'ground-6'] } });
    const harness = await start(match);
    expect(harness.output).toContain('Battle 1. You 0, Boris 0, to 12 points.');
    expect(harness.output).toContain('Your hand:\n  Squadron (Sky 6): no ability.');
    expect(harness.output).toContain('Your turn. Play a card face up');
    answer(harness, 'Play Squadron (Sky 6) face up in Sky');
    expect(await harness.nextCommand()).toEqual({ type: 'DEPLOY', card: 'sky-6', front: 0 });
    expect(harness.illegalCommands).toEqual([]);
  });

  it('asks for the card to flip during an ability', async () => {
    const match = startWith({
      boris: [[], ['~ground-2'], ['~sea-4']],
      hands: { ana: ['sky-3', 'sky-6'] },
    });
    match.send('ana', { type: 'DEPLOY', card: 'sky-3', front: 0 });
    const harness = await start(match);
    expect(harness.output).toContain('Flip an uncovered card next to Sky.');
    answer(harness, "Flip Boris's face-down card in Ground");
    expect(await harness.nextCommand()).toEqual({
      type: 'FLIP',
      uid: uidOf(match.state, 'ground-2'),
    });
  });

  it('tells the points of a withdrawal in its answer', async () => {
    const match = startWith({ hands: { ana: ['sky-6', 'ground-6'] } });
    const harness = await start(match);
    expect(harness.output).toMatch(/\d+\. Withdraw from this battle: Boris gets \d+ points?\n/);
  });

  it('asks again after the rules refuse a move', async () => {
    const match = startWith({ hands: { ana: ['sky-6', 'ground-6'] } });
    const harness = await start(match);
    answer(harness, 'Play Squadron (Sky 6) face up in Sky');
    const command = await harness.nextCommand();
    harness.refuse(command, { message: 'Not now.' });
    expect(harness.output).toContain('Not now.\nYour move:');
  });

  it('passes the checks of the protocol with every update of a saved match', async () => {
    const match = createTestMatch(game, { players: ['ana', 'boris'], seed: 'saved' });
    for (let turn = 0; turn < 3000 && match.session.result === null; turn++) {
      const [playerId = 'ana'] = match.session.activePlayers;
      const actions = match.session.getAvailableActions(playerId);
      const command = actions.find(({ type }) => type !== 'WITHDRAW') ?? actions[0];
      if (!command) break;
      match.send(playerId, command);
    }
    const updates = getPlayerUpdates(game, match.session.save(), 'ana', { names: NAMES });
    expect(updates.at(-1)?.result).not.toBeNull();
    await checkTerminalRenderer(renderer, updates);
  });

  it('plays a whole match, and tells the winner', { timeout: 30_000 }, async () => {
    const match = createTestMatch(game, { players: ['ana', 'boris'], seed: 'terminal' });
    const harness = await start(match);
    for (let turn = 0; turn < 3000 && match.session.result === null; turn++) {
      const [playerId = 'ana'] = match.session.activePlayers;
      const actions = match.session.getAvailableActions(playerId);
      const fight = actions.find(({ type }) => type !== 'WITHDRAW') ?? actions[0];
      if (!fight) break;
      if (playerId === 'boris') {
        match.send('boris', fight);
        continue;
      }
      await harness.update(updateOf(match, 'ana'));
      harness.type(String(actions.indexOf(fight) + 1));
      match.send('ana', await harness.nextCommand());
      await harness.update(
        updateOf(match, 'ana', match.session.getPlayerEvents(match.events, 'ana')),
      );
    }
    expect(match.session.result).not.toBeNull();
    await harness.update(updateOf(match, 'ana'));
    expect(harness.output).toMatch(/(You win!|Boris wins\.)\n$/);
    expect(harness.errors).toEqual([]);
    expect(harness.illegalCommands).toEqual([]);
  });
});
