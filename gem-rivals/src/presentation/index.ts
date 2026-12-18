import type { PlayerId } from '@boardgame-studio/game-sdk';
import {
  findNode,
  getScreenSize,
  parallel,
  sequence,
  stagger,
  type CardNode,
  type GamePresentationModel,
  type InteractionBinding,
  type PresentationEffect,
  type ScreenNode,
  type WorldNode,
} from '@boardgame-studio/presentation-contract';
import {
  describeStatus,
  markWinner,
  type GamePresentationAdapter,
  type PresentationInput,
} from '@boardgame-studio/presentation-sdk';
import {
  COLORS,
  GEMS,
  getCard,
  getRoyal,
  GOALS,
  LEVELS,
  MAX_TOKENS,
  ROYALS,
  TOKENS,
  type CardId,
  type Color,
  type Command,
  type Event,
  type JewelCard,
  type Level,
  type LastAction,
  type RoyalId,
  type SeatView,
  type Token,
  type View,
} from '../rules/index.js';
import {
  BOARD_SIZE,
  CARD,
  CARD_STEP,
  COLUMN_STEP,
  getLayout,
  OWNED,
  OWNED_STEP,
  RESERVED_STEP,
  ROYAL,
  SEAT_TOKEN,
  SEAT_TOKEN_STEP,
  SMALL_ROYAL,
  spaceCenter,
  TOKEN_SIZE,
  type Layout,
  type SeatPlaces,
  type Shape,
} from './layout.js';

/** What the player has marked before a command. */
export interface Marked {
  /** Gems and pearls on the board, sorted. */
  readonly spaces: readonly number[];
  /** A gold token for a reserve. */
  readonly gold: number | null;
  readonly card: CardId | null;
  readonly deck: Level | null;
}
type Input = PresentationInput<View, Command, Marked>;

const NOTHING: Marked = { spaces: [], gold: null, card: null, deck: null };

const STYLE = {
  background: '#1b1e2b',
  area: '#262a3b',
  ownArea: '#2b3146',
  text: '#f4f1ea',
  dim: '#a9adc2',
  marked: '#f7c948',
  goal: '#e8b923',
  bar: '#3a3f55',
} as const;

const TOKEN_NAMES: Readonly<Record<Token, string>> = {
  white: 'white gem',
  blue: 'blue gem',
  green: 'green gem',
  red: 'red gem',
  black: 'black gem',
  pearl: 'pearl',
  gold: 'gold',
};

const count = (amount: number, word: string) => `${amount} ${word}${amount === 1 ? '' : 's'}`;
const nameOf = ({ names }: Input, id: PlayerId) => names[id] ?? id;
const seatKey = ({ view }: Input, id: PlayerId) => `p${view.players.indexOf(id)}`;
const cardNodeId = (id: CardId) => `card-${id}`;
/** A screen higher than wide is tall, and a small screen wider than high is a phone on its side. */
function shapeOf({ screen }: Input): Shape {
  if (screen.height > screen.width) return 'tall';
  return getScreenSize(screen) === 'compact' ? 'side' : 'wide';
}
const layoutOf = (input: Input) => getLayout(shapeOf(input));
const otherOf = ({ view, playerId }: Input) => view.players.find((id) => id !== playerId) ?? '';

export function describeCard(card: JewelCard): string {
  const kind =
    card.color === null
      ? 'card without a bonus'
      : card.color === 'joker'
        ? 'joker'
        : `${card.color} card${card.bonus === 2 ? ' with a double bonus' : ''}`;
  const parts = [`Level ${card.level} ${kind}`];
  if (card.points > 0) parts.push(count(card.points, 'point'));
  if (card.crowns > 0) parts.push(count(card.crowns, 'crown'));
  const abilities = {
    turn: 'another turn',
    token: 'one more token of its color',
    steal: 'a token from the other player',
    privilege: 'a privilege',
  } as const;
  if (card.ability) parts.push(`gives ${abilities[card.ability]}`);
  const cost = GEMS.filter((gem) => (card.cost[gem] ?? 0) > 0).map(
    (gem) => `${card.cost[gem]} ${gem}`,
  );
  return `${parts.join(', ')}. Costs ${cost.join(', ')}`;
}

const describeRoyal = (id: RoyalId) => {
  const { points, ability } = getRoyal(id);
  const gives = {
    turn: 'another turn',
    steal: 'a token from the other player',
    privilege: 'a privilege',
  };
  return `Royal card, ${count(points, 'point')}${ability ? `, gives ${gives[ability]}` : ''}`;
};

/** Says whether the player is choosing the main action, without a step after it. */
const isChoosingMain = ({ view, playerId, pendingCommand }: Input) =>
  view.activePlayer === playerId && view.step === null && pendingCommand === null;

const sameSpaces = (a: readonly number[], b: readonly number[]) => a.join(',') === b.join(',');
const sorted = (spaces: readonly number[]) => [...spaces].sort((a, b) => a - b);

/** The commands of one type, with their type known. */
function actionsOf<Type extends Command['type']>(
  { actions, pendingCommand }: Input,
  type: Type,
): Extract<Command, { type: Type }>[] {
  if (pendingCommand) return [];
  return actions.filter(
    (action): action is Extract<Command, { type: Type }> => action.type === type,
  );
}

/** Says whether a token of the board can be marked, or unmarked. */
function canMark(input: Input, space: number): boolean {
  const { spaces, gold } = input.interaction;
  if (!isChoosingMain(input)) return false;
  if (input.view.board[space] === 'gold') {
    return (
      gold === space ||
      [...actionsOf(input, 'RESERVE'), ...actionsOf(input, 'RESERVE_FROM_DECK')].some(
        (action) => action.gold === space,
      )
    );
  }
  if (spaces.includes(space)) return true;
  const next = [...spaces, space];
  const isPrivilege =
    spaces.length === 0 &&
    actionsOf(input, 'USE_PRIVILEGE').some((action) => action.space === space);
  return (
    isPrivilege ||
    actionsOf(input, 'TAKE').some((action) => next.every((each) => action.spaces.includes(each)))
  );
}

function buildBoard(input: Input, layout: Layout): WorldNode[] {
  const { view, interaction } = input;
  const takeToken = actionsOf(input, 'TAKE_TOKEN');
  const nodes: WorldNode[] = [
    {
      kind: 'sprite',
      id: 'board',
      ...layout.board,
      asset: 'board',
      width: BOARD_SIZE,
      height: BOARD_SIZE,
    },
  ];
  view.board.forEach((token, space) => {
    if (!token) return;
    const place = spaceCenter(layout.board, space);
    const isMarked = interaction.spaces.includes(space) || interaction.gold === space;
    const isTakeable = takeToken.some((action) => action.space === space);
    let binding: InteractionBinding | undefined;
    if (isTakeable) binding = { activate: true };
    else if (canMark(input, space)) binding = { select: { selected: isMarked } };
    nodes.push({
      kind: 'shape',
      id: `ring-${space}`,
      ...place,
      form: { type: 'circle', radius: TOKEN_SIZE / 2 + 6 },
      stroke: { color: isTakeable ? STYLE.text : STYLE.marked, width: 5 },
      visible: isMarked || isTakeable,
    });
    nodes.push({
      kind: 'sprite',
      id: `token-${space}`,
      ...place,
      asset: `tokens/${token}`,
      width: TOKEN_SIZE,
      height: TOKEN_SIZE,
      label: `${TOKEN_NAMES[token]}, row ${Math.floor(space / 5) + 1}, column ${(space % 5) + 1}`,
      opacity: binding || !isChoosingMain(input) ? 1 : 0.55,
      ...(binding ? { interaction: binding } : {}),
    });
  });
  return nodes;
}

function buildSupply(input: Input, layout: Layout): WorldNode[] {
  const { view } = input;
  return [
    ...[0, 1, 2].map((index): WorldNode => ({
      kind: 'sprite',
      id: `supply-${index}`,
      x: layout.supply.x,
      y: layout.supply.y + index * 70,
      asset: 'privilege',
      width: 60,
      height: 60,
      ...(index === 0 ? { label: `${count(view.privileges, 'privilege')} left` } : {}),
      visible: index < view.privileges,
    })),
    {
      kind: 'text',
      id: 'bag',
      ...layout.bag,
      text: `Bag: ${view.bagCount}`,
      size: 24,
      color: STYLE.dim,
    },
  ];
}

/** The decks, the open cards, and the royal cards. */
function buildMarket(input: Input, layout: Layout): WorldNode[] {
  const { view, interaction } = input;
  const usable = usableCards(input);
  const deckLevels = new Set(actionsOf(input, 'RESERVE_FROM_DECK').map(({ level }) => level));
  const nodes: WorldNode[] = [];
  for (const level of LEVELS) {
    const isSelected = interaction.deck === level;
    const deckCount = view.deckCounts[level];
    const canSelect = isChoosingMain(input) && deckLevels.has(level);
    nodes.push(
      {
        kind: 'card',
        id: `deck-${level}`,
        ...layout.decks[level],
        ...CARD,
        face: null,
        back: { asset: `backs/${level}` },
        label: `Level ${level} deck, ${count(deckCount, 'card')}`,
        opacity: deckCount > 0 ? 1 : 0.2,
        ...(isSelected ? { outline: { color: STYLE.marked, width: 6 } } : {}),
        ...(canSelect ? { interaction: { select: { selected: isSelected } } } : {}),
      },
      {
        kind: 'text',
        id: `deck-${level}-count`,
        x: layout.decks[level].x,
        y: layout.decks[level].y + CARD.height / 2 + 16,
        text: String(deckCount),
        size: 20,
        color: STYLE.dim,
      },
    );
    view.pyramid[level].forEach((id, index) => {
      if (id === null) return;
      const place = { x: layout.rows[level].x + index * CARD_STEP, y: layout.rows[level].y };
      nodes.push(cardNode(input, id, place, CARD, usable.has(id)));
    });
  }
  const canChoose = actionsOf(input, 'CHOOSE_ROYAL');
  ROYALS.forEach(({ id }, index) => {
    if (!view.royals.includes(id)) return;
    const isChoice = canChoose.some((action) => action.royal === id);
    nodes.push({
      kind: 'card',
      id: `royal-${id}`,
      ...(layout.royals[index] ?? { x: 0, y: 0 }),
      ...ROYAL,
      face: { asset: `royals/${id}` },
      label: describeRoyal(id),
      ...(isChoice
        ? { interaction: { activate: true }, outline: { color: STYLE.text, width: 4 } }
        : {}),
    });
  });
  return nodes;
}

/** The open and reserved cards that the player can buy or reserve now. */
function usableCards(input: Input): Set<CardId> {
  return new Set([
    ...actionsOf(input, 'BUY').map(({ card }) => card),
    ...actionsOf(input, 'RESERVE').map(({ card }) => card),
  ]);
}

function cardNode(
  input: Input,
  id: CardId,
  place: { x: number; y: number },
  size: { width: number; height: number },
  isUsable: boolean,
): CardNode {
  const isSelected = input.interaction.card === id;
  const canSelect = isUsable && isChoosingMain(input);
  return {
    kind: 'card',
    id: cardNodeId(id),
    ...place,
    ...size,
    face: { asset: `cards/${id}` },
    label: describeCard(getCard(id)),
    ...(isSelected ? { outline: { color: STYLE.marked, width: 6 } } : {}),
    ...(canSelect ? { interaction: { select: { selected: isSelected } } } : {}),
  };
}

function buildSeat(input: Input, id: PlayerId, places: SeatPlaces): WorldNode[] {
  const { view, playerId, result } = input;
  const seat = view.seats[id];
  if (!seat) return [];
  const key = seatKey(input, id);
  const isOwn = id === playerId;
  const name = markWinner(nameOf(input, id), id, result);
  const isActive = view.activePlayer === id;
  const nodes: WorldNode[] = [
    {
      kind: 'shape',
      id: `${key}-area`,
      x: places.area.x + places.area.width / 2,
      y: places.area.y + places.area.height / 2,
      form: { type: 'rectangle', width: places.area.width, height: places.area.height, radius: 16 },
      fill: isOwn ? STYLE.ownArea : STYLE.area,
      stroke: { color: isActive ? STYLE.marked : STYLE.bar, width: isActive ? 4 : 2 },
    },
    {
      kind: 'text',
      id: `${key}-name`,
      ...places.name,
      text: name,
      size: 28,
      weight: 'bold',
      color: STYLE.text,
      maxWidth: 250,
    },
    ...buildGoals(key, seat, places),
    ...buildSeatTokens(input, id, seat, places),
    ...buildColumns(key, seat, places),
    ...buildReserved(input, id, seat, places),
  ];
  for (let index = 0; index < seat.privileges; index++) {
    nodes.push({
      kind: 'sprite',
      id: `${key}-privilege-${index}`,
      x: places.privileges.x + index * 38,
      y: places.privileges.y,
      asset: 'privilege',
      width: 40,
      height: 40,
      ...(index === 0 ? { label: `${name}: ${count(seat.privileges, 'privilege')}` } : {}),
    });
  }
  seat.royals.forEach((royal, index) => {
    nodes.push({
      kind: 'card',
      id: `royal-${royal}`,
      x: places.royals.x + index * 52,
      y: places.royals.y,
      ...SMALL_ROYAL,
      face: { asset: `royals/${royal}` },
      label: describeRoyal(royal),
    });
  });
  return nodes;
}

/** Three bars toward the three ways to win. */
function buildGoals(key: string, seat: SeatView, places: SeatPlaces): WorldNode[] {
  const best = Math.max(...COLORS.map((color) => seat.colorPoints[color]));
  const goals = [
    {
      id: 'points',
      text: `Points ${seat.points}/${GOALS.points}`,
      value: seat.points / GOALS.points,
    },
    {
      id: 'crowns',
      text: `Crowns ${seat.crowns}/${GOALS.crowns}`,
      value: seat.crowns / GOALS.crowns,
    },
    { id: 'color', text: `One color ${best}/${GOALS.color}`, value: best / GOALS.color },
  ];
  const width = 110;
  return goals.flatMap(({ id, text, value }, index): WorldNode[] => {
    const y = places.goals.y + index * 30;
    const filled = Math.min(1, value) * width;
    return [
      {
        kind: 'text',
        id: `${key}-goal-${id}`,
        x: places.goals.x + 70,
        y,
        text,
        size: 19,
        color: STYLE.text,
        align: 'left',
        maxWidth: 150,
      },
      {
        kind: 'shape',
        id: `${key}-bar-${id}`,
        x: places.goals.x + 160 + width / 2,
        y,
        form: { type: 'rectangle', width, height: 10, radius: 5 },
        fill: STYLE.bar,
      },
      {
        kind: 'shape',
        id: `${key}-fill-${id}`,
        x: places.goals.x + 160 + filled / 2,
        y,
        form: { type: 'rectangle', width: Math.max(filled, 1), height: 10, radius: 5 },
        fill: STYLE.goal,
        visible: filled > 0,
      },
    ];
  });
}

function buildSeatTokens(
  input: Input,
  id: PlayerId,
  seat: SeatView,
  places: SeatPlaces,
): WorldNode[] {
  const key = seatKey(input, id);
  const steal = id === otherOf(input) ? actionsOf(input, 'STEAL') : [];
  const discard = id === input.playerId ? actionsOf(input, 'DISCARD') : [];
  return TOKENS.flatMap((token, index): WorldNode[] => {
    const amount = seat.tokens[token];
    const place = { x: places.tokens.x + index * SEAT_TOKEN_STEP, y: places.tokens.y };
    const canUse =
      steal.some((action) => action.token === token) ||
      discard.some((action) => action.token === token);
    return [
      {
        kind: 'shape',
        id: `${key}-ring-${token}`,
        ...place,
        form: { type: 'circle', radius: SEAT_TOKEN / 2 + 5 },
        stroke: { color: STYLE.marked, width: 4 },
        visible: canUse,
      },
      {
        kind: 'sprite',
        id: `${key}-token-${token}`,
        ...place,
        asset: `tokens/${token}`,
        width: SEAT_TOKEN,
        height: SEAT_TOKEN,
        opacity: amount > 0 ? 1 : 0.25,
        label: `${nameOf(input, id)}: ${count(amount, TOKEN_NAMES[token])}`,
        ...(canUse ? { interaction: { activate: true } } : {}),
      },
      {
        kind: 'text',
        id: `${key}-count-${token}`,
        x: place.x,
        y: place.y + 44,
        text: String(amount),
        size: 24,
        weight: 'bold',
        color: amount > 0 ? STYLE.text : STYLE.dim,
      },
    ];
  }).concat([
    {
      kind: 'text',
      id: `${key}-token-total`,
      x: places.tokens.x + 3 * SEAT_TOKEN_STEP,
      y: places.tokens.y + 80,
      text: `${seat.tokenCount}/${MAX_TOKENS} tokens`,
      size: 18,
      color: seat.tokenCount > MAX_TOKENS ? STYLE.marked : STYLE.dim,
    },
  ]);
}

/** The bought cards in a column for each color, and one for cards without a bonus. */
function buildColumns(key: string, seat: SeatView, places: SeatPlaces): WorldNode[] {
  const columns: (Color | null)[] = [...COLORS, null];
  return columns.flatMap((color, column): WorldNode[] => {
    const cards = seat.cards.filter((owned) => owned.color === color);
    const x = places.columns.x + column * COLUMN_STEP;
    const label =
      color === null
        ? `${cards.reduce((sum, { id }) => sum + getCard(id).points, 0)} pts`
        : `+${seat.bonuses[color]} · ${seat.colorPoints[color]} pts`;
    return [
      {
        kind: 'text',
        id: `${key}-column-${color ?? 'none'}`,
        x,
        y: places.columns.y - OWNED.height / 2 - 14,
        text: label,
        size: 17,
        color: cards.length > 0 ? STYLE.text : STYLE.dim,
      },
      ...cards.map(({ id }, index): WorldNode => ({
        kind: 'card',
        id: cardNodeId(id),
        x,
        y: places.columns.y + index * OWNED_STEP,
        ...OWNED,
        face: { asset: `cards/${id}` },
        label: describeCard(getCard(id)),
      })),
    ];
  });
}

function buildReserved(
  input: Input,
  id: PlayerId,
  seat: SeatView,
  places: SeatPlaces,
): WorldNode[] {
  const key = seatKey(input, id);
  const usable = usableCards(input);
  let hidden = 0;
  return [
    {
      kind: 'text',
      id: `${key}-reserved-label`,
      x: places.reserved.x + RESERVED_STEP,
      y: places.reserved.y - OWNED.height / 2 - 14,
      text: `Reserved ${seat.reserved.length}/3`,
      size: 17,
      color: STYLE.dim,
    },
    ...seat.reserved.map((reserved, index): WorldNode => {
      const place = { x: places.reserved.x + index * RESERVED_STEP, y: places.reserved.y };
      if (reserved.id !== null) {
        return cardNode(
          input,
          reserved.id,
          place,
          OWNED,
          id === input.playerId && usable.has(reserved.id),
        );
      }
      return {
        kind: 'card',
        id: `${key}-hidden-${hidden++}`,
        ...place,
        ...OWNED,
        face: null,
        back: { asset: `backs/${reserved.level}` },
        label: `A reserved card of level ${reserved.level}`,
      };
    }),
  ];
}

function getInstruction(input: Input): string {
  const { view, playerId } = input;
  if (view.activePlayer !== playerId || input.result) return describeStatus(input);
  const { step } = view;
  if (step) {
    switch (step.type) {
      case 'TAKE_TOKEN':
        return `Take a ${step.color} gem from the board`;
      case 'STEAL':
        return `Take a gem or a pearl from ${nameOf(input, otherOf(input))}`;
      case 'CHOOSE_ROYAL':
        return 'Choose a royal card';
      case 'DISCARD': {
        const extra = (view.seats[playerId]?.tokenCount ?? 0) - MAX_TOKENS;
        return `Return ${count(extra, 'token')} to the bag`;
      }
    }
  }
  if (actionsOf(input, 'PASS').length > 0) return 'You can do nothing this turn';
  if (view.extraTurn) return 'Another turn: take gems, or buy or reserve a card';
  return 'Take gems, or buy or reserve a card';
}

function describeLast(input: Input): string | null {
  const last: LastAction | null = input.view.lastAction;
  if (!last) return null;
  const name = nameOf(input, last.playerId);
  switch (last.type) {
    case 'TAKE':
      return `${name} took ${last.tokens.map((token) => TOKEN_NAMES[token]).join(', ')}`;
    case 'RESERVE':
      return last.card
        ? `${name} reserved: ${describeCard(getCard(last.card)).split('.')[0] ?? ''}`
        : `${name} reserved a card of level ${last.level}`;
    case 'BUY':
      return `${name} bought: ${describeCard(getCard(last.card)).split('.')[0] ?? ''}`;
    case 'PASS':
      return `${name} passed`;
  }
}

function buildHeader(input: Input): ScreenNode[] {
  const maxWidth = Math.min(input.screen.width - 32, 760);
  const last = describeLast(input);
  return [
    {
      kind: 'text',
      id: 'status',
      text: getInstruction(input),
      size: 22,
      weight: 'bold',
      color: STYLE.text,
      maxWidth,
    },
    ...(last
      ? [{ kind: 'text', id: 'last', text: last, size: 15, color: STYLE.dim, maxWidth } as const]
      : []),
  ];
}

/** The buttons for the marked tokens and the selected card. */
function buildControls(input: Input): ScreenNode[] {
  if (!isChoosingMain(input) && actionsOf(input, 'PASS').length === 0) return [];
  const { interaction } = input;
  const buttons: ScreenNode[] = [];
  const button = (id: string, text: string, enabled: boolean, primary = false): ScreenNode => ({
    kind: 'button',
    id,
    text,
    ...(primary ? { tone: 'primary' as const } : {}),
    interaction: enabled ? { activate: true } : { activate: true, disabled: true },
  });
  const { spaces, card, deck } = interaction;
  if (spaces.length > 0) {
    const canTake = actionsOf(input, 'TAKE').some((action) => sameSpaces(action.spaces, spaces));
    buttons.push(button('take', `Take ${count(spaces.length, 'token')}`, canTake, true));
    const canUse =
      spaces.length === 1 &&
      actionsOf(input, 'USE_PRIVILEGE').some((action) => action.space === spaces[0]);
    if (canUse) buttons.push(button('privilege', 'Use a privilege', true));
  }
  if (card) {
    const purchases = actionsOf(input, 'BUY').filter((action) => action.card === card);
    if (getCard(card).color === 'joker') {
      if (purchases.length === 0) buttons.push(button('buy', 'Buy', false, true));
      for (const { color } of purchases) {
        if (color) buttons.push(button(`buy-${color}`, `Buy as ${color}`, true, true));
      }
    } else buttons.push(button('buy', 'Buy', purchases.length > 0, true));
  }
  if (card || deck) buttons.push(button('reserve', 'Reserve', findReserve(input) !== null));
  if (actionsOf(input, 'REFILL').length > 0)
    buttons.push(button('refill', 'Refill the board', true));
  if (actionsOf(input, 'PASS').length > 0) buttons.push(button('pass', 'Pass', true, true));
  return buttons;
}

/** The reserve for the selected card or deck, with the marked gold or else any gold. */
function findReserve(input: Input): Command | null {
  const { card, deck, gold } = input.interaction;
  const options = [
    ...actionsOf(input, 'RESERVE').filter((action) => action.card === card),
    ...actionsOf(input, 'RESERVE_FROM_DECK').filter((action) => action.level === deck),
  ];
  return options.find((action) => action.gold === gold) ?? options[0] ?? null;
}

/** Moves what stays, and lets taken tokens fly to the player who took them. */
function animate(
  events: readonly Event[],
  previous: GamePresentationModel,
  next: GamePresentationModel,
  input: Input,
): PresentationEffect {
  const settle: PresentationEffect[] = [];
  const appear: PresentationEffect[] = [];
  const leave: PresentationEffect[] = [];
  const refilled = events.flatMap((event) => (event.type === 'BOARD_REFILLED' ? event.spaces : []));
  for (const node of next.world.children) {
    const { id } = node;
    if (findNode(previous, id)) {
      if (node.kind === 'card' || node.kind === 'sprite') settle.push({ kind: 'move', nodeId: id });
      continue;
    }
    if (node.kind === 'shape') continue;
    const level = findDeckOf(input, id);
    if (level !== null) appear.push({ kind: 'move', nodeId: id, from: `deck-${level}` });
    else if (!id.startsWith('token-') || refilled.length === 0)
      appear.push({ kind: 'fade', nodeId: id });
  }
  for (const node of previous.world.children) {
    if (findNode(next, node.id)) continue;
    const space = Number(/^token-(\d+)$/.exec(node.id)?.[1] ?? NaN);
    const taker = Number.isNaN(space) ? undefined : findTaker(events, space);
    if (taker) {
      leave.push({
        kind: 'move',
        nodeId: node.id,
        to: `${seatKey(input, taker.playerId)}-token-${taker.token}`,
      });
    } else leave.push({ kind: 'fade', nodeId: node.id });
  }
  const filled = refilled
    .map((space) => `token-${space}`)
    .filter((id) => findNode(next, id) && !findNode(previous, id))
    .map((nodeId): PresentationEffect => ({ kind: 'fade', nodeId }));
  return sequence(parallel(...settle, ...leave, ...appear), stagger(40, filled));
}

/**
 * Returns the deck that a new card comes from: a new open card, an own card reserved from a deck,
 * or a hidden card that the other player reserved.
 */
function findDeckOf({ view }: Input, nodeId: string): Level | null {
  const card = /^card-(L\d-\d+)$/.exec(nodeId)?.[1] as CardId | undefined;
  if (card) {
    const isOpen = LEVELS.some((level) => view.pyramid[level].includes(card));
    const isReserved = Object.values(view.seats).some(({ reserved }) =>
      reserved.some(({ id, isPublic }) => id === card && !isPublic),
    );
    return isOpen || isReserved ? getCard(card).level : null;
  }
  const hidden = /^(p\d)-hidden-(\d+)$/.exec(nodeId);
  if (!hidden) return null;
  const owner = view.players[Number(hidden[1]?.slice(1))] ?? '';
  const levels = (view.seats[owner]?.reserved ?? []).filter(({ id }) => id === null);
  return levels[Number(hidden[2])]?.level ?? null;
}

/** Finds who took the token of a space, and which token it was. */
function findTaker(
  events: readonly Event[],
  space: number,
): { playerId: PlayerId; token: Token } | null {
  for (const event of events) {
    if (event.type === 'TOKENS_TAKEN') {
      const index = event.spaces.indexOf(space);
      const token = event.tokens[index];
      if (index >= 0 && token) return { playerId: event.playerId, token };
    }
    if (event.type === 'PRIVILEGE_USED' && event.space === space) {
      return { playerId: event.playerId, token: event.token };
    }
    if (event.type === 'CARD_RESERVED' && event.gold === space) {
      return { playerId: event.playerId, token: 'gold' };
    }
  }
  return null;
}

const adapter: GamePresentationAdapter<View, Command, Event, Marked> = {
  initialInteraction: NOTHING,

  buildScene(input) {
    const layout = layoutOf(input);
    const { view, playerId } = input;
    const [top, bottom] = layout.seats;
    const other = otherOf(input);
    return {
      world: {
        background: STYLE.background,
        camera: {
          bounds: layout.world,
          insets: { top: shapeOf(input) === 'tall' ? 76 : 56, right: 8, bottom: 60, left: 8 },
        },
        children: [
          ...buildSeat(input, other, top),
          ...buildSeat(input, view.players.includes(playerId) ? playerId : other, bottom),
          ...buildSupply(input, layout),
          ...buildBoard(input, layout),
          ...buildMarket(input, layout),
        ],
      },
      screen: {
        panels: [
          {
            kind: 'container',
            id: 'header',
            layout: 'column',
            anchor: 'top',
            margin: 8,
            gap: 4,
            children: buildHeader(input),
          },
          {
            kind: 'container',
            id: 'controls',
            layout: 'row',
            anchor: 'bottom',
            margin: 10,
            gap: 10,
            height: 44,
            children: buildControls(input),
          },
        ],
      },
    };
  },

  mapIntent({ nodeId }, input) {
    const { interaction, view } = input;
    const direct = (command: Command | undefined | null) => (command ? { command } : null);
    if (nodeId === 'take') {
      return direct(
        actionsOf(input, 'TAKE').find((action) => sameSpaces(action.spaces, interaction.spaces)),
      );
    }
    if (nodeId === 'privilege') {
      return direct(
        actionsOf(input, 'USE_PRIVILEGE').find((action) => action.space === interaction.spaces[0]),
      );
    }
    if (nodeId === 'buy' || nodeId.startsWith('buy-')) {
      const color = nodeId.startsWith('buy-') ? nodeId.slice(4) : undefined;
      return direct(
        actionsOf(input, 'BUY').find(
          (action) => action.card === interaction.card && action.color === color,
        ),
      );
    }
    if (nodeId === 'reserve') return direct(findReserve(input));
    if (nodeId === 'refill') return direct(actionsOf(input, 'REFILL')[0]);
    if (nodeId === 'pass') return direct(actionsOf(input, 'PASS')[0]);

    const token = /^token-(\d+)$/.exec(nodeId);
    if (token) {
      const space = Number(token[1]);
      const take = actionsOf(input, 'TAKE_TOKEN').find((action) => action.space === space);
      if (take) return { command: take };
      if (view.board[space] === 'gold') {
        return { interaction: { ...interaction, gold: interaction.gold === space ? null : space } };
      }
      const spaces = interaction.spaces.includes(space)
        ? interaction.spaces.filter((each) => each !== space)
        : sorted([...interaction.spaces, space]);
      return { interaction: { ...interaction, spaces } };
    }
    const card = /^card-(L\d-\d+)$/.exec(nodeId)?.[1] as CardId | undefined;
    if (card) {
      return {
        interaction: { ...interaction, card: interaction.card === card ? null : card, deck: null },
      };
    }
    const deck = /^deck-(\d)$/.exec(nodeId)?.[1];
    if (deck) {
      const level = Number(deck) as Level;
      return {
        interaction: {
          ...interaction,
          deck: interaction.deck === level ? null : level,
          card: null,
        },
      };
    }
    const royal = /^royal-(R\d)$/.exec(nodeId)?.[1];
    if (royal) {
      return direct(actionsOf(input, 'CHOOSE_ROYAL').find((action) => action.royal === royal));
    }
    const seatToken = /^p\d-token-(\w+)$/.exec(nodeId)?.[1] as Token | undefined;
    if (seatToken) {
      return direct(
        [...actionsOf(input, 'STEAL'), ...actionsOf(input, 'DISCARD')].find(
          (action) => action.token === seatToken,
        ),
      );
    }
    return null;
  },

  mapEvents(events, { previous, next, input }) {
    return animate(events, previous, next, input);
  },
};

export default adapter;
