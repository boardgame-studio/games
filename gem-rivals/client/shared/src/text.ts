import {
  getCard,
  getRoyal,
  GEMS,
  type CardId,
  type Event,
  type JewelCard,
  type RoyalId,
  type Token,
  type WinReason,
  GOALS,
} from 'gem-rivals/rules';

export const TOKEN_NAMES: Readonly<Record<Token, string>> = {
  white: 'white gem',
  blue: 'blue gem',
  green: 'green gem',
  red: 'red gem',
  black: 'black gem',
  pearl: 'pearl',
  gold: 'gold',
};

export const count = (amount: number, word: string) =>
  `${String(amount)} ${word}${amount === 1 ? '' : 's'}`;

const ABILITIES = {
  turn: 'another turn',
  token: 'one more token of its color',
  steal: 'a token from the other player',
  privilege: 'a privilege',
} as const;

/** The kind of a card, such as "Level 2 red card". */
export function nameCard(card: JewelCard): string {
  const kind =
    card.color === null
      ? 'card without a bonus'
      : card.color === 'joker'
        ? 'joker'
        : `${card.color} card${card.bonus === 2 ? ' with a double bonus' : ''}`;
  return `Level ${String(card.level)} ${kind}`;
}

/** Everything on a card, for screen readers and as a tooltip. */
export function describeCard(id: CardId): string {
  const card = getCard(id);
  const parts = [nameCard(card)];
  if (card.points > 0) parts.push(count(card.points, 'point'));
  if (card.crowns > 0) parts.push(count(card.crowns, 'crown'));
  if (card.ability) parts.push(`gives ${ABILITIES[card.ability]}`);
  const cost = GEMS.filter((gem) => (card.cost[gem] ?? 0) > 0).map(
    (gem) => `${String(card.cost[gem] ?? 0)} ${gem}`,
  );
  return `${parts.join(', ')}. Costs ${cost.join(', ') || 'nothing'}`;
}

export function describeRoyal(id: RoyalId): string {
  const { points, ability } = getRoyal(id);
  return `Royal card, ${count(points, 'point')}${ability ? `, gives ${ABILITIES[ability]}` : ''}`;
}

/** A sentence about an event, for the screen reader and the last move. */
export function describeEvent(event: Event, nameOf: (id: string) => string): string | null {
  const name = nameOf(event.playerId);
  switch (event.type) {
    case 'TOKENS_TAKEN':
      return `${name} took ${event.tokens.map((token) => TOKEN_NAMES[token]).join(', ')}`;
    case 'CARD_RESERVED':
      return event.card
        ? `${name} reserved a ${nameCard(getCard(event.card)).toLowerCase()}`
        : `${name} reserved a card of level ${String(event.level)}`;
    case 'CARD_BOUGHT':
      return `${name} bought a ${nameCard(getCard(event.card)).toLowerCase()}`;
    case 'PRIVILEGE_USED':
      return `${name} used a privilege for a ${TOKEN_NAMES[event.token]}`;
    case 'BOARD_REFILLED':
      return `${name} refilled the board`;
    case 'TOKEN_STOLEN':
      return `${name} took a ${TOKEN_NAMES[event.token]} from ${nameOf(event.from)}`;
    case 'ROYAL_TAKEN':
      return `${name} took a royal card`;
    case 'GAME_WON':
      return `${name} wins with ${event.reason === 'color' ? 'one color' : event.reason}`;
    case 'PRIVILEGE_GIVEN':
    case 'TOKEN_RETURNED':
    case 'EXTRA_TURN':
      return null;
  }
}

/** The words of the banner at the end of the game: "You win!" and how. */
export function describeWin(
  winner: { readonly playerId: string; readonly reason: WinReason },
  me: string,
  name: string,
): { readonly title: string; readonly detail: string; readonly isMine: boolean } {
  const isMine = winner.playerId === me;
  const detail = {
    points: `${String(GOALS.points)} points`,
    crowns: `${String(GOALS.crowns)} crowns`,
    color: `${String(GOALS.color)} points in one color`,
  }[winner.reason];
  return { title: isMine ? 'You win!' : `${name} wins`, detail: `With ${detail}.`, isMine };
}
