import {
  defineBots,
  type GameResult,
  type Bot,
  type PlayerChoice,
  type PlayerId,
  type Random,
} from '@boardgame-studio/sdk';
import { createSearchBot, type SearchModel } from '@boardgame-studio/plugin-ismcts/core';
import game, {
  applyLegal,
  getFrontStrength,
  getSituation,
  getWithdrawalPoints,
  MODES,
  otherPlayer,
  type CardId,
  type Command,
  type State,
  type Task,
  type View,
} from '../rules/index.js';

type Choice = PlayerChoice<View, Command>;

/** A state for the search: it stops at the end of the battle that was being played. */
type SearchState = State & { readonly stopAt: number };

/**
 * Fills in what the player does not know: the cards in the other hand, the other player's
 * face-down cards, and the deck, from the cards whose place is unknown.
 */
export function determinize(view: View, playerId: PlayerId, random: Random): SearchState {
  const other = view.players.find((id) => id !== playerId) ?? playerId;
  const pool = random.shuffle(view.unknown);
  const take = (): CardId => pool.pop() ?? 'sky-6';
  const known = view.revealed[other] ?? [];
  const hidden = (view.handSizes[other] ?? 0) - known.length;
  const otherHand = [...known, ...Array.from({ length: hidden }, take)];
  let nextUid = 1;
  const fronts = view.fronts.map((table) => ({
    front: table.front,
    supplies: table.supplies,
    stacks: Object.fromEntries(
      Object.entries(table.stacks).map(([owner, stack]) => [
        owner,
        stack.map((item) => {
          nextUid = Math.max(nextUid, item.uid + 1);
          return { uid: item.uid, faceUp: item.faceUp, card: item.card ?? take() };
        }),
      ]),
    ),
  }));
  const tasks = view.tasks.map((task): Task => {
    if (task.kind !== 'step') return task;
    const { step } = task;
    if ((step.type === 'place' || step.type === 'exchange') && step.card === null) {
      return { kind: 'step', step: { ...step, card: take() } };
    }
    return task;
  });
  return {
    mode: view.mode,
    players: view.players,
    battle: view.battle,
    first: view.first,
    turn: view.turn,
    scores: view.scores,
    fronts,
    hands: { [playerId]: view.hand, [other]: otherHand },
    deck: pool,
    revealed: Object.values(view.revealed).flat(),
    paradrop: view.paradrop,
    forced: view.forced,
    tasks,
    nextUid,
    history: view.history,
    winner: view.winner,
    stopAt: view.history.length,
  };
}

const sigmoid = (value: number) => 1 / (1 + Math.exp(-value));

/**
 * How good a state is for a player, from 0 to 1. A finished battle counts by its points; an open
 * battle by how likely the player is to hold enough fronts.
 */
export function evaluate(state: State, playerId: PlayerId, since: number): number {
  if (state.winner !== null) return state.winner === playerId ? 1 : 0;
  const record = state.history[since];
  if (record) {
    const share = 0.5 + (0.5 * record.points) / 6;
    return record.winner === playerId ? share : 1 - share;
  }
  const other = otherPlayer(state, playerId);
  const tie = state.first === playerId ? 0.5 : -0.5;
  const held = state.fronts.reduce((sum, _table, front) => {
    const margin =
      getFrontStrength(state.fronts, state.mode, playerId, front) -
      getFrontStrength(state.fronts, state.mode, other, front);
    return sum + sigmoid((margin + tie) / 3);
  }, 0);
  const cards = (state.hands[playerId]?.length ?? 0) - (state.hands[other]?.length ?? 0);
  const chance = sigmoid(2.5 * (held - (MODES[state.mode].toWin - 0.5)) + 0.15 * cards);
  // An open battle may still turn, so it counts a little less than a finished one.
  return 0.5 + 0.8 * (chance - 0.5);
}

/**
 * The rules for the search. It plays thousands of moves for one decision and takes each from the
 * list of legal ones, so it neither checks them again nor builds whole views.
 */
const searchGame: SearchModel<SearchState, Command, View>['game'] = {
  getActivePlayers: (state) =>
    state.history.length > state.stopAt ? [] : game.getActivePlayers(state),
  transition: (state, command, context) => {
    const result = applyLegal(state, command, context);
    return result.ok ? { ...result, state: { ...result.state, stopAt: state.stopAt } } : result;
  },
  // The search only lists the legal commands from it, and for that a situation is enough.
  getPlayerView: (state, playerId) => getSituation(state, playerId) as View,
  getAvailableActions: (view, playerId) => game.getAvailableActions?.(view, playerId) ?? [],
  getGameResult: (state): GameResult | null =>
    state.history.length > state.stopAt && state.winner === null ? null : game.getGameResult(state),
};

/** A quick policy for the simulations: no withdrawals, and mostly cards face up where they fit. */
function playout({
  actions,
  random,
}: {
  readonly actions: readonly Command[];
  readonly random: Random;
}): Command {
  const plays = actions.filter(({ type }) => type !== 'WITHDRAW');
  const deploys = plays.filter(({ type }) => type === 'DEPLOY');
  if (deploys.length > 0 && random.integer(0, 9) < 7) return random.pick(deploys);
  return random.pick(plays.length > 0 ? plays : actions);
}

export const searchModel: SearchModel<SearchState, Command, View> = {
  game: searchGame,
  determinize,
  playout,
  evaluate: (state, players) =>
    Object.fromEntries(players.map((id) => [id, evaluate(state, id, state.stopAt)])),
};

/**
 * Tries each command on one guess of the hidden cards and keeps the best. It withdraws when the
 * battle looks lost and a withdrawal costs less.
 */
export function chooseGreedy({ view, playerId, actions, random }: Choice): Command {
  const state = determinize(view, playerId, random);
  const since = view.history.length;
  let best: Command | undefined;
  let bestScore = -Infinity;
  for (const command of actions) {
    if (command.type === 'WITHDRAW') continue;
    const result = game.transition(state, command, { playerId, random });
    if (!result.ok) continue;
    const score = evaluate(result.state, playerId, since) + random.integer(0, 99) / 100_000;
    if (score > bestScore) {
      best = command;
      bestScore = score;
    }
  }
  const withdraw = actions.find(({ type }) => type === 'WITHDRAW');
  if (withdraw) {
    const role = view.first === playerId ? 'first' : 'second';
    const points = getWithdrawalPoints(view.mode, role, view.hand.length);
    const kept = 0.5 - (0.5 * points) / 6;
    // The guess of an open battle is rough, so it withdraws only when the battle looks clearly lost.
    if (!best || (bestScore < 0.2 && kept > bestScore)) return withdraw;
  }
  return best ?? actions[0] ?? { type: 'WITHDRAW' };
}

/** Plays the best move for now, without looking ahead. */
export const easy: Bot<View, Command> = { chooseCommand: chooseGreedy };

/** Plays a few hundred quick battles before each move. */
export const medium = createSearchBot(searchModel, { iterations: 300 });

/** Plays many more quick battles, and takes longer. */
export const hard = createSearchBot(searchModel, { iterations: 1500 });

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
    description: 'Tries a few hundred quick games before each move.',
    bot: medium,
  },
  {
    id: 'hard',
    name: 'Hard',
    description: 'Tries many more quick games, and takes longer.',
    bot: hard,
  },
]);
