import { rankOf, type PlayingCard, type Rank } from '@boardgame-studio/plugin-playing-cards/core';

const PICTURES: Partial<Record<Rank, number>> = { T: 10, J: 12, Q: 13, K: 14 };
const ACE_LOW = 1;
const ACE_HIGH = 11;

/** Returns what the cards on the table must add up to. An ace with 11 also takes other aces. */
export function getValue(card: PlayingCard): number {
  const rank = rankOf(card);
  return rank === 'A' ? ACE_HIGH : (PICTURES[rank] ?? Number(rank));
}

/** Each ace on the table counts as 1 or 11, as the player likes. */
function getTableValues(card: PlayingCard): readonly number[] {
  return rankOf(card) === 'A' ? [ACE_LOW, ACE_HIGH] : [getValue(card)];
}

/** Says whether the cards can add up to the value. */
export function addsUpTo(cards: readonly PlayingCard[], value: number): boolean {
  let sums = [0];
  for (const card of cards) {
    sums = sums.flatMap((sum) => getTableValues(card).map((own) => sum + own));
  }
  return cards.length > 0 && sums.includes(value);
}

/**
 * Finds every set of cards that the played card can take. The cards of a set are sorted, so that the
 * same set is always the same command.
 */
export function findSets(table: readonly PlayingCard[], played: PlayingCard): PlayingCard[][] {
  const value = getValue(played);
  const found = new Map<string, PlayingCard[]>();
  const search = (start: number, rest: number, chosen: readonly PlayingCard[]) => {
    if (rest === 0) {
      // Two aces give the same set twice, as 1 and 11, and as 11 and 1.
      const set = [...chosen].sort();
      found.set(set.join(), set);
      return;
    }
    table.slice(start).forEach((card, index) => {
      for (const own of getTableValues(card)) {
        if (own <= rest) search(start + index + 1, rest - own, [...chosen, card]);
      }
    });
  };
  search(0, value, []);
  return [...found.values()];
}

/** The points of a card at the end of a deal. All cards together have 22 points. */
export function getCardPoints(card: PlayingCard): number {
  if (card === 'TD') return 2;
  if (card === '2C') return 1;
  return 'TJQKA'.includes(rankOf(card)) ? 1 : 0;
}
