import type { PlayerId, PlayingCard, Random } from '@boardgame-studio/game-sdk';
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
  const shuffled = random.shuffle(hidden);
  const replacement = new Map(hidden.map((card, index) => [card, shuffled[index] ?? card]));
  const replace = (cards: readonly PlayingCard[]) =>
    cards.map((card) => replacement.get(card) ?? card);
  return {
    ...state,
    deck: replace(state.deck),
    hands: Object.fromEntries(
      Object.entries(state.hands).map(([owner, hand]) => [
        owner,
        owner === playerId ? hand : replace(hand),
      ]),
    ),
  };
}
