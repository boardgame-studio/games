import type { PlayerId, Random } from '@boardgame-studio/sdk';
import type { PlayingCard } from '@boardgame-studio/plugin-playing-cards/core';
import { shuffleHidden } from '@boardgame-studio/core-testkit';
import type { State } from '../src/rules/index.js';

/** Returns the cards in other hands, without those that the player passed on and still knows. */
export function getHiddenCards(
  { hands, passes, phase, lastTrick }: State,
  playerId: PlayerId,
): PlayingCard[] {
  // The last trick can be from the previous round, so its cards can be hidden again.
  const known = (lastTrick?.cards ?? []).map(({ card }) => card);
  if (phase.name === 'PLAY') known.push(...(passes[playerId] ?? []));
  return Object.keys(hands)
    .filter((owner) => owner !== playerId)
    .flatMap((owner) => hands[owner] ?? [])
    .filter((card) => !known.includes(card));
}

/** Deals the hidden cards again. The two of clubs stays, because its owner leads the first trick. */
export function changeHiddenCards(state: State, playerId: PlayerId, random: Random): State {
  const hidden = getHiddenCards({ ...state, lastTrick: null }, playerId).filter(
    (card): boolean => card !== '2C',
  );
  const exchange = shuffleHidden(hidden, random);
  const hands = Object.fromEntries(
    Object.entries(state.hands).map(([owner, hand]) => [
      owner,
      owner === playerId ? hand : exchange(hand),
    ]),
  );
  return { ...state, hands };
}
