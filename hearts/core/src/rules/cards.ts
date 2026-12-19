import { type PlayerId } from '@boardgame-studio/sdk';
import { suitOf, type PlayingCard } from '@boardgame-studio/plugin-playing-cards/core';

export interface PlayedCard {
  readonly playerId: PlayerId;
  readonly card: PlayingCard;
}

interface Situation {
  /** The cards of the player, with the card that they want to play. */
  readonly hand: readonly PlayingCard[];
  readonly trick: readonly PlayedCard[];
  readonly heartsBroken: boolean;
}

/**
 * Explains why the player cannot play a card from their hand now. Returns `null` when they can.
 *
 * The rules and the list of available actions both use it, so they always agree.
 */
export function findProblem(
  card: PlayingCard,
  { hand, trick, heartsBroken }: Situation,
): { readonly code: string; readonly message: string } | null {
  const isFirstTrick = hand.length === 13;
  const [lead] = trick;
  if (lead) {
    const suit = suitOf(lead.card);
    if (suitOf(card) === suit) return null;
    if (hand.some((own) => suitOf(own) === suit)) {
      return {
        code: 'MUST_FOLLOW_SUIT',
        message: 'Play a card of the same suit as the first card.',
      };
    }
    if (isFirstTrick && getPoints([card]) > 0 && hand.some((own) => getPoints([own]) === 0)) {
      return {
        code: 'NO_POINTS_IN_FIRST_TRICK',
        message: 'You cannot play a card with points in the first trick.',
      };
    }
    return null;
  }
  if (isFirstTrick && card !== '2C') {
    return { code: 'MUST_LEAD_TWO_OF_CLUBS', message: 'Start the round with the two of clubs.' };
  }
  if (suitOf(card) === 'H' && !heartsBroken && hand.some((own) => suitOf(own) !== 'H')) {
    return { code: 'HEARTS_NOT_BROKEN', message: 'Nobody has played a heart yet.' };
  }
  return null;
}

/** A heart is worth 1 point, and the queen of spades is worth 13. */
export function getPoints(cards: readonly PlayingCard[]): number {
  return cards.reduce((sum, card) => sum + (card === 'QS' ? 13 : suitOf(card) === 'H' ? 1 : 0), 0);
}
