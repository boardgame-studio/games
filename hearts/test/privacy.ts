import type { PlayerId, PlayingCard, Random } from '@boardgame-studio/game-sdk';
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
  const shuffled = random.shuffle(hidden);
  const replacement = new Map(hidden.map((card, index) => [card, shuffled[index] ?? card]));
  const hands = Object.fromEntries(
    Object.entries(state.hands).map(([owner, hand]) => [
      owner,
      owner === playerId ? hand : hand.map((card) => replacement.get(card) ?? card),
    ]),
  );
  return { ...state, hands };
}
