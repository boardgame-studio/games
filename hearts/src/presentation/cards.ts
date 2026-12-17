import {
  rankOf,
  RANKS,
  suitOf,
  type PlayingCard,
  type Rank,
  type Suit,
} from '@boardgame-studio/game-sdk';
import type { CardFace } from '@boardgame-studio/presentation-contract';

const SUITS: Record<
  Suit,
  { readonly symbol: string; readonly name: string; readonly color: string }
> = {
  C: { symbol: '♣', name: 'clubs', color: '#1f2933' },
  D: { symbol: '♦', name: 'diamonds', color: '#c0392b' },
  S: { symbol: '♠', name: 'spades', color: '#1f2933' },
  H: { symbol: '♥', name: 'hearts', color: '#c0392b' },
};
/** Black and red suits alternate, so that they are easy to tell apart in a hand. */
const SUIT_ORDER = Object.keys(SUITS) as Suit[];

const RANK_NAMES: Partial<Record<Rank, string>> = {
  T: '10',
  J: 'Jack',
  Q: 'Queen',
  K: 'King',
  A: 'Ace',
};

export function getFace(card: PlayingCard): CardFace {
  const { symbol, color } = SUITS[suitOf(card)];
  const rank = rankOf(card);
  return { text: rank === 'T' ? '10' : rank, symbol, color, background: '#fdfaf5' };
}

/** Returns a name such as "Queen of spades". */
export function getCardName(card: PlayingCard): string {
  const rank = rankOf(card);
  return `${RANK_NAMES[rank] ?? rank} of ${SUITS[suitOf(card)].name}`;
}

export function sortForHand(cards: readonly PlayingCard[]): PlayingCard[] {
  const order = (card: PlayingCard) =>
    SUIT_ORDER.indexOf(suitOf(card)) * RANKS.length + RANKS.indexOf(rankOf(card));
  return [...cards].sort((a, b) => order(a) - order(b));
}
