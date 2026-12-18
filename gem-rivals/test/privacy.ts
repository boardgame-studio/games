import type { PlayerId, Random } from '@boardgame-studio/game-sdk';
import { shuffleHidden } from '@boardgame-studio/testkit';
import { getCard, LEVELS, type CardId, type Level, type State } from '../src/rules/index.js';

/** The cards that the other player reserved from a deck. */
function getOthersHidden(state: State, playerId: PlayerId): CardId[] {
  return Object.entries(state.seats).flatMap(([owner, { reserved }]) =>
    owner === playerId ? [] : reserved.filter(({ isPublic }) => !isPublic).map(({ id }) => id),
  );
}

/** The decks, and the cards that the other player reserved from them. */
export function getHiddenCards(state: State, playerId: PlayerId): CardId[] {
  return [...LEVELS.flatMap((level) => state.decks[level]), ...getOthersHidden(state, playerId)];
}

/**
 * Exchanges the hidden cards of each level. The player sees the level of a hidden reserved card,
 * so the cards stay in their level.
 */
export function changeHiddenCards(state: State, playerId: PlayerId, random: Random): State {
  const hidden = getHiddenCards(state, playerId);
  const exchanges = Object.fromEntries(
    LEVELS.map((level) => [
      level,
      shuffleHidden(
        hidden.filter((id) => getCard(id).level === level),
        random,
      ),
    ]),
  ) as Record<Level, (cards: readonly CardId[]) => CardId[]>;
  const exchange = (id: CardId) => exchanges[getCard(id).level]([id])[0] ?? id;
  const others = new Set(getOthersHidden(state, playerId));
  return {
    ...state,
    decks: {
      1: exchanges[1](state.decks[1]),
      2: exchanges[2](state.decks[2]),
      3: exchanges[3](state.decks[3]),
    },
    seats: Object.fromEntries(
      Object.entries(state.seats).map(([owner, seat]) => [
        owner,
        {
          ...seat,
          reserved: seat.reserved.map((reserved) =>
            others.has(reserved.id) ? { ...reserved, id: exchange(reserved.id) } : reserved,
          ),
        },
      ]),
    ),
  };
}
