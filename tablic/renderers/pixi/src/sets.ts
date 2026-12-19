import { rankOf, type PlayingCard } from '@boardgame-studio/plugin-playing-cards/core';
import { getValue } from 'tablic/rules';

/** Each ace on the table counts as 1 or 11, as the player likes. */
const tableValues = (card: PlayingCard) => (rankOf(card) === 'A' ? [1, 11] : [getValue(card)]);

/**
 * The sets of table cards that a card from the hand could take, only to light them up while the
 * player drags the card over the table. The core decides what is taken: after the card is played,
 * its `TAKE` commands are the sets that count.
 */
export function previewSets(table: readonly PlayingCard[], played: PlayingCard): PlayingCard[][] {
  const found = new Map<string, PlayingCard[]>();
  const search = (start: number, rest: number, chosen: readonly PlayingCard[]) => {
    if (rest === 0) {
      const set = [...chosen].sort();
      found.set(set.join(), set);
      return;
    }
    table.slice(start).forEach((card, index) => {
      for (const value of tableValues(card)) {
        if (value <= rest) search(start + index + 1, rest - value, [...chosen, card]);
      }
    });
  };
  search(0, getValue(played), []);
  return [...found.values()];
}
