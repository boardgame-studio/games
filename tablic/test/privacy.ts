import type { PlayerId, Random } from '@boardgame-studio/game-sdk';
import type { PlayingCard } from '@boardgame-studio/playing-cards/rules';
import { shuffleHidden } from '@boardgame-studio/testkit';
import type { State } from '../src/rules/index.js';

/** The last play can be from the previous deal, so its cards can be hidden again. */
export function getHiddenCards({ deck, hands, play }: State, playerId: PlayerId): PlayingCard[] {
  const others = Object.keys(hands).filter((owner) => owner !== playerId);
  const known = play ? [play.card, ...play.taken] : [];
  return [...deck, ...others.flatMap((owner) => hands[owner] ?? [])].filter(
    (card) => !known.includes(card),
  );
}

/** Shuffles the deck and the hands of the others. */
export function changeHiddenCards(state: State, playerId: PlayerId, random: Random): State {
  const hidden = getHiddenCards({ ...state, play: null }, playerId);
  const exchange = shuffleHidden(hidden, random);
  return {
    ...state,
    deck: exchange(state.deck),
    hands: Object.fromEntries(
      Object.entries(state.hands).map(([owner, hand]) => [
        owner,
        owner === playerId ? hand : exchange(hand),
      ]),
    ),
  };
}
