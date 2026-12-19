/** The six fronts. Three of them come from the base game, and three from the expansion. */
export const FRONTS = ['sky', 'ground', 'sea', 'council', 'market', 'shadows'] as const;
export type Front = (typeof FRONTS)[number];

export const FRONT_NAMES: Readonly<Record<Front, string>> = {
  sky: 'Sky',
  ground: 'Ground',
  sea: 'Sea',
  council: 'Council',
  market: 'Market',
  shadows: 'Shadows',
};

/**
 * What a card does when it is face up. An instant ability works once, when the card is played or
 * flipped face up. An ongoing ability works as long as the card is face up, also when it is
 * covered.
 */
export type Ability =
  | 'escort'
  | 'paradrop'
  | 'flank'
  | 'airfield'
  | 'interceptor'
  | 'reserves'
  | 'ambush'
  | 'barrage'
  | 'sabotage'
  | 'ferry'
  | 'mobilize'
  | 'recall'
  | 'minefield'
  | 'sacrifice'
  | 'courier'
  | 'bargain'
  | 'exchange'
  | 'salvage'
  | 'trade-route'
  | 'levy'
  | 'stockpile'
  | 'mimic'
  | 'spy-ring'
  | 'disarm'
  | 'watch';

export const ONGOING: ReadonlySet<Ability> = new Set([
  'escort',
  'airfield',
  'interceptor',
  'barrage',
  'mobilize',
  'minefield',
  'courier',
  'trade-route',
  'spy-ring',
]);

export type CardId = `${Front}-${1 | 2 | 3 | 4 | 5 | 6}`;

export interface Card {
  readonly id: CardId;
  readonly front: Front;
  readonly strength: number;
  readonly name: string;
  /** `null` for the strongest card of each front, which has no ability. */
  readonly ability: Ability | null;
  readonly text: string;
  /** The name of the card in the original game, for reference only. */
  readonly original: string;
}

type Row = readonly [name: string, ability: Ability | null, text: string, original: string];

/** The cards of each front, from strength 1 to 6. */
const ROWS: Readonly<Record<Front, readonly Row[]>> = {
  sky: [
    ['Escort', 'escort', '+3 strength in each adjacent front.', 'Support'],
    [
      'Paradrop',
      'paradrop',
      'The next time you play a card, you may play it face up to another front.',
      'Air Drop',
    ],
    ['Flyby', 'flank', 'Flip an uncovered card in an adjacent front.', 'Maneuver'],
    [
      'Airfield',
      'airfield',
      'You may play cards of strength 3 or less face up to other fronts.',
      'Aerodrome',
    ],
    [
      'Interceptor',
      'interceptor',
      'A card played face down by anyone is destroyed.',
      'Containment',
    ],
    ['Squadron', null, '', 'Heavy Bombers'],
  ],
  ground: [
    [
      'Reserves',
      'reserves',
      'Draw a card and play it face down to an adjacent front.',
      'Reinforce',
    ],
    ['Sniper', 'ambush', 'Flip any uncovered card.', 'Ambush'],
    ['Flank', 'flank', 'Flip an uncovered card in an adjacent front.', 'Maneuver'],
    ['Barrage', 'barrage', 'All cards that this card covers have strength 4.', 'Cover Fire'],
    [
      'Sabotage',
      'sabotage',
      'You, then your opponent, flip one of your own uncovered cards.',
      'Disrupt',
    ],
    ['Battalion', null, '', 'Heavy Tanks'],
  ],
  sea: [
    ['Ferry', 'ferry', 'You may move one of your cards to another front.', 'Transport'],
    ['Mobilize', 'mobilize', 'All your face-down cards have strength 4.', 'Escalation'],
    ['Raid', 'flank', 'Flip an uncovered card in an adjacent front.', 'Maneuver'],
    [
      'Recall',
      'recall',
      'You may return one of your face-down cards to your hand. If you do, play a card.',
      'Redeploy',
    ],
    [
      'Minefield',
      'minefield',
      'A card played to an adjacent front that already has 3 or more cards is destroyed.',
      'Blockade',
    ],
    ['Fleet', null, '', 'Super Battleship'],
  ],
  council: [
    [
      'Sacrifice',
      'sacrifice',
      'You may destroy another card of yours. If you do, destroy any uncovered card.',
      'Relinquish',
    ],
    [
      'Courier',
      'courier',
      'After you play a card to an adjacent front, you may move this card onto it.',
      'Envoy',
    ],
    ['Persuade', 'flank', 'Flip an uncovered card in an adjacent front.', 'Manipulate'],
    [
      'Bargain',
      'bargain',
      'You may reveal a card from your hand to flip an uncovered card that is not stronger.',
      'Leverage',
    ],
    [
      'Exchange',
      'exchange',
      'Draw a card. Give it away and draw another, or keep it and your opponent draws one.',
      'Give & Take',
    ],
    ['Summit', null, '', 'Diplomacy 6'],
  ],
  market: [
    [
      'Salvage',
      'salvage',
      'Choose an uncovered card of yours. Gain supplies there equal to its strength, then flip it.',
      'Retrofit',
    ],
    [
      'Trade Route',
      'trade-route',
      'You may play cards face up to other fronts. Your opponent gains 1 supply there.',
      'Supply Lines',
    ],
    ['Bribe', 'flank', 'Flip an uncovered card in an adjacent front.', 'Manipulate'],
    [
      'Levy',
      'levy',
      "You may reveal a card from your hand to gain 2 supplies in that card's front.",
      'Requisition',
    ],
    [
      'Stockpile',
      'stockpile',
      'Gain 2 supplies in any front. Then your opponent gains 2 in another front.',
      'Arms Race',
    ],
    ['Treasury', null, '', 'Economics 6'],
  ],
  shadows: [
    ['Mimic', 'mimic', 'Use the instant ability of any uncovered face-up card.', 'Incite'],
    [
      'Spy Ring',
      'spy-ring',
      '+3 strength here for each of your face-down cards in adjacent fronts.',
      'Spy Network',
    ],
    ['Whisper', 'flank', 'Flip an uncovered card in an adjacent front.', 'Manipulate'],
    [
      'Disarm',
      'disarm',
      'Name a card. If your opponent holds it, they reveal it and must play it face down next.',
      'Neutralize',
    ],
    [
      'Watch',
      'watch',
      'Your opponent reveals a card. You may reveal a weaker one to flip any face-up card.',
      'Surveil',
    ],
    ['Spymaster', null, '', 'Intelligence 6'],
  ],
};

export const CARDS: readonly Card[] = FRONTS.flatMap((front) =>
  ROWS[front].map(([name, ability, text, original], index): Card => ({
    id: `${front}-${index + 1}` as CardId,
    front,
    strength: index + 1,
    name,
    ability,
    text,
    original,
  })),
);

const BY_ID = new Map(CARDS.map((card) => [card.id, card]));

export function getCard(id: CardId): Card {
  const card = BY_ID.get(id);
  if (!card) throw new Error(`There is no card "${id}".`);
  return card;
}

export function isCardId(value: string): value is CardId {
  return BY_ID.has(value as CardId);
}

export function isInstant(ability: Ability | null): ability is Ability {
  return ability !== null && !ONGOING.has(ability);
}

/** The number of fronts and cards in each mode. */
export const MODES = {
  standard: { fronts: 3, hand: 6, target: 12, toWin: 2 },
  epic: { fronts: 5, hand: 10, target: 6, toWin: 3 },
} as const;
export type Mode = keyof typeof MODES;

/** The points of a battle won without a withdrawal. */
export const BATTLE_POINTS = 6;

/**
 * The points that the opponent gets when a player withdraws, by the cards that are still in the
 * player's hand: each entry is the smallest number of cards for those points.
 */
export const WITHDRAWAL: Readonly<
  Record<
    Mode,
    Record<'first' | 'second', readonly { readonly cards: number; readonly points: number }[]>
  >
> = {
  standard: {
    first: [
      { cards: 4, points: 2 },
      { cards: 2, points: 3 },
      { cards: 1, points: 4 },
      { cards: 0, points: 6 },
    ],
    second: [
      { cards: 5, points: 2 },
      { cards: 3, points: 3 },
      { cards: 2, points: 4 },
      { cards: 0, points: 6 },
    ],
  },
  // Our own proposal: the printed values of this mode are not known.
  epic: {
    first: [
      { cards: 7, points: 1 },
      { cards: 4, points: 2 },
      { cards: 2, points: 3 },
      { cards: 0, points: 4 },
    ],
    second: [
      { cards: 8, points: 1 },
      { cards: 5, points: 2 },
      { cards: 3, points: 3 },
      { cards: 0, points: 4 },
    ],
  },
};

/** The points that the opponent gets for a withdrawal with this many cards in hand. */
export function getWithdrawalPoints(mode: Mode, role: 'first' | 'second', cards: number): number {
  return WITHDRAWAL[mode][role].find((entry) => cards >= entry.cards)?.points ?? BATTLE_POINTS;
}
