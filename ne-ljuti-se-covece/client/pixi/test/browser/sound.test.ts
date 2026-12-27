import game, { type Command, type Event, type View } from 'ne-ljuti-se-covece/rules';
import { createTestMatch } from '@boardgame-studio/core-testkit';
import { startRenderer, type UpdateInput } from '@boardgame-studio/renderer-testkit';
import { expect, it, onTestFinished, vi } from 'vitest';
import renderer from '../../src/index.js';

const sound = vi.hoisted(() => ({ land: vi.fn(), capture: vi.fn(), stop: vi.fn() }));
vi.mock('ne-ljuti-se-covece-shared', () => ({ playSounds: () => sound }));

type Update = UpdateInput<View, Command, Event>;

/** Plays by chance until this event, and gives what a player sees before and after it. */
function findMove(type: Event['type']) {
  const match = createTestMatch(game, { players: ['ana', 'boris'], seed: 'sound' });
  const see = (events: readonly Event[]): Update => ({
    playerId: 'ana',
    view: match.view('ana'),
    actions: match.session.getAvailableActions('ana'),
    activePlayers: match.session.activePlayers,
    result: match.session.result,
    names: { ana: 'Ana', boris: 'Boris' },
    events,
  });
  for (let turn = 0; turn < 2000 && match.session.result === null; turn++) {
    const [playerId = ''] = match.session.activePlayers;
    const actions = match.session.getAvailableActions(playerId);
    const command = actions[turn % actions.length];
    if (!command) break;
    const before = see([]);
    match.send(playerId, command);
    if (match.events.some((event) => event.type === type)) {
      return { before, after: see(match.events), events: match.events };
    }
  }
  throw new Error(`No ${type} in this match.`);
}

async function show({ before, after }: { before: Update; after: Update }) {
  const harness = await startRenderer(renderer, {
    label: 'Ne ljuti se čoveče',
    assets: Object.fromEntries(
      [1, 2, 3, 4, 5, 6].map((value) => [
        `die-${String(value)}`,
        'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"/>',
      ]),
    ),
    animationSpeed: 20,
  });
  onTestFinished(() => harness.stop());
  await harness.update(before);
  vi.clearAllMocks();
  await harness.update(after);
}

it('lets every hop of a piece be heard, and a capture', async () => {
  const move = findMove('PIECE_CAPTURED');
  await show(move);
  const [hops = 0] = move.events.flatMap((event) =>
    // From the yard, a piece goes to its first field at once.
    event.type === 'PIECE_MOVED' ? [event.from < 0 ? 1 : event.to - event.from] : [],
  );
  expect(sound.land).toHaveBeenCalledTimes(hops);
  expect(sound.capture).toHaveBeenCalledTimes(1);
});
