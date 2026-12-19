import { h, type Attributes } from '@boardgame-studio/renderer-kit-dom';
import {
  rankOf,
  suitOf,
  type PlayingCard,
  type Rank,
  type Suit,
} from '@boardgame-studio/plugin-playing-cards/core';

const SUITS: Record<Suit, { readonly symbol: string; readonly name: string }> = {
  C: { symbol: '♣', name: 'clubs' },
  D: { symbol: '♦', name: 'diamonds' },
  H: { symbol: '♥', name: 'hearts' },
  S: { symbol: '♠', name: 'spades' },
};
const RANK_NAMES: Partial<Record<Rank, string>> = {
  T: '10',
  J: 'Jack',
  Q: 'Queen',
  K: 'King',
  A: 'Ace',
};

/** Returns a name such as "Queen of spades". */
export function nameCard(card: PlayingCard): string {
  const rank = rankOf(card);
  return `${RANK_NAMES[rank] ?? rank} of ${SUITS[suitOf(card)].name}`;
}

/**
 * The face of a card as an element: the rank and the suit in a corner and in the middle. Red suits
 * have the class `is-red`. `tag` is `button` for a card that the player can use.
 */
export function buildCard(
  card: PlayingCard,
  tag: 'button' | 'div' = 'div',
  attributes: Attributes = {},
): HTMLElement {
  const suit = suitOf(card);
  const rank = rankOf(card) === 'T' ? '10' : rankOf(card);
  const { symbol } = SUITS[suit];
  return h(
    tag,
    {
      class: `hc-card${suit === 'H' || suit === 'D' ? ' is-red' : ''}`,
      'aria-label': nameCard(card),
      'data-card': card,
      ...(tag === 'button' ? { type: 'button' } : { role: 'img' }),
      ...attributes,
    },
    h('span', { class: 'hc-corner', 'aria-hidden': 'true' }, rank, h('br'), symbol),
    h('span', { class: 'hc-pip', 'aria-hidden': 'true' }, symbol),
  );
}

/** The look of the cards. The size follows `--card-width`. */
export const CARD_STYLES = `
.hc-card {
  --card-width: 64px;
  position: relative;
  flex: none;
  width: var(--card-width);
  aspect-ratio: 5 / 7;
  padding: 0;
  border: 1px solid #c9c2b5;
  border-radius: calc(var(--card-width) * 0.1);
  background: #fdfaf5;
  color: #1f2933;
  font: 700 calc(var(--card-width) * 0.24) / 1 system-ui, sans-serif;
  box-shadow: 0 2px 4px rgb(0 0 0 / 35%);
}
.hc-card.is-red { color: #c0392b; }
.hc-corner { position: absolute; top: 6%; left: 8%; text-align: center; }
.hc-pip { position: absolute; inset: 0; display: grid; place-items: center; font-size: 1.9em; }
`;
