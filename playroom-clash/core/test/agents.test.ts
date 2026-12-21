import { createRandom, type PlayerAgent, type PlayerId } from '@boardgame-studio/sdk';
import { createTestMatch } from '@boardgame-studio/core-testkit';
import { describe, expect, it } from 'vitest';
import { determinize, easy, evaluate, medium } from '../src/agents/index.js';
import game, { TERRAIN_IDS, type Command, type View } from '../src/rules/index.js';
import { changeHidden } from './helpers.js';

type Agent = PlayerAgent<View, Command>;
const randomAgent: Agent = { chooseCommand: ({ actions, random }) => random.pick(actions) };

/** Plays a match to the end and returns the winner. */
async function playMatch(agents: Record<PlayerId, Agent>, seed: string, terrain = 'rug') {
  const match = createTestMatch(game, { players: ['p1', 'p2'], seed, options: { terrain } });
  const random = createRandom(`${seed}-agents`);
  for (let moves = 0; !match.session.result && moves < 500; moves++) {
    const [playerId = ''] = match.session.activePlayers;
    const actions = match.session.getAvailableActions(playerId);
    const command = await agents[playerId]!.chooseCommand({
      view: match.view(playerId),
      playerId,
      actions,
      random,
    });
    expect(actions).toContainEqual(command);
    match.send(playerId, command);
  }
  return match.session.result?.winners[0];
}

describe('the agents', () => {
  it('guess hidden troops that fit the view', () => {
    const match = createTestMatch(game, { players: ['ana', 'boris'], seed: 'guess' });
    const view = match.view('ana');
    const guess = determinize(view, 'ana', createRandom('g'));
    expect(game.getPlayerView(guess, 'ana')).toEqual(view);
    const other = changeHidden(match.state, 'ana', createRandom('c'));
    expect(game.getPlayerView(other, 'ana')).toEqual(view);
  });

  it('value a won match at 1 and a lost one at 0', () => {
    const state = { ...createTestMatch(game, { players: ['ana', 'boris'] }).state, winner: 'ana' };
    expect(evaluate(state, 'ana')).toBe(1);
    expect(evaluate(state, 'boris')).toBe(0);
  });

  it('easy beats a random player from both seats', { timeout: 60_000 }, async () => {
    for (const [index, terrain] of TERRAIN_IDS.entries()) {
      expect(await playMatch({ p1: easy, p2: randomAgent }, `e${String(index)}`, terrain)).toBe(
        'p1',
      );
      expect(await playMatch({ p1: randomAgent, p2: easy }, `f${String(index)}`, terrain)).toBe(
        'p2',
      );
    }
  });

  it('medium plays legal moves to the end', { timeout: 60_000 }, async () => {
    expect(await playMatch({ p1: medium, p2: easy }, 'm1')).toBeDefined();
  });
});
