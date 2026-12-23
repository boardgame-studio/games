import {
  defineBots,
  type Bot,
  type PlayerChoice,
} from '@boardgame-studio/sdk';
import {
  getCard,
  getPayment,
  getRoyal,
  GEMS,
  MAX_TOKENS,
  type CardId,
  type Command,
  type Gem,
  type JewelCard,
  type SeatView,
  type Token,
  type View,
} from '../rules/index.js';

type Choice = PlayerChoice<View, Command>;

/** How much a card is worth to the player. Points and crowns win; bonuses make later cards cheap. */
function getWorth(card: JewelCard): number {
  const ability = card.ability === 'turn' ? 2 : card.ability === null ? 0 : 1;
  return card.points * 3 + card.crowns * 2 + card.bonus * 2 + ability;
}

/** The tokens that the player still needs for a card, after bonuses and own tokens. */
function getMissing(card: JewelCard, seat: SeatView): Partial<Record<Gem, number>> {
  const missing: Partial<Record<Gem, number>> = {};
  for (const gem of GEMS) {
    const bonus = gem === 'pearl' ? 0 : seat.bonuses[gem];
    const need = Math.max(0, (card.cost[gem] ?? 0) - bonus - seat.tokens[gem]);
    if (need > 0) missing[gem] = need;
  }
  return missing;
}

const total = (values: Partial<Record<string, number>>) =>
  Object.values(values).reduce<number>((sum, value) => sum + (value ?? 0), 0);

/** The open or reserved card that is worth most for the tokens that are still missing. */
function findTarget({ view, playerId }: Choice): JewelCard | null {
  const seat = view.seats[playerId];
  if (!seat) return null;
  const ids: CardId[] = [
    ...[1, 2, 3].flatMap((level) => view.pyramid[level as 1 | 2 | 3]),
    ...seat.reserved.map(({ id }) => id),
  ].filter((id): id is CardId => id !== null);
  let best: { card: JewelCard; score: number } | null = null;
  for (const id of ids) {
    const card = getCard(id);
    if (card.color === 'joker' && seat.cards.every(({ color }) => color === null)) continue;
    const missing = total(getMissing(card, seat)) - seat.tokens.gold;
    const score = getWorth(card) / (1 + Math.max(0, missing));
    if (!best || score > best.score) best = { card, score };
  }
  return best?.card ?? null;
}

function pickBest<Item>(items: readonly Item[], score: (item: Item) => number): Item | undefined {
  let best: Item | undefined;
  let bestScore = -Infinity;
  for (const item of items) {
    const value = score(item);
    if (value > bestScore) [best, bestScore] = [item, value];
  }
  return best;
}

/**
 * Buys the best card that it can pay for. Otherwise it takes the tokens for the best card in reach,
 * reserves a card, or refills the board.
 */
export const greedy: Bot<View, Command> = {
  chooseCommand(choice) {
    const { view, actions, playerId, random } = choice;
    const seat = view.seats[playerId];
    const first = actions[0];
    if (!seat || !first) throw new Error('The greedy player has nothing to do.');
    const target = findTarget(choice);
    const missing = target ? getMissing(target, seat) : {};
    const usefulness = (token: Token) =>
      token === 'gold' ? 1.5 : (missing[token] ?? 0) > 0 ? 2 : 0.5;

    if (view.step) {
      switch (view.step.type) {
        case 'TAKE_TOKEN':
          return first;
        case 'STEAL':
          return (
            pickBest(actions, (action) =>
              action.type === 'STEAL' ? usefulness(action.token) : 0,
            ) ?? first
          );
        case 'CHOOSE_ROYAL':
          return (
            pickBest(actions, (action) =>
              action.type === 'CHOOSE_ROYAL' ? getRoyal(action.royal).points : 0,
            ) ?? first
          );
        case 'DISCARD':
          return (
            pickBest(actions, (action) =>
              action.type === 'DISCARD' ? -usefulness(action.token) : 0,
            ) ?? first
          );
      }
    }

    const purchases = actions.filter((action) => action.type === 'BUY');
    const purchase = pickBest(purchases, (action) => {
      const card = getCard(action.card);
      const paid = getPayment(card, seat);
      return getWorth(card) - (paid?.gold ?? 0) * 0.5;
    });
    if (purchase) return purchase;

    const room = MAX_TOKENS - seat.tokenCount;
    const takes = actions.filter((action) => action.type === 'TAKE');
    const take = pickBest(takes, (action) => {
      const tokens = action.spaces.map((space) => view.board[space] ?? 'gold');
      const gain = tokens.reduce((sum, token) => sum + usefulness(token), 0);
      const isSame = tokens.length === 3 && tokens.every((token) => token === tokens[0]);
      const pearls = tokens.filter((token) => token === 'pearl').length;
      const gift = isSame || pearls === 2 ? 1 : 0;
      const over = Math.max(0, tokens.length - room);
      return gain - gift - over * 2 + random.integer(0, 9) * 0.01;
    });
    const reserves = actions.filter(
      (action) => action.type === 'RESERVE' || action.type === 'RESERVE_FROM_DECK',
    );
    const reserve = pickBest(reserves, (action) =>
      action.type === 'RESERVE' ? getWorth(getCard(action.card)) : 2,
    );
    const takeWorth = take
      ? take.spaces.reduce((sum, space) => sum + usefulness(view.board[space] ?? 'gold'), 0)
      : 0;
    if (take && (takeWorth >= 2 || !reserve)) return take;
    if (reserve) return reserve;
    return (
      actions.find((action) => action.type === 'REFILL') ??
      actions.find((action) => action.type === 'PASS') ??
      first
    );
  },
};

export default defineBots([
  {
    id: 'greedy',
    name: 'Greedy',
    description: 'Buys the best card it can pay for, and collects tokens for the next one.',
    bot: greedy,
  },
]);
