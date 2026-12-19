import type { PlayerId } from '@boardgame-studio/game-sdk';
import {
  findNode,
  parallel,
  type CardNode,
  type GamePresentationModel,
  type OverlayNode,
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
  FRONT_NAMES,
  getCard,
  getWithdrawalPoints,
  BATTLE_POINTS,
  type CardId,
  type Command,
  type Event,
  type Step,
  type View,
  type ViewCard,
} from '../rules/index.js';

/** What the player has chosen before a command. */
export interface Marked {
  /** A card in the hand. */
  readonly card: CardId | null;
  readonly faceDown: boolean;
  /** A card on the table, for a move. */
  readonly uid: number | null;
  readonly panel: 'results' | 'withdraw' | null;
}
type Input = PresentationInput<View, Command, Marked>;

export const NOTHING: Marked = { card: null, faceDown: false, uid: null, panel: null };

const STYLE = {
  background: '#2c3a2e',
  text: '#f4f1ea',
  dim: '#b9c2b4',
  marked: '#f7c948',
  mine: '#7fd18b',
  theirs: '#f08a7e',
} as const;

const COLUMN = 170;
const CARD = { width: 96, height: 134 } as const;
const BOARD = { width: 140, height: 84 } as const;
/** The space between a front and its cards, for the strength of each side. */
const GAP = 26;
const SMALL = { width: 40, height: 56 } as const;

const nameOf = ({ names }: Input, id: PlayerId) => names[id] ?? id;
const otherOf = ({ view }: Input) => view.players.find((id) => id !== view.me) ?? view.me;
const describe = (id: CardId) => {
  const card = getCard(id);
  return `${card.name} (${FRONT_NAMES[card.front]} ${card.strength})`;
};

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Where things go. A phone on its side gets the hand on the right, and lower stacks. */
interface Layout {
  readonly width: number;
  readonly height: number;
  readonly boardY: number;
  /** The middle of the row of fronts. */
  readonly center: number;
  /** How much of a covered card shows. */
  readonly strip: number;
  readonly hand: readonly Point[];
  readonly otherHand: readonly Point[];
}

/** A phone on its side has little height. */
const isLow = ({ screen }: Input) => screen.width > screen.height && screen.height < 500;

function getLayout(input: Input): Layout {
  const { view } = input;
  const other = view.players.find((id) => id !== view.me) ?? view.me;
  const count = view.hand.length;
  const others = view.handSizes[other] ?? 0;
  const fronts = Math.max(view.fronts.length, 3) * COLUMN;
  const row = (total: number, center: number, y: number, size: number, room: number) => {
    const step = total <= 1 ? 0 : Math.min(size, room / (total - 1));
    return Array.from({ length: total }, (_item, index) => ({
      x: center + (index - (total - 1) / 2) * step,
      y,
    }));
  };
  if (isLow(input)) {
    const strip = 22;
    const stack = CARD.height + 3 * strip;
    const boardY = 64 + GAP + stack + BOARD.height / 2;
    const height = boardY + BOARD.height / 2 + GAP + stack + 10;
    const left = fronts + 20;
    const rows = Math.ceil(count / 2);
    const step =
      rows <= 1 ? 0 : Math.min(CARD.height + 6, (height - 100 - CARD.height) / (rows - 1));
    const hand = Array.from({ length: count }, (_item, index) => ({
      x: left + CARD.width / 2 + (index % 2) * (CARD.width + 10),
      y: 90 + CARD.height / 2 + Math.floor(index / 2) * step,
    }));
    const width = left + 2 * CARD.width + 20;
    return {
      width,
      height,
      boardY,
      center: fronts / 2,
      strip,
      hand,
      otherHand: row(others, left + CARD.width + 5, 36, SMALL.width + 4, 2 * CARD.width),
    };
  }
  const strip = 30;
  const stack = CARD.height + 5 * strip;
  const boardY = 70 + GAP + stack + BOARD.height / 2;
  const handY = boardY + BOARD.height / 2 + GAP + stack + 20 + CARD.height / 2;
  const width = Math.max(fronts, Math.min(count * (CARD.width + 8), 5 * COLUMN));
  return {
    width,
    height: handY + CARD.height / 2 + 10,
    boardY,
    center: width / 2,
    strip,
    hand: row(count, width / 2, handY, CARD.width + 8, Math.min(width, 5 * COLUMN) - CARD.width),
    otherHand: row(others, width / 2, 34, SMALL.width + 4, 3 * COLUMN),
  };
}

const columnX = (input: Input, front: number) =>
  getLayout(input).center + (front - (input.view.fronts.length - 1) / 2) * COLUMN;

/** The step that the player must take now, if any. */
function myStep({ view, actions }: Input): Step | null {
  const top = view.tasks.at(-1);
  return top?.kind === 'step' && top.step.player === view.me && actions.length > 0
    ? top.step
    : null;
}

/** Whether the player plays a card from the hand now. */
function isPlaying(input: Input): boolean {
  return input.actions.some(({ type }) => type === 'DEPLOY' || type === 'IMPROVISE');
}

function playFor(input: Input, front: number): Command | null {
  const { card, faceDown } = input.interaction;
  if (card === null) return null;
  const type = faceDown ? 'IMPROVISE' : 'DEPLOY';
  return (
    input.actions.find(
      (action) => action.type === type && action.card === card && action.front === front,
    ) ?? null
  );
}

/** The command of a click on a front. */
function frontCommand(input: Input, front: number): Command | null {
  if (isPlaying(input)) return playFor(input, front);
  return (
    input.actions.find(
      (action) =>
        ((action.type === 'PLACE' || action.type === 'SUPPLY') && action.front === front) ||
        (action.type === 'MOVE' && action.uid === input.interaction.uid && action.front === front),
    ) ?? null
  );
}

/** The command of a click on a card on the table, or `move` when the card is chosen for a move. */
function tableCommand(input: Input, uid: number): Command | 'move' | null {
  for (const action of input.actions) {
    switch (action.type) {
      case 'FLIP':
      case 'DESTROY':
      case 'SALVAGE':
      case 'MIMIC':
      case 'RETURN':
        if (action.uid === uid) return action;
        break;
      case 'BARGAIN':
      case 'WATCH':
        if (action.uid === uid && action.card === input.interaction.card) return action;
        break;
      case 'MOVE':
        if (action.uid === uid) return 'move';
        break;
      default:
        break;
    }
  }
  return null;
}

/** Whether a card in the hand can be chosen now. */
function handUse(input: Input, id: CardId): 'reveal' | 'select' | null {
  if (input.actions.some((action) => action.type === 'REVEAL' && action.card === id)) {
    return 'reveal';
  }
  const chosen = input.actions.some(
    (action) =>
      (action.type === 'DEPLOY' ||
        action.type === 'IMPROVISE' ||
        action.type === 'BARGAIN' ||
        action.type === 'WATCH') &&
      action.card === id,
  );
  return chosen ? 'select' : null;
}

function instruction(input: Input): string {
  const step = myStep(input);
  const { view } = input;
  const other = nameOf(input, otherOf(input));
  if (!step) {
    if (!isPlaying(input)) return describeStatus(input);
    if (view.forced[view.me])
      return `You must play ${describe(view.forced[view.me] ?? 'sky-6')} face down`;
    if (input.interaction.card === null) return 'Choose a card from your hand, or withdraw';
    return input.interaction.faceDown
      ? 'Choose any front for the card face down'
      : 'Choose a lit front for the card face up';
  }
  const near = (front: number) => FRONT_NAMES[view.fronts[front]?.front ?? 'sky'];
  switch (step.type) {
    case 'flip':
      return step.scope === 'any'
        ? 'Flip any uncovered card'
        : step.scope === 'own'
          ? 'Flip one of your uncovered cards'
          : `Flip an uncovered card next to ${near(step.front)}`;
    case 'place':
      return `Play ${step.card ? describe(step.card) : 'the drawn card'} face down next to ${near(step.front)}`;
    case 'ferry':
      return input.interaction.uid === null
        ? 'Choose one of your cards to move, or skip'
        : 'Choose the front to move it to';
    case 'recall':
      return 'Return one of your face-down cards to your hand, or skip';
    case 'play':
      return 'Play a card';
    case 'sacrifice':
      return 'Destroy another card of yours to destroy any uncovered card, or skip';
    case 'destroy':
      return 'Destroy any uncovered card';
    case 'courier':
      return 'Move your Courier onto the card you played?';
    case 'bargain':
      return 'Choose a card in your hand, then an uncovered card that is not stronger';
    case 'exchange':
      return `You drew ${step.card ? describe(step.card) : 'a card'}. Give it to ${other} and draw again, or keep it?`;
    case 'salvage':
      return 'Choose an uncovered card of yours: gain its strength as supplies, then flip it';
    case 'levy':
      return 'Reveal a card from your hand for 2 supplies in its front, or skip';
    case 'stockpile':
      return 'Choose a front for 2 supplies';
    case 'mimic':
      return 'Choose a face-up card whose ability you use';
    case 'disarm':
      return `Name a card. If ${other} holds it, they must play it face down next`;
    case 'show':
      return `${other} watches you: reveal a card from your hand`;
    case 'watch':
      return `Reveal a card weaker than ${step.shown} to flip a face-up card, or skip`;
  }
}

// ---------------------------------------------------------------------------------------------
// The world

function cardFace(item: ViewCard): CardNode['face'] {
  return item.faceUp && item.card !== null ? { asset: `cards/${item.card}` } : null;
}

function buildStack(input: Input, front: number, owner: PlayerId): WorldNode[] {
  const mine = owner === input.view.me;
  const stack = input.view.fronts[front]?.stacks[owner] ?? [];
  const x = columnX(input, front);
  const { boardY, strip } = getLayout(input);
  return stack.flatMap((item, index): WorldNode[] => {
    const y = mine
      ? boardY + BOARD.height / 2 + GAP + CARD.height / 2 + index * strip
      : boardY - BOARD.height / 2 - GAP - CARD.height / 2 - index * strip;
    const command = tableCommand(input, item.uid);
    const chosen = input.interaction.uid === item.uid;
    const printed = item.faceUp && item.card !== null ? getCard(item.card).strength : 2;
    const nodes: WorldNode[] = [
      {
        kind: 'card',
        id: `card-${item.uid}`,
        x,
        y,
        layer: index,
        rotation: mine ? 0 : Math.PI,
        width: CARD.width,
        height: CARD.height,
        face: cardFace(item),
        back: { asset: 'back' },
        label: `${mine ? 'Your' : `${nameOf(input, owner)}'s`} ${
          item.card === null ? 'face-down card' : describe(item.card)
        }${item.faceUp ? '' : ' (face down)'} in ${FRONT_NAMES[input.view.fronts[front]?.front ?? 'sky']}`,
        ...(command ? { interaction: { activate: true } } : {}),
        ...(command || chosen
          ? { outline: { color: chosen ? STYLE.mine : STYLE.marked, width: 4 } }
          : {}),
      },
    ];
    if (!item.faceUp && item.card !== null) {
      // The owner sees what the face-down card is.
      nodes.push({
        kind: 'text',
        id: `card-${item.uid}-note`,
        x,
        y: y - CARD.height / 2 + 16,
        layer: index,
        text: getCard(item.card).name,
        size: 13,
        color: STYLE.marked,
        weight: 'bold',
        maxWidth: CARD.width - 8,
        align: 'center',
      });
    }
    if (item.strength !== printed) {
      nodes.push({
        kind: 'text',
        id: `card-${item.uid}-strength`,
        x: x + CARD.width / 2 - 12,
        y: y + (mine ? -CARD.height / 2 + 14 : CARD.height / 2 - 14),
        layer: index,
        text: String(item.strength),
        size: 16,
        color: STYLE.marked,
        weight: 'bold',
        align: 'center',
      });
    }
    return nodes;
  });
}

function buildFront(input: Input, front: number): WorldNode[] {
  const table = input.view.fronts[front];
  if (!table) return [];
  const x = columnX(input, front);
  const me = input.view.me;
  const other = otherOf(input);
  const command = frontCommand(input, front);
  const { boardY } = getLayout(input);
  const strength = (id: PlayerId) => table.strength[id] ?? 0;
  const line = (id: PlayerId, y: number): WorldNode => {
    const supplies = table.supplies[id] ?? 0;
    const holds = table.controller === id;
    return {
      kind: 'text',
      id: `front-${front}-${id === me ? 'mine' : 'theirs'}`,
      x,
      y,
      text: `${holds ? '★ ' : ''}${id === me ? 'You' : nameOf(input, id)} ${strength(id)}${
        supplies > 0 ? ` (+${supplies} supplies)` : ''
      }`,
      size: 17,
      weight: 'bold',
      color: id === me ? STYLE.mine : STYLE.theirs,
      maxWidth: COLUMN - 6,
      align: 'center',
    };
  };
  return [
    {
      kind: 'sprite',
      id: `front-${front}`,
      asset: `fronts/${table.front}`,
      x,
      y: boardY,
      width: BOARD.width,
      height: BOARD.height,
      label: `${FRONT_NAMES[table.front]}: you ${strength(me)}, ${nameOf(input, other)} ${strength(other)}`,
      ...(command
        ? { interaction: { activate: true }, outline: { color: STYLE.marked, width: 4 } }
        : {}),
    },
    line(other, boardY - BOARD.height / 2 - GAP / 2),
    line(me, boardY + BOARD.height / 2 + GAP / 2),
  ];
}

function buildHand(input: Input): WorldNode[] {
  const { hand } = input.view;
  const places = getLayout(input).hand;
  return hand.map((id, index): WorldNode => {
    const place = places[index] ?? { x: 0, y: 0 };
    const use = handUse(input, id);
    const selected = input.interaction.card === id;
    return {
      kind: 'card',
      id: `hand-${id}`,
      x: place.x,
      y: place.y - (selected ? 18 : 0),
      layer: index,
      width: CARD.width,
      height: CARD.height,
      face: { asset: `cards/${id}` },
      label: `${describe(id)} in your hand`,
      ...(use === 'reveal' ? { interaction: { activate: true } } : {}),
      ...(use === 'select' ? { interaction: { select: { selected } } } : {}),
      ...(selected ? { outline: { color: STYLE.marked, width: 4 } } : {}),
    };
  });
}

function buildOtherHand(input: Input): WorldNode[] {
  const other = otherOf(input);
  const count = input.view.handSizes[other] ?? 0;
  const revealed = input.view.revealed[other] ?? [];
  const places = getLayout(input).otherHand;
  return Array.from({ length: count }, (_item, index): WorldNode => {
    const id = revealed[index];
    const place = places[index] ?? { x: 0, y: 0 };
    return {
      kind: 'card',
      id: `other-hand-${index}`,
      x: place.x,
      y: place.y,
      layer: index,
      width: SMALL.width,
      height: SMALL.height,
      face: id ? { asset: `cards/${id}` } : null,
      back: { asset: 'back' },
      label: id
        ? `${describe(id)}, revealed in the hand of ${nameOf(input, other)}`
        : `A card in the hand of ${nameOf(input, other)}`,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// The screen

function buildHeader(input: Input): ScreenNode[] {
  const { view } = input;
  const other = otherOf(input);
  const me = view.me;
  const role = view.first === me ? '1st' : '2nd';
  const last = view.history.at(-1);
  const lines: ScreenNode[] = [
    {
      kind: 'text',
      id: 'status',
      text: input.result ? describeStatus(input) : instruction(input),
      size: 18,
      weight: 'bold',
      color: STYLE.text,
      maxWidth: 620,
      align: 'center',
    },
    {
      kind: 'text',
      id: 'score',
      text: `Battle ${view.battle} · ${markWinner('You', me, input.result)} ${view.scores[me] ?? 0} – ${
        view.scores[other] ?? 0
      } ${markWinner(nameOf(input, other), other, input.result)} · to ${view.target} · you are ${role}`,
      size: 14,
      color: STYLE.dim,
      maxWidth: 620,
      align: 'center',
    },
  ];
  if (last && !input.result && !isLow(input)) {
    lines.push({
      kind: 'text',
      id: 'last-battle',
      text: `Battle ${last.battle}: ${last.winner === me ? 'you' : nameOf(input, last.winner)} won ${last.points} points${
        last.how === 'withdrawal' ? ' after a withdrawal' : ''
      }`,
      size: 13,
      color: STYLE.dim,
      maxWidth: 620,
      align: 'center',
    });
  }
  return lines;
}

function buildControls(input: Input): ScreenNode[] {
  const { actions, interaction } = input;
  const has = (type: Command['type']) => actions.some((action) => action.type === type);
  const buttons: ScreenNode[] = [];
  if (isPlaying(input) && interaction.card !== null && !input.view.forced[input.view.me]) {
    buttons.push({
      kind: 'button',
      interaction: { activate: true },
      id: 'face',
      text: interaction.faceDown ? 'Face down' : 'Face up',
      label: interaction.faceDown
        ? 'Playing face down: switch to face up'
        : 'Playing face up: switch to face down',
    });
  }
  if (has('COURIER'))
    buttons.push({
      kind: 'button',
      interaction: { activate: true },
      id: 'courier',
      text: 'Move Courier',
      tone: 'primary',
    });
  if (has('GIVE'))
    buttons.push({
      kind: 'button',
      interaction: { activate: true },
      id: 'give',
      text: 'Give it',
      tone: 'primary',
    });
  if (has('KEEP'))
    buttons.push({ kind: 'button', interaction: { activate: true }, id: 'keep', text: 'Keep it' });
  if (has('SKIP'))
    buttons.push({ kind: 'button', interaction: { activate: true }, id: 'skip', text: 'Skip' });
  if (has('WITHDRAW'))
    buttons.push({
      kind: 'button',
      interaction: { activate: true },
      id: 'withdraw',
      text: 'Withdraw',
    });
  buttons.push({ kind: 'button', interaction: { activate: true }, id: 'results', text: 'Results' });
  return buttons;
}

function buildResults(input: Input): OverlayNode {
  const { view } = input;
  const other = otherOf(input);
  const who = (id: PlayerId) => (id === view.me ? 'You' : nameOf(input, id));
  return {
    id: 'results-panel',
    kind: 'overlay',
    style: 'drawer',
    side: 'right',
    title: 'Battle results',
    width: 380,
    gap: 10,
    dismissible: true,
    children: [
      {
        kind: 'text',
        id: 'results-total',
        text: `You ${view.scores[view.me] ?? 0} – ${view.scores[other] ?? 0} ${nameOf(input, other)}, playing to ${view.target}`,
        size: 15,
        color: '#1f2430',
        maxWidth: 340,
      },
      view.history.length === 0
        ? {
            kind: 'text',
            id: 'results-empty',
            text: 'No battle has ended yet.',
            size: 14,
            color: '#1f2430',
          }
        : {
            kind: 'table',
            id: 'results-table',
            maxRows: 8,
            columns: [
              { title: 'Battle', align: 'center' },
              { title: '1st' },
              { title: 'Winner' },
              { title: 'How' },
              { title: 'Points', align: 'right' },
            ],
            rows: view.history.map((record) => ({
              cells: [
                String(record.battle),
                who(record.first),
                who(record.winner),
                record.how === 'fronts' ? 'Fronts' : 'Withdrawal',
                String(record.points),
              ],
              highlight: record.winner === view.me,
            })),
          },
    ],
  };
}

function buildWithdraw(input: Input): OverlayNode {
  const { view } = input;
  const role = view.first === view.me ? 'first' : 'second';
  const points = getWithdrawalPoints(view.mode, role, view.hand.length);
  return {
    id: 'withdraw-dialog',
    kind: 'overlay',
    style: 'dialog',
    title: 'Withdraw from this battle?',
    width: 360,
    gap: 12,
    dismissible: true,
    children: [
      {
        kind: 'text',
        id: 'withdraw-text',
        text: `${nameOf(input, otherOf(input))} gets ${points} points now. If you fight on and lose, they get ${BATTLE_POINTS}.`,
        size: 15,
        color: '#1f2430',
        maxWidth: 320,
      },
      {
        kind: 'container',
        id: 'withdraw-buttons',
        layout: 'row',
        gap: 10,
        children: [
          {
            kind: 'button',
            interaction: { activate: true },
            id: 'confirm-withdraw',
            text: 'Withdraw',
            tone: 'primary',
          },
          {
            kind: 'button',
            interaction: { activate: true },
            id: 'cancel-withdraw',
            text: 'Fight on',
          },
        ],
      },
    ],
  };
}

function buildDisarm(input: Input): OverlayNode {
  const names = input.actions.flatMap((action) => (action.type === 'NAME' ? [action.card] : []));
  const fronts = [...new Set(names.map((id) => getCard(id).front))];
  return {
    id: 'disarm-dialog',
    kind: 'overlay',
    style: 'dialog',
    title: 'Name a card',
    width: 380,
    gap: 8,
    dismissible: false,
    children: fronts.flatMap((front): ScreenNode[] => [
      {
        kind: 'text',
        id: `name-title-${front}`,
        text: FRONT_NAMES[front],
        size: 14,
        weight: 'bold',
        color: '#1f2430',
      },
      {
        kind: 'container',
        id: `name-row-${front}`,
        layout: 'row',
        gap: 6,
        children: names
          .filter((id) => getCard(id).front === front)
          .map((id): ScreenNode => ({
            kind: 'button',
            interaction: { activate: true },
            id: `name-${getCard(id).front}${getCard(id).strength}`,
            text: String(getCard(id).strength),
            label: `Name ${describe(id)}`,
            width: 44,
          })),
      },
    ]),
  };
}

/** One sentence for the log of moves. It sees only the reader's own version of the event. */
export function describeEvent(
  event: Event,
  { names }: { readonly names: Readonly<Record<PlayerId, string>> },
): string | null {
  const who = (id: PlayerId) => names[id] ?? id;
  const card = (id: CardId | null, hidden = 'a face-down card') =>
    id === null ? hidden : describe(id);
  switch (event.type) {
    case 'BATTLE_STARTED':
      return `Battle ${event.battle} starts on ${event.fronts.map((front) => FRONT_NAMES[front]).join(', ')}. ${who(event.first)} is 1st.`;
    case 'PLAYED':
      return event.faceUp
        ? `${who(event.player)} played ${card(event.card)} face up in ${FRONT_NAMES[event.at]}`
        : `${who(event.player)} played ${card(event.card, 'a card')} face down in ${FRONT_NAMES[event.at]}`;
    case 'FLIPPED':
      return `${event.faceUp ? 'Flipped face up' : 'Flipped face down'}: ${card(event.card)} of ${who(event.owner)}`;
    case 'DESTROYED':
      return `Destroyed: ${card(event.card)} of ${who(event.owner)}`;
    case 'MOVED':
      return `A card of ${who(event.owner)} moved to ${FRONT_NAMES[event.at]}`;
    case 'RETURNED':
      return `${who(event.player)} took ${card(event.card)} back into the hand`;
    case 'REVEALED':
      return `${who(event.player)} revealed ${describe(event.card)}`;
    case 'DREW': {
      const known = event.cards.filter((id): id is CardId => id !== null);
      return known.length > 0
        ? `${who(event.player)} drew ${known.map(describe).join(', ')}`
        : `${who(event.player)} drew ${event.cards.length === 1 ? 'a card' : `${event.cards.length} cards`}`;
    }
    case 'GAVE':
      return `${who(event.player)} gave away ${card(event.card, 'a card')}`;
    case 'SUPPLIED':
      return `${who(event.player)} gained ${event.count} ${event.count === 1 ? 'supply' : 'supplies'} in ${FRONT_NAMES[event.at]}`;
    case 'NAMED':
      return `${who(event.player)} named ${describe(event.card)}: ${event.found ? 'found' : 'not in the hand'}`;
    case 'WITHDREW':
      return `${who(event.player)} withdrew`;
    case 'BATTLE_ENDED': {
      const { record } = event;
      return `${who(record.winner)} won battle ${record.battle} and ${record.points} points${record.how === 'withdrawal' ? ' after a withdrawal' : ' on the fronts'}`;
    }
  }
}

const adapter: GamePresentationAdapter<View, Command, Event, Marked> = {
  initialInteraction: NOTHING,

  updateInteraction({ interaction }) {
    // A new situation keeps only open panels that are still useful.
    return interaction.panel === 'results' ? { ...NOTHING, panel: 'results' } : NOTHING;
  },

  buildScene(input) {
    const { view, interaction } = input;
    const { width, height } = getLayout(input);
    const overlays: OverlayNode[] = [];
    if (interaction.panel === 'results') overlays.push(buildResults(input));
    if (interaction.panel === 'withdraw' && input.actions.some(({ type }) => type === 'WITHDRAW')) {
      overlays.push(buildWithdraw(input));
    }
    if (myStep(input)?.type === 'disarm') overlays.push(buildDisarm(input));
    return {
      world: {
        background: STYLE.background,
        camera: {
          bounds: { x: 0, y: 0, width, height },
          insets: isLow(input)
            ? { top: 56, right: 8, bottom: 54, left: 8 }
            : { top: 84, right: 8, bottom: 60, left: 8 },
        },
        children: [
          ...buildOtherHand(input),
          ...view.fronts.flatMap((_table, front) => [
            ...buildFront(input, front),
            ...buildStack(input, front, otherOf(input)),
            ...buildStack(input, front, view.me),
          ]),
          ...buildHand(input),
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
            gap: 2,
            align: 'center',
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
        overlays,
      },
    };
  },

  mapIntent(intent, input) {
    const { interaction, actions } = input;
    const { nodeId } = intent;
    const find = (type: Command['type']) => actions.find((action) => action.type === type);
    const direct = (command: Command | null | undefined) => (command ? { command } : null);
    if (intent.type === 'dismiss') return { interaction: { ...interaction, panel: null } };
    switch (nodeId) {
      case 'face':
        return { interaction: { ...interaction, faceDown: !interaction.faceDown } };
      case 'courier':
        return direct(find('COURIER'));
      case 'give':
        return direct(find('GIVE'));
      case 'keep':
        return direct(find('KEEP'));
      case 'skip':
        return direct(find('SKIP'));
      case 'withdraw':
        return { interaction: { ...interaction, panel: 'withdraw' } };
      case 'confirm-withdraw':
        return direct(find('WITHDRAW'));
      case 'cancel-withdraw':
        return { interaction: { ...interaction, panel: null } };
      case 'results':
        return {
          interaction: {
            ...interaction,
            panel: interaction.panel === 'results' ? null : 'results',
          },
        };
      default:
        break;
    }
    const hand = /^hand-(.+)$/.exec(nodeId)?.[1] as CardId | undefined;
    if (hand) {
      const reveal = actions.find((action) => action.type === 'REVEAL' && action.card === hand);
      if (reveal) return { command: reveal };
      const forced = input.view.forced[input.view.me] === hand;
      return {
        interaction: {
          ...interaction,
          card: interaction.card === hand ? null : hand,
          faceDown: forced || (interaction.card === hand ? interaction.faceDown : false),
        },
      };
    }
    const table = /^card-(\d+)$/.exec(nodeId)?.[1];
    if (table) {
      const uid = Number(table);
      const command = tableCommand(input, uid);
      if (command === 'move') {
        return { interaction: { ...interaction, uid: interaction.uid === uid ? null : uid } };
      }
      return direct(command);
    }
    const front = /^front-(\d+)$/.exec(nodeId)?.[1];
    if (front) return direct(frontCommand(input, Number(front)));
    const named = /^name-([a-z]+)(\d)$/.exec(nodeId);
    if (named) {
      // The IDs leave out the dash, so that they do not look like the IDs of hidden cards.
      const id = `${named[1] ?? ''}-${named[2] ?? ''}`;
      return direct(actions.find((action) => action.type === 'NAME' && action.card === id));
    }
    return null;
  },

  describeEvent,

  mapEvents(events, { previous, next, input }) {
    if (events.some(({ type }) => type === 'BATTLE_STARTED')) return null;
    return animate(events, previous, next, input);
  },
};

function animate(
  events: readonly Event[],
  previous: GamePresentationModel,
  next: GamePresentationModel,
  input: Input,
): PresentationEffect | null {
  const effects: PresentationEffect[] = [];
  const flipped = new Set(
    events.flatMap((event) => (event.type === 'FLIPPED' ? [`card-${event.uid}`] : [])),
  );
  for (const node of next.world.children) {
    if (node.kind !== 'card') continue;
    const before = findNode(previous, node.id);
    if (before) {
      effects.push(
        flipped.has(node.id) && before.kind === 'card'
          ? { kind: 'flip', nodeId: node.id }
          : { kind: 'move', nodeId: node.id },
      );
      continue;
    }
    const played = events.find(
      (event) => event.type === 'PLAYED' && `card-${event.uid}` === node.id,
    );
    if (played?.type === 'PLAYED') {
      const from =
        played.player === input.view.me && played.card && findNode(previous, `hand-${played.card}`)
          ? `hand-${played.card}`
          : findNode(previous, 'other-hand-0')
            ? 'other-hand-0'
            : null;
      effects.push(
        from ? { kind: 'move', nodeId: node.id, from } : { kind: 'fade', nodeId: node.id },
      );
    } else effects.push({ kind: 'fade', nodeId: node.id });
  }
  for (const node of previous.world.children) {
    if (node.kind === 'card' && !findNode(next, node.id)) {
      effects.push({ kind: 'fade', nodeId: node.id });
    }
  }
  return effects.length > 0 ? parallel(...effects) : null;
}

export default adapter;
