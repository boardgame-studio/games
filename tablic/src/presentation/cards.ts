import { rankOf, suitOf, type PlayingCard, type Rank, type Suit } from '@boardgame-studio/game-sdk';
import type { CardFace } from '@boardgame-studio/presentation-contract';

const RED = '#c0392b';
const BLACK = '#1f2933';
const SUITS: Record<
  Suit,
  { readonly symbol: string; readonly name: string; readonly color: string }
> = {
  C: { symbol: '♣', name: 'clubs', color: BLACK },
  D: { symbol: '♦', name: 'diamonds', color: RED },
  H: { symbol: '♥', name: 'hearts', color: RED },
  S: { symbol: '♠', name: 'spades', color: BLACK },
};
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
