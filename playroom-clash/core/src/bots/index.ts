import {
  defineBots,
  type Bot,
  type PlayerChoice,
  type PlayerId,
  type Random,
} from '@boardgame-studio/sdk';
import { createSearchBot, type SearchModel } from '@boardgame-studio/plugin-ismcts/core';
import game, {
  headquartersOf,
  holderOf,
  isLinkedHome,
  otherPlayer,
  TERRAINS,
  type Command,
  type Kind,
  type State,
  type View,
} from '../rules/index.js';

type Choice = PlayerChoice<View, Command>;

/**
 * Fills in what the player does not know, from the troops whose place is unknown: the other rack,
 * both reserves and the troops in the box.
 */
export function determinize(view: View, playerId: PlayerId, random: Random): State {
  const other = otherPlayer(view, playerId);
  const theirs = random.shuffle(view.unknown[other] ?? []);
  const mine = random.shuffle(view.unknown[playerId] ?? []);
  const take = (pool: Kind[], count: number) => pool.splice(0, Math.max(count, 0));
  const otherRack = take(theirs, view.rackSizes[other] ?? 0);
  const otherReserve = take(theirs, view.reserveSizes[other] ?? 0);
  const myReserve = take(mine, view.reserveSizes[playerId] ?? 0);
  return {
    players: view.players,
    terrain: view.terrain,
    specials: view.specials,
    turn: view.turn,
    board: view.board,
    racks: { [playerId]: view.rack, [other]: otherRack },
    reserves: { [playerId]: myReserve, [other]: otherReserve },
    removed: { [playerId]: mine, [other]: theirs },
    discard: view.discard,
    medals: view.medals,
    claimed: view.claimed,
    tasks: view.tasks,
    lastMover: view.lastMover,
    winner: view.winner,
    end: view.end,
  };
}

const sigmoid = (value: number) => 1 / (1 + Math.exp(-value));

/** Whether a player could put a troop on the enemy headquarters now. */
function threatens(state: State, player: PlayerId): boolean {
  const target = headquartersOf(state, otherPlayer(state, player));
  return (state.racks[player]?.length ?? 0) > 0 && isLinkedHome(state, player, target);
}

/** How good a state is for a player, from 0 to 1. */
export function evaluate(state: State, playerId: PlayerId): number {
  if (state.winner !== null) return state.winner === playerId ? 1 : 0;
  const other = otherPlayer(state, playerId);
  const [active] = game.getActivePlayers(state);
  // A threat on a headquarters decides the match when its player moves next.
  if (active === playerId && threatens(state, playerId)) return 0.97;
  if (active === other && threatens(state, other)) return 0.03;
  const terrain = TERRAINS[state.terrain];
  let score = (2.2 * ((state.medals[playerId] ?? 0) - (state.medals[other] ?? 0))) / terrain.goal;
  for (const region of terrain.regions) {
    if (state.claimed[region.id] !== undefined) continue;
    const held = (player: PlayerId) =>
      region.border.filter((place) => holderOf(state, place) === player).length;
    const [mine, theirs] = [held(playerId), held(other)];
    // A region that both players touch is blocked for now.
    if (theirs === 0) score += (0.25 * region.medals * mine * mine) / 16;
    if (mine === 0) score -= (0.25 * region.medals * theirs * theirs) / 16;
  }
  for (const stack of Object.values(state.board)) {
    const top = stack.at(-1);
    if (!top) continue;
    const value = 0.05 + (top.kind === 0 ? 0.01 : top.kind * 0.01);
    score += top.owner === playerId ? value : -value;
  }
  score += 0.04 * ((state.racks[playerId]?.length ?? 0) - (state.racks[other]?.length ?? 0));
  if (threatens(state, playerId)) score += 0.4;
  if (threatens(state, other)) score -= 0.4;
  return sigmoid(score);
}

/** A quick policy for the simulations: take a headquarters, else mostly place a troop. */
function playout({
  state,
  playerId,
  actions,
  random,
}: {
  readonly state: State;
  readonly playerId: PlayerId;
  readonly actions: readonly Command[];
  readonly random: Random;
}): Command {
  const target = headquartersOf(state, otherPlayer(state, playerId));
  const win = actions.find((action) => action.type === 'PLACE' && action.base === target);
  if (win) return win;
  const places = actions.filter(({ type }) => type !== 'DRAW' && type !== 'SKIP');
  if (places.length > 0 && random.integer(0, 9) < 7) return random.pick(places);
  return random.pick(actions);
}

export const searchModel: SearchModel<State, Command, View> = {
  game: {
    getActivePlayers: (state) => game.getActivePlayers(state),
    transition: (state, command, context) => game.transition(state, command, context),
    getPlayerView: (state, playerId) => game.getPlayerView(state, playerId),
    getAvailableActions: (view, playerId) => game.getAvailableActions?.(view, playerId) ?? [],
    getGameResult: (state) => game.getGameResult(state),
  },
  determinize,
  playout,
  evaluate: (state, players) => Object.fromEntries(players.map((id) => [id, evaluate(state, id)])),
};

/** Tries each command on one guess of the hidden troops, and keeps the best for now. */
export function chooseGreedy({ view, playerId, actions, random }: Choice): Command {
  const state = determinize(view, playerId, random);
  let best: Command | undefined;
  let bestScore = -Infinity;
  for (const command of actions) {
    const result = game.transition(state, command, { playerId, random });
    if (!result.ok) continue;
    const score = evaluate(result.state, playerId) + random.integer(0, 99) / 100_000;
    if (score > bestScore) {
      best = command;
      bestScore = score;
    }
  }
  return best ?? actions[0] ?? { type: 'DRAW' };
}

/** Plays the best move for now, without looking ahead. */
export const easy: Bot<View, Command> = { chooseCommand: chooseGreedy };

/**
 * Looks a few moves ahead in a few hundred short simulations. The simulations stop early and let
 * `evaluate` judge: long random playouts drown out what the evaluation knows (#8).
 */
export const medium = createSearchBot(searchModel, { iterations: 200, maxDepth: 4 });

/** Looks a little further ahead, in three times as many simulations. */
export const hard = createSearchBot(searchModel, { iterations: 600, maxDepth: 6 });

export default defineBots([
  {
    id: 'easy',
    name: 'Easy',
    description: 'Plays the best move for now, without looking ahead.',
    bot: easy,
  },
  {
    id: 'medium',
    name: 'Medium',
    description: 'Looks a few moves ahead before each move.',
    bot: medium,
  },
  {
    id: 'hard',
    name: 'Hard',
    description: 'Looks further ahead, and takes longer.',
    bot: hard,
  },
]);
