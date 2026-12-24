import {
  BATTLE_POINTS,
  describeCard,
  FRONT_NAMES,
  getCard,
  getWithdrawalPoints,
  isMe,
  WITHDRAWAL,
  type Command,
  type Front,
} from 'three-fronts/rules';
import { CARD, type Look, type Pose, type Rectangle } from './card.js';
import {
  find,
  frontCommand,
  handUse,
  isForced,
  isPlaying,
  isTableTarget,
  tableUse,
  type Choice,
  type Update,
} from './choices.js';
import { describeFront, describeWithdrawal } from './motion.js';

export const COLORS = {
  background: '#2c3a2e',
  text: '#f4f1ea',
  dim: '#b9c2b4',
  marked: '#f7c948',
  picked: '#7fd18b',
  mine: '#7fd18b',
  theirs: '#f08a7e',
  button: '#e3ddd0',
  buttonText: '#1f2430',
  panel: '#24302a',
} as const;

const COLUMN = 180;
const SMALL = 40;
const STRIP = 32;
const BOARD = { width: 140, height: 84 } as const;
const HEADER = 92;
const OTHER = 72;
const TILE = 140;
const PANEL_WIDTH = 280;
const LINE = 22;

/** A card in its place, with what it shows and what a tap on it means. */
export interface CardSpot {
  readonly key: string;
  /** The ID of what a tap does, or `null` for a card that cannot be used now. */
  readonly hit: string | null;
  readonly label: string;
  readonly pose: Pose;
  readonly look: Look;
  readonly isPressed: boolean;
}

export interface FrontSpot {
  readonly index: number;
  readonly front: Front;
  readonly hit: string;
  /** The whole column, where a dragged card can go. */
  readonly column: Rectangle;
  readonly tile: Rectangle;
  readonly board: Rectangle;
  readonly theirsY: number;
  readonly mineY: number;
  readonly label: string;
  /** A picked card can go here, or a tap does something by itself. */
  readonly isLit: boolean;
}

export interface Button {
  readonly id: string;
  readonly text: string;
  readonly label: string;
  readonly rect: Rectangle;
  readonly tone: 'normal' | 'primary' | 'on';
}

export interface PanelLine {
  readonly text: string;
  readonly isStrong: boolean;
}

export interface Layout {
  readonly width: number;
  readonly height: number;
  /** The middle of the field, for the texts of the header. */
  readonly center: number;
  readonly cards: readonly CardSpot[];
  readonly fronts: readonly FrontSpot[];
  readonly buttons: readonly Button[];
  /** Words in front of a row of buttons, such as the front of the names of Disarm. */
  readonly captions: readonly { readonly text: string; readonly x: number; readonly y: number }[];
  readonly panel: Rectangle;
  readonly panelLines: readonly PanelLine[];
}

const plural = (count: number, word: string) => `${String(count)} ${word}${count === 1 ? '' : 's'}`;

/** Lays out the table for one player. A tall screen gets the panel below, a wide one at the side. */
export function layOut(
  update: Update,
  choice: Choice,
  isTall: boolean,
  isWaiting: boolean,
): Layout {
  const { view } = update;
  const actions = isWaiting ? [] : update.actions;
  const usable: Update = { ...update, actions };
  const rival = view.players.find((id) => id !== view.me) ?? view.me;
  const nameOf = (id: string) => (isMe(view, id) ? 'You' : (update.names[id] ?? id));
  const fieldWidth = Math.max(view.fronts.length, 3) * COLUMN;
  const columnX = (front: number) =>
    fieldWidth / 2 + (front - (view.fronts.length - 1) / 2) * COLUMN;
  const longest = (owner: string) =>
    Math.max(1, ...view.fronts.map((table) => table.stacks[owner]?.length ?? 0));
  const theirsTop = HEADER + OTHER;
  const theirsBottom = theirsTop + CARD.height + (longest(rival) - 1) * STRIP;
  const tileTop = theirsBottom + 6;
  const mineTop = tileTop + TILE + 6;
  const mineBottom = mineTop + CARD.height + (longest(view.me) - 1) * STRIP;
  const handTop = mineBottom + 34;
  const handBottom = handTop + CARD.height;

  const cards: CardSpot[] = [];

  // The other commander's hand, small, at the top.
  const count = view.handSizes[rival] ?? 0;
  const revealed = view.revealed[rival] ?? [];
  const smallStep = Math.min(SMALL + 6, (fieldWidth - 120) / Math.max(count - 1, 1));
  for (let index = 0; index < count; index++) {
    const id = revealed[index] ?? null;
    cards.push({
      key: `other-${String(index)}`,
      hit: null,
      label: id
        ? `${describeCard(id)}, revealed in the hand of ${nameOf(rival)}`
        : `A card in the hand of ${nameOf(rival)}`,
      pose: {
        x: fieldWidth / 2 + (index - (count - 1) / 2) * smallStep,
        y: HEADER + OTHER / 2 - 4,
        width: SMALL,
        alpha: 1,
      },
      look: { face: id, note: null, strength: null, outline: null },
      isPressed: false,
    });
  }

  // The stacks of both commanders on each front.
  view.fronts.forEach((table, front) => {
    for (const owner of [rival, view.me]) {
      const mine = owner === view.me;
      (table.stacks[owner] ?? []).forEach((item, index) => {
        const use = tableUse(usable, choice, item.uid);
        const isTarget = isTableTarget(usable, choice, item.uid);
        const isPicked = choice.picked?.kind === 'uid' && choice.picked.uid === item.uid;
        const printed = item.faceUp && item.card !== null ? getCard(item.card).strength : 2;
        const where = FRONT_NAMES[table.front];
        cards.push({
          key: `card-${String(item.uid)}`,
          hit: use !== null || isTarget ? `uid:${String(item.uid)}` : null,
          label: `${isMe(view, owner) ? 'Your' : `${nameOf(owner)}'s`} ${
            item.card === null ? 'face-down card' : describeCard(item.card)
          }${item.faceUp || item.card === null ? '' : ' (face down)'} in ${where}`,
          pose: {
            x: columnX(front),
            y: mine
              ? mineTop + CARD.height / 2 + index * STRIP
              : theirsBottom - CARD.height / 2 - index * STRIP,
            width: CARD.width,
            alpha: 1,
          },
          look: {
            face: item.faceUp ? item.card : null,
            note: !item.faceUp && item.card !== null ? getCard(item.card).name : null,
            strength: item.strength === printed ? null : item.strength,
            outline: isPicked ? COLORS.picked : use !== null || isTarget ? COLORS.marked : null,
          },
          isPressed: isPicked,
        });
      });
    }
  });

  // The player's hand, at the bottom. Someone who watches sees it closed.
  const hand = view.hand;
  const closed = view.isWatching ? (view.handSizes[view.me] ?? 0) : 0;
  const closedStep = Math.min(CARD.width + 8, (fieldWidth - CARD.width) / Math.max(closed - 1, 1));
  for (let index = 0; index < closed; index++) {
    const id = view.revealed[view.me]?.[index] ?? null;
    cards.push({
      key: `hand-${String(index)}`,
      hit: null,
      label: id
        ? `${describeCard(id)}, revealed in the hand of ${nameOf(view.me)}`
        : `A card in the hand of ${nameOf(view.me)}`,
      pose: {
        x: fieldWidth / 2 + (index - (closed - 1) / 2) * closedStep,
        y: handTop + CARD.height / 2,
        width: CARD.width,
        alpha: 1,
      },
      look: { face: id, note: null, strength: null, outline: null },
      isPressed: false,
    });
  }
  const handStep = Math.min(
    CARD.width + 8,
    (fieldWidth - CARD.width) / Math.max(hand.length - 1, 1),
  );
  hand.forEach((id, index) => {
    const use = handUse(usable, id);
    const isPicked = choice.picked?.kind === 'hand' && choice.picked.card === id;
    cards.push({
      key: `hand-${id}`,
      hit: use === null ? null : `hand:${id}`,
      label: use === 'reveal' ? `Reveal ${describeCard(id)}` : describeCard(id),
      pose: {
        x: fieldWidth / 2 + (index - (hand.length - 1) / 2) * handStep,
        y: handTop + CARD.height / 2 - (isPicked ? 26 : use === null ? 0 : 10),
        width: CARD.width,
        alpha: use === null && actions.length > 0 ? 0.75 : 1,
      },
      look: {
        face: id,
        note: null,
        strength: null,
        outline: isPicked ? COLORS.picked : use === 'reveal' ? COLORS.marked : null,
      },
      isPressed: isPicked,
    });
  });

  const fronts: FrontSpot[] = view.fronts.map((table, index) => {
    const x = columnX(index);
    const command = frontCommand(usable, choice, index);
    return {
      index,
      front: table.front,
      hit: `front:${String(index)}`,
      column: {
        x: x - COLUMN / 2 + 4,
        y: theirsTop,
        width: COLUMN - 8,
        height: mineBottom - theirsTop,
      },
      tile: { x: x - COLUMN / 2 + 8, y: tileTop, width: COLUMN - 16, height: TILE },
      board: { x: x - BOARD.width / 2, y: tileTop + 28, width: BOARD.width, height: BOARD.height },
      theirsY: tileTop + 14,
      mineY: tileTop + TILE - 14,
      label: describeFront(view, table, update.names),
      isLit: command !== null,
    };
  });

  // The buttons of the moment, in rows under the hand.
  const buttons: Button[] = [];
  const captions: { text: string; x: number; y: number }[] = [];
  let rowY = handBottom + 18;
  const row = (items: readonly Omit<Button, 'rect'>[], caption?: string) => {
    if (items.length === 0) return;
    const widths = items.map(({ text }) => Math.max(44, text.length * 10 + 28));
    const start = caption ? 90 : 0;
    const total = widths.reduce((sum, width) => sum + width, 0) + (items.length - 1) * 10 + start;
    let x = Math.max((fieldWidth - total) / 2, 0);
    if (caption) captions.push({ text: caption, x, y: rowY + 22 });
    x += start;
    items.forEach((item, index) => {
      const width = widths[index] ?? 44;
      buttons.push({ ...item, rect: { x, y: rowY, width, height: 44 } });
      x += width + 10;
    });
    rowY += 54;
  };
  if (!isWaiting && !update.result) {
    const withdraw = find(actions, 'WITHDRAW');
    if (choice.isConfirming && withdraw) {
      row([
        { id: 'confirm', text: 'Withdraw', label: 'Withdraw now', tone: 'primary' },
        { id: 'cancel', text: 'Fight on', label: 'Fight on', tone: 'normal' },
      ]);
    } else {
      const names = actions.flatMap((action) => (action.type === 'NAME' ? [action] : []));
      for (const front of new Set(names.map(({ card }) => getCard(card).front))) {
        row(
          names
            .filter(({ card }) => getCard(card).front === front)
            .map(({ card }) => ({
              id: `name:${card}`,
              text: String(getCard(card).strength),
              label: `Name ${describeCard(card)}`,
              tone: 'normal' as const,
            })),
          FRONT_NAMES[front],
        );
      }
      const items: Omit<Button, 'rect'>[] = [];
      const picked = choice.picked;
      if (picked?.kind === 'hand' && isPlaying(usable) && !isForced(usable, picked.card)) {
        items.push({
          id: 'face',
          text: choice.faceDown ? 'Face down' : 'Face up',
          label: choice.faceDown
            ? 'Playing face down: switch to face up'
            : 'Playing face up: switch to face down',
          tone: choice.faceDown ? 'on' : 'normal',
        });
      }
      const simple: readonly [Command['type'], string, Button['tone']][] = [
        ['COURIER', 'Move Courier', 'primary'],
        ['GIVE', 'Give it', 'primary'],
        ['KEEP', 'Keep it', 'normal'],
        ['SKIP', 'Skip', 'normal'],
        ['WITHDRAW', 'Withdraw', 'normal'],
      ];
      for (const [type, text, tone] of simple) {
        if (find(actions, type)) items.push({ id: type.toLowerCase(), text, label: text, tone });
      }
      row(items);
    }
  }
  const buttonsBottom = Math.max(rowY, handBottom + 18 + 54);

  // The scores, the withdrawal table and the battles stay on the table.
  const role = view.first === view.me ? 'first' : 'second';
  const now = getWithdrawalPoints(view.mode, role, view.handSizes[view.me] ?? 0);
  const panelLines: PanelLine[] = [
    { text: describeWithdrawal(view, now, update.names), isStrong: true },
    {
      text: `As the ${role === 'first' ? '1st' : '2nd'} player, cards in hand → points:`,
      isStrong: false,
    },
    ...WITHDRAWAL[view.mode][role].map((entry, index, all) => {
      const above = all[index - 1];
      const range =
        above === undefined
          ? `${String(entry.cards)} or more`
          : entry.cards === above.cards - 1
            ? String(entry.cards)
            : `${String(entry.cards)}–${String(above.cards - 1)}`;
      return { text: `  ${range} → ${String(entry.points)}`, isStrong: entry.points === now };
    }),
    { text: `Losing on the fronts gives ${String(BATTLE_POINTS)}.`, isStrong: false },
    { text: `${plural(view.deckSize, 'card')} left in the deck.`, isStrong: false },
    ...(view.history.length > 0 ? [{ text: 'Battles:', isStrong: true }] : []),
    ...view.history.slice(-4).map((record) => ({
      text: `  ${String(record.battle)}. ${nameOf(record.winner)} won ${String(record.points)}${
        record.how === 'withdrawal' ? ', withdrawal' : ''
      }`,
      isStrong: false,
    })),
  ];
  const panelHeight = panelLines.length * LINE + 20;
  const panel: Rectangle = isTall
    ? { x: 0, y: buttonsBottom + 4, width: fieldWidth, height: panelHeight }
    : { x: fieldWidth + 24, y: theirsTop, width: PANEL_WIDTH, height: panelHeight };
  return {
    width: isTall ? fieldWidth : fieldWidth + 24 + PANEL_WIDTH,
    height: Math.max(isTall ? panel.y + panel.height : buttonsBottom, panel.y + panel.height) + 10,
    center: fieldWidth / 2,
    cards,
    fronts,
    buttons,
    captions,
    panel,
    panelLines,
  };
}
