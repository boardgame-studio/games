import { createRandom, randomBot, type Bot } from '@boardgame-studio/sdk';
import { createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it } from 'vitest';
import { easy, medium, searchModel } from '../src/bots/index.js';
import game, { type Command, type View } from '../src/rules/index.js';

type GameBot = Bot<View, Command>;

/** Plays matches with each bot as the first player in half of them, and counts the wins of `a`. */
async function countWins(a: GameBot, b: GameBot, matches: number, seed: string): Promise<number> {
  let wins = 0;
  for (let index = 0; index < matches; index++) {
    const players = index % 2 === 0 ? ['a', 'b'] : ['b', 'a'];
    const { session } = createTestMatch(game, { players, seed: `${seed}-${index}` });
    const random = createRandom(`${seed}-agents-${index}`);
    while (session.status !== 'finished') {
      const [playerId] = session.activePlayers;
      if (playerId === undefined) break;
      const actions = session.getAvailableActions(playerId);
      const bot = playerId === 'a' ? a : b;
      const command = await bot.chooseCommand({
        playerId,
        view: session.getPlayerView(playerId),
        actions,
        random,
      });
      const outcome = session.submit(playerId, command);
      if (!outcome.ok) throw new Error(outcome.error.message);
    }
    if (session.result?.winners.includes('a')) wins++;
  }
  return wins;
}

describe('the rules of the search', () => {
  it.each(['standard', 'epic'] as const)('are the rules of the game: %s', (mode) => {
    const quick = searchModel.game;
    for (let match = 0; match < 40; match++) {
      const options = game.optionsSchema.parse({
        mode,
        fronts: match % 2 === 0 ? 'base' : 'expansion',
      });
      const random = createRandom(`rules-${match}`);
      let state = game.setup({ players: ['a', 'b'], options, random });
      for (;;) {
        const [playerId] = game.getActivePlayers(state);
        if (playerId === undefined) break;
        const actions = game.getAvailableActions?.(game.getPlayerView(state, playerId), playerId);
        const searched = { ...state, stopAt: state.history.length };
        expect(
          quick.getAvailableActions?.(quick.getPlayerView(searched, playerId), playerId),
        ).toEqual(actions);
        const command = random.pick(actions ?? []);
        // Both get the same random numbers.
        const seed = `${match}-${random.integer(0, 1_000_000)}`;
        const real = game.transition(state, command, { playerId, random: createRandom(seed) });
        const fast = quick.transition(searched, command, { playerId, random: createRandom(seed) });
        if (!real.ok || !fast.ok) throw new Error('A legal move was refused.');
        expect(fast.state).toEqual({ ...real.state, stopAt: searched.stopAt });
        state = real.state;
      }
    }
  });
});

describe('the computer players', () => {
  it('Easy beats a random player', { timeout: 120_000 }, async () => {
    const wins = await countWins(easy, randomBot, 40, 'easy');
    expect(wins).toBeGreaterThan(34);
  });

  it('Medium beats Easy', { timeout: 600_000 }, async () => {
    const wins = await countWins(medium, easy, 12, 'tune');
    expect(wins).toBeGreaterThan(8);
  });
});
