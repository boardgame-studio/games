import type { Rectangle } from '@boardgame-studio/renderer-kit-pixi';
import {
  LEVELS,
  SIZE,
  TOKENS,
  type CardId,
  type Level,
  type RoyalId,
  type Token,
  type View,
} from 'gem-rivals/rules';

type PlayerId = string;

export const CARD = { width: 84, height: 118 } as const;
export const SMALL = { width: 54, height: 76 } as const;
const GAP = 8;
/** The board image is 520 wide, with places of 100 that start 10 from its edge. */
export const BOARD_SIZE = 340;
const BOARD_SCALE = BOARD_SIZE / 520;
export const HEAD = 122;
const BUTTON_HEIGHT = 38;
const PANEL_HEIGHT = 292;

/** A button of the moment, drawn in the header. */
export interface ButtonSpec {
  readonly id: string;
  readonly text: string;
  /** A label is text between the buttons, such as how many gems are chosen. */
  readonly tone: 'primary' | 'normal' | 'label';
  readonly isEnabled: boolean;
}

export interface PlacedButton extends ButtonSpec {
  readonly rect: Rectangle;
}

/** Where the things of a player are. */
export interface PanelLayout {
  readonly playerId: PlayerId;
  readonly rect: Rectangle;
  readonly tokens: Readonly<Record<Token, Rectangle>>;
  /** The bought cards and royals, and where a card is dropped to buy it. */
  readonly buy: Rectangle;
  /** The reserved cards, and where a card or a deck is dropped to reserve it. */
  readonly reserve: Rectangle;
  readonly reserved: readonly {
    readonly id: CardId | null;
    readonly level: Level;
    readonly rect: Rectangle;
  }[];
}

export interface Layout {
  readonly width: number;
  readonly height: number;
  readonly isTall: boolean;
  readonly shape: Shape;
  readonly status: Rectangle;
  readonly buttons: readonly PlacedButton[];
  readonly board: Rectangle;
  readonly spaces: readonly Rectangle[];
  /** Where the bag is: tokens go there and come from there. */
  readonly bag: Rectangle;
  readonly decks: Readonly<Record<Level, Rectangle>>;
  readonly cards: ReadonlyMap<CardId, Rectangle>;
  readonly royals: ReadonlyMap<RoyalId, Rectangle>;
  readonly royalRow: Rectangle;
  readonly panels: readonly PanelLayout[];
}

/** The width of a button for its text: about 8 a letter at a font of 15. */
const buttonWidth = (text: string) => Math.round(text.length * 7.6 + 30);

function placeButtons(buttons: readonly ButtonSpec[], width: number, top: number): PlacedButton[] {
  let x = 0;
  let y = top;
  return buttons.map((button) => {
    const size = buttonWidth(button.text);
    if (x > 0 && x + size > width) {
      x = 0;
      y += BUTTON_HEIGHT + 6;
    }
    const rect = { x, y, width: size, height: BUTTON_HEIGHT };
    x += size + 8;
    return { ...button, rect };
  });
}

function layOutPanel(
  view: View,
  playerId: PlayerId,
  x: number,
  y: number,
  width: number,
): PanelLayout {
  const step = Math.min(44, (width - 16) / TOKENS.length);
  const tokens = Object.fromEntries(
    TOKENS.map((token, index) => [
      token,
      { x: x + 8 + index * step, y: y + 62, width: step - 4, height: step - 4 },
    ]),
  ) as Record<Token, Rectangle>;
  const buy = { x: x + 8, y: y + 132, width: width - 16, height: 50 };
  const reserve = { x: x + 8, y: y + 190, width: width - 16, height: SMALL.height + 18 };
  const seat = view.seats[playerId];
  const reserved = (seat?.reserved ?? []).map((card, index) => ({
    id: card.id,
    level: card.level,
    rect: {
      x: reserve.x + 8 + index * (SMALL.width + GAP),
      y: reserve.y + 12,
      width: SMALL.width,
      height: SMALL.height,
    },
  }));
  return {
    playerId,
    rect: { x, y, width, height: PANEL_HEIGHT },
    tokens,
    buy,
    reserve,
    reserved,
  };
}

/**
 * How the parts of the table stand. `wide`: board, market and panels side by side. `square`: board
 * and market side by side, with the panels next to each other below. `tall`: everything under each
 * other, with the panels next to each other at the end.
 */
export type Shape = 'wide' | 'square' | 'tall';
export const SHAPES: readonly Shape[] = ['wide', 'square', 'tall'];

/**
 * Lays out the table: the header with the status and the buttons, the board, the market with the
 * royal cards, and a panel for each player, the own one first.
 */
export function layOut(
  view: View,
  playerId: PlayerId,
  shape: Shape,
  buttons: readonly ButtonSpec[],
): Layout {
  const isTall = shape === 'tall';
  const marketWidth = 6 * CARD.width + 5 * GAP;
  const width =
    shape === 'tall'
      ? marketWidth + 2 * 24
      : shape === 'square'
        ? BOARD_SIZE + 20 + marketWidth
        : BOARD_SIZE + 20 + marketWidth + 20 + 300;
  const placed = placeButtons(buttons, width, 66);
  const head = Math.max(HEAD, ...placed.map(({ rect }) => rect.y + rect.height + 10));
  const board = {
    x: isTall ? (width - BOARD_SIZE) / 2 : 0,
    y: head,
    width: BOARD_SIZE,
    height: BOARD_SIZE,
  };
  const cell = 100 * BOARD_SCALE;
  const spaces = Array.from({ length: SIZE * SIZE }, (_item, space) => ({
    x: board.x + 10 * BOARD_SCALE + (space % SIZE) * cell,
    y: board.y + 10 * BOARD_SCALE + Math.floor(space / SIZE) * cell,
    width: cell,
    height: cell,
  }));
  const bag = { x: board.x, y: board.y + BOARD_SIZE + 6, width: BOARD_SIZE, height: 22 };
  const market = isTall ? { x: 24, y: bag.y + bag.height + 14 } : { x: BOARD_SIZE + 20, y: head };

  const decks = {} as Record<Level, Rectangle>;
  const cards = new Map<CardId, Rectangle>();
  [...LEVELS].reverse().forEach((level, row) => {
    const y = market.y + row * (CARD.height + 10);
    decks[level] = { x: market.x, y, ...CARD };
    view.pyramid[level].forEach((id, index) => {
      if (id) cards.set(id, { x: market.x + (index + 1) * (CARD.width + GAP), y, ...CARD });
    });
  });
  const royalRow = {
    x: market.x,
    y: market.y + 3 * (CARD.height + 10),
    width: marketWidth,
    height: SMALL.height + 4,
  };
  const royals = new Map<RoyalId, Rectangle>();
  view.royals.forEach((id, index) => {
    royals.set(id, {
      x: royalRow.x + 110 + index * (SMALL.width + GAP),
      y: royalRow.y + 2,
      ...SMALL,
    });
  });

  const players = [...view.players].sort((a, b) => Number(b === playerId) - Number(a === playerId));
  const panels =
    shape !== 'wide'
      ? players.map((id, index) => {
          const panelWidth = (width - GAP) / 2;
          return layOutPanel(
            view,
            id,
            index * (panelWidth + GAP),
            Math.max(royalRow.y + royalRow.height, bag.y + bag.height) + 16,
            panelWidth,
          );
        })
      : players.map((id, index) =>
          layOutPanel(
            view,
            id,
            market.x + marketWidth + 20,
            head + index * (PANEL_HEIGHT + 12),
            300,
          ),
        );
  // The cards of the own panel are buttons too.
  for (const panel of panels) {
    for (const card of panel.reserved) if (card.id) cards.set(card.id, card.rect);
  }
  const bottom = Math.max(
    royalRow.y + royalRow.height,
    ...panels.map(({ rect }) => rect.y + rect.height),
  );
  return {
    width,
    height: bottom + 8,
    isTall,
    shape,
    status: { x: 0, y: 0, width, height: 62 },
    buttons: placed,
    board,
    spaces,
    bag,
    decks,
    cards,
    royals,
    royalRow,
    panels,
  };
}

export const contains = (rect: Rectangle, point: { x: number; y: number }) =>
  point.x >= rect.x &&
  point.x <= rect.x + rect.width &&
  point.y >= rect.y &&
  point.y <= rect.y + rect.height;

export const middle = (rect: Rectangle) => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height / 2,
});
