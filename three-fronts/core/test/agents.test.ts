import { createRandom, randomAgent, type PlayerAgent } from '@boardgame-studio/sdk';
import { createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it } from 'vitest';
import { easy, medium } from '../src/agents/index.js';
import game, { type Command, type View } from '../src/rules/index.js';

type Agent = PlayerAgent<View, Command>;

/** Plays matches with each agent as the first player in half of them, and counts the wins of `a`. */
async function countWins(a: Agent, b: Agent, matches: number, seed: string): Promise<number> {
  let wins = 0;
  for (let index = 0; index < matches; index++) {
    const players = index % 2 === 0 ? ['a', 'b'] : ['b', 'a'];
    const { session } = createTestMatch(game, { players, seed: `${seed}-${index}` });
    const random = createRandom(`${seed}-agents-${index}`);
    while (session.status !== 'finished') {
      const [playerId] = session.activePlayers;
      if (playerId === undefined) break;
      const actions = session.getAvailableActions(playerId);
      const agent = playerId === 'a' ? a : b;
      const command = await agent.chooseCommand({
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

describe('the computer players', () => {
  it('Easy beats a random player', { timeout: 120_000 }, async () => {
    const wins = await countWins(easy, randomAgent, 40, 'easy');
    expect(wins).toBeGreaterThan(34);
  });

  it('Medium beats Easy', { timeout: 600_000 }, async () => {
    const wins = await countWins(medium, easy, 12, 'tune');
    expect(wins).toBeGreaterThan(8);
  });
});
