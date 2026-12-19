import {
  rankOf,
  RANKS,
  suitOf,
  type PlayingCard,
  type Suit,
} from '@boardgame-studio/plugin-playing-cards/core';

/** Black and red suits alternate, so that they are easy to tell apart in a hand. */
const SUIT_ORDER: readonly Suit[] = ['C', 'D', 'S', 'H'];

export function sortForHand(cards: readonly PlayingCard[]): PlayingCard[] {
  const order = (card: PlayingCard) =>
    SUIT_ORDER.indexOf(suitOf(card)) * RANKS.length + RANKS.indexOf(rankOf(card));
  return [...cards].sort((a, b) => order(a) - order(b));
}
