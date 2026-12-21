import {
  Camera,
  connectPointer,
  createAccessLayer,
  loadAssets,
  mix,
  prefersReducedMotion,
  startPixi,
  tween,
  type AccessItem,
  type Point,
  type Rectangle,
} from '@boardgame-studio/renderer-kit-pixi';
import {
  COLORS,
  getCard,
  GOALS,
  LEVELS,
  MAX_RESERVED,
  MAX_TOKENS,
  TOKENS,
  type CardId,
  type Command,
  type Event,
  type Level,
  type Token,
  type View,
} from 'gem-rivals/rules';
import type { BrowserHost, HostMessage, RendererUpdate } from '@boardgame-studio/renderer-protocol';
import {
  actionsOf as sharedActionsOf,
  canChoose,
  count,
  describeCard,
  describeEvent,
  describeWin,
  describeRoyal,
  findPrivilege,
  findTake,
  nameCard,
  TOKEN_COLORS,
  TOKEN_NAMES,
  toggleGem,
} from 'gem-rivals-shared';
import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import {
  contains,
  layOut,
  middle,
  type ButtonSpec,
  type Layout,
  type PanelLayout,
  SHAPES,
} from './layout.js';

type PlayerId = string;
type Update = RendererUpdate<View, Command, Event>;

/** How long things fly, at the normal speed. */
const DURATION = 450;
const PALETTE = {
  background: '#efe8da',
  text: '#1f2430',
  dim: '#5f5a50',
  alert: '#b3261e',
  panel: '#fbf7ee',
  active: '#8c6a0c',
  zone: '#f1e9d6',
  zoneEdge: '#b9a77a',
  primary: '#1f2430',
  button: '#ffffff',
  disabled: '#d9d3c5',
  mark: '#e8b923',
  offered: '#ffffff',
} as const;

const HIDDEN =
  'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap';

const actionsOf = <Type extends Command['type']>(update: Update, type: Type) =>
  sharedActionsOf(update.actions, type);

/** A card or a deck that the player can buy or reserve. */
type Thing =
  { readonly kind: 'card'; readonly id: CardId } | { readonly kind: 'deck'; readonly level: Level };

const thingKey = (thing: Thing) =>
  thing.kind === 'card' ? `card-${thing.id}` : `deck-${String(thing.level)}`;

/** What is being dragged: a card or a deck, or a gem of the board. */
type Drag =
  | { readonly kind: 'thing'; readonly thing: Thing; readonly node: Container }
  | { readonly kind: 'gem'; readonly space: number; readonly node: Container };

export interface Table {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

/**
 * The table of one player, drawn with Pixi: the status and the buttons of the moment, the board,
 * the market with the royal cards, and a panel for each player that is always in sight.
 */
export async function createTable(
  host: BrowserHost,
  send: (command: Command) => void,
): Promise<Table> {
  const root = document.createElement('div');
  root.style.cssText = 'position: relative; width: 100%; height: 100%; overflow: hidden';
  const alertElement = document.createElement('p');
  alertElement.setAttribute('role', 'alert');
  alertElement.style.cssText = HIDDEN;
  const announcer = document.createElement('p');
  announcer.setAttribute('aria-live', 'polite');
  announcer.style.cssText = HIDDEN;
  host.element.append(root);

  const assets = await loadAssets(host.assets, {
    onError: (error) => {
      host.reportNotice(`Gem Rivals: ${error.message}`);
    },
  });
  const missing = new Set<string>();
  const texture = (id: string): Texture | null => {
    const found = assets.getTexture(id);
    if (!found && !missing.has(id)) {
      missing.add(id);
      host.reportNotice(`Gem Rivals has no image "${id}".`);
    }
    return found;
  };

  const camera = new Camera();
  const world = new Container();
  const drawing = new Container();
  const flying = new Container();
  /** Who won, over the table for a while at the end. */
  const banner = new Container();
  banner.visible = false;
  let bannerTimer = 0;
  world.addChild(drawing, flying, banner);
  const pixi = await startPixi(root, {
    background: PALETTE.background,
    onResize: () => {
      paint();
    },
  });
  pixi.stage.addChild(world);
  const layer = createAccessLayer({
    label: 'Table',
    onActivate: (id) => {
      activate(id);
    },
  });
  root.append(layer.element, alertElement, announcer);

  let update: Update | null = null;
  let layout: Layout | null = null;
  let alert: string | null = null;
  /** Gems and pearls that the player marked on the board. */
  let spaces: readonly number[] = [];
  /** The gold that the player marked for a reservation. */
  let gold: number | null = null;
  /** A joker that waits for its color. */
  let joker: CardId | null = null;
  /** The card or deck that the player tapped, to buy or reserve it with a button. */
  let picked: Thing | null = null;
  let drag: Drag | null = null;
  let isWaiting = false;
  let isAnimating = false;
  /** The cards that come into the market now, from their decks. */
  let arriving = new Set<CardId>();
  let isStopped = false;
  const abort = new AbortController();
  const stopped = () => isStopped;

  const nameOf = (id: PlayerId) => update?.names[id] ?? id;

  const canBuy = (current: Update, id: CardId) =>
    actionsOf(current, 'BUY').some(({ card }) => card === id);
  const canReserve = (current: Update, thing: Thing) =>
    thing.kind === 'card'
      ? actionsOf(current, 'RESERVE').some(({ card }) => card === thing.id)
      : actionsOf(current, 'RESERVE_FROM_DECK').some(({ level }) => level === thing.level);
  const canAct = (current: Update, thing: Thing) =>
    (thing.kind === 'card' && canBuy(current, thing.id)) || canReserve(current, thing);
  const isReady = () => !isWaiting && !isAnimating;

  const findReserve = (current: Update, thing: Thing): Command | undefined => {
    const options: Command[] =
      thing.kind === 'card'
        ? actionsOf(current, 'RESERVE').filter(({ card }) => card === thing.id)
        : actionsOf(current, 'RESERVE_FROM_DECK').filter(({ level }) => level === thing.level);
    return options.find((option) => 'gold' in option && option.gold === gold) ?? options[0];
  };

  function play(command: Command | undefined): void {
    if (!command || !isReady()) return;
    spaces = [];
    gold = null;
    joker = null;
    picked = null;
    alert = null;
    alertElement.textContent = '';
    isWaiting = true;
    send(command);
    paint();
  }

  function buy(current: Update, id: CardId): void {
    const purchases = actionsOf(current, 'BUY').filter(({ card }) => card === id);
    if (purchases.length > 1) {
      // A joker needs its color first.
      joker = id;
      picked = null;
      paint();
      return;
    }
    play(purchases[0]);
  }

  /** The spaces that the player can mark, unmark or take now. */
  const findOffered = ({ actions, view }: Update): Set<number> =>
    new Set([
      ...sharedActionsOf(actions, 'TAKE_TOKEN').map((action) => action.space),
      ...view.board.flatMap((_token, space) =>
        canChoose(actions, view.board, { spaces, gold }, space) ? [space] : [],
      ),
    ]);

  function chooseSpace(space: number): void {
    const current = update;
    if (!current || !isReady()) return;
    const takeToken = actionsOf(current, 'TAKE_TOKEN').find((action) => action.space === space);
    if (takeToken) {
      play(takeToken);
      return;
    }
    if (!findOffered(current).has(space)) return;
    ({ spaces, gold } = toggleGem(current.view.board, { spaces, gold }, space));
    paint();
  }

  function describeStatus(current: Update): string {
    const { view, playerId } = current;
    if (view.winner) {
      const reason = view.winner.reason === 'color' ? 'one color' : view.winner.reason;
      return `${nameOf(view.winner.playerId)} wins with ${reason}`;
    }
    if (current.result) return 'The match is over';
    if (view.activePlayer === null) return 'Waiting';
    if (view.activePlayer !== playerId || current.actions.length === 0) {
      return `${nameOf(view.activePlayer)} is playing`;
    }
    if (isWaiting) return '';
    const { step } = view;
    switch (step?.type) {
      case 'TAKE_TOKEN':
        return `Take a ${step.color} gem from the board`;
      case 'STEAL':
        return `Take a gem or a pearl from ${nameOf(view.players.find((id) => id !== playerId) ?? '')}`;
      case 'CHOOSE_ROYAL':
        return 'Choose a royal card';
      case 'DISCARD': {
        const extra = (view.seats[playerId]?.tokenCount ?? 0) - MAX_TOKENS;
        return `Return ${count(extra, 'token')} to the bag`;
      }
      case undefined:
        break;
    }
    if (actionsOf(current, 'PASS').length > 0) return 'You can do nothing this turn';
    if (gold !== null && picked === null) return 'Now pick a card or a deck to reserve';
    return view.extraTurn
      ? 'Another turn: take gems, or buy or reserve a card'
      : 'Take gems, or buy or reserve a card';
  }

  function describeLast({ view }: Update): string | null {
    const last = view.lastAction;
    if (!last) return null;
    const name = nameOf(last.playerId);
    switch (last.type) {
      case 'TAKE':
        return `${name} took ${last.tokens.map((token) => TOKEN_NAMES[token]).join(', ')}`;
      case 'RESERVE':
        return last.card
          ? `${name} reserved a ${nameCard(getCard(last.card)).toLowerCase()}`
          : `${name} reserved a card of level ${String(last.level)}`;
      case 'BUY':
        return `${name} bought a ${nameCard(getCard(last.card)).toLowerCase()}`;
      case 'PASS':
        return `${name} passed`;
    }
  }

  /** The buttons of the moment, with the same words as the HTML renderer. */
  function findButtons(current: Update): ButtonSpec[] {
    const { view } = current;
    if (view.winner || current.result || current.actions.length === 0 || isWaiting) return [];
    const make = (
      id: string,
      text: string,
      tone: ButtonSpec['tone'] = 'normal',
      isEnabled = true,
    ) => ({
      id,
      text,
      tone,
      isEnabled,
    });
    switch (view.step?.type) {
      case 'STEAL':
        return actionsOf(current, 'STEAL').map((action) =>
          make(`steal-${action.token}`, `Take a ${TOKEN_NAMES[action.token]}`),
        );
      case 'DISCARD':
        return actionsOf(current, 'DISCARD').map((action) =>
          make(`discard-${action.token}`, `Return a ${TOKEN_NAMES[action.token]}`),
        );
      case 'TAKE_TOKEN':
      case 'CHOOSE_ROYAL':
        return [];
      case undefined:
        break;
    }
    const buttons: ButtonSpec[] = [];
    if (spaces.length > 0) {
      buttons.push(
        make('counter', `${String(spaces.length)} of 3 chosen`, 'label'),
        make(
          'take',
          `Take ${count(spaces.length, 'token')}`,
          'primary',
          findTake(current.actions, spaces) !== undefined,
        ),
      );
      if (findPrivilege(current.actions, spaces))
        buttons.push(make('privilege', 'Use a privilege'));
      buttons.push(make('clear', 'Clear'));
    }
    if (joker !== null) {
      const card = joker;
      for (const action of actionsOf(current, 'BUY').filter((each) => each.card === card)) {
        buttons.push(make(`buy-${action.color ?? ''}`, `Buy as ${action.color ?? ''}`, 'primary'));
      }
    } else if (picked) {
      if (picked.kind === 'card') {
        buttons.push(make('buy', 'Buy', 'primary', canBuy(current, picked.id)));
      }
      buttons.push(
        make(
          'reserve',
          gold === null ? 'Reserve' : 'Reserve with this gold',
          'normal',
          canReserve(current, picked),
        ),
      );
    }
    if (picked || joker !== null) buttons.push(make('cancel', 'Cancel'));
    if (actionsOf(current, 'REFILL').length > 0) buttons.push(make('refill', 'Refill the board'));
    if (actionsOf(current, 'PASS').length > 0) buttons.push(make('pass', 'Pass', 'primary'));
    return buttons;
  }

  /** Does what a button, a space, a card, a deck or a royal card is for. */
  function activate(id: string): void {
    const current = update;
    if (!current || !isReady()) return;
    const [kind = '', value = ''] = id.split(/-(.*)/s);
    switch (kind) {
      case 'space':
        chooseSpace(Number(value));
        return;
      case 'card':
      case 'deck': {
        const thing: Thing =
          kind === 'card' ? { kind, id: value as CardId } : { kind, level: Number(value) as Level };
        if (!canAct(current, thing)) return;
        joker = null;
        picked = picked && thingKey(picked) === id ? null : thing;
        paint();
        return;
      }
      case 'royal':
        play(actionsOf(current, 'CHOOSE_ROYAL').find((action) => action.royal === value));
        return;
      case 'take':
        play(findTake(current.actions, spaces));
        return;
      case 'privilege':
        play(findPrivilege(current.actions, spaces));
        return;
      case 'clear':
        spaces = [];
        paint();
        return;
      case 'buy':
        if (value) {
          const card = joker;
          play(
            actionsOf(current, 'BUY').find((each) => each.card === card && each.color === value),
          );
        } else if (picked?.kind === 'card') buy(current, picked.id);
        return;
      case 'reserve':
        if (picked) play(findReserve(current, picked));
        return;
      case 'cancel':
        picked = null;
        joker = null;
        paint();
        return;
      case 'refill':
        play(actionsOf(current, 'REFILL')[0]);
        return;
      case 'pass':
        play(actionsOf(current, 'PASS')[0]);
        return;
      case 'steal':
        play(actionsOf(current, 'STEAL').find((action) => action.token === value));
        return;
      case 'discard':
        play(actionsOf(current, 'DISCARD').find((action) => action.token === value));
        return;
    }
  }

  // Drawing.

  function sprite(id: string, { x, y, width, height }: Rectangle, fallback = '#c9c1ad'): Container {
    const found = texture(id);
    if (found) {
      const node = new Sprite(found);
      node.position.set(x, y);
      node.width = width;
      node.height = height;
      return node;
    }
    return new Graphics().roundRect(x, y, width, height, 6).fill(fallback);
  }

  /** A token of a color, drawn from its image, or as a colored circle without it. */
  function tokenNode(token: Token, rect: Rectangle): Container {
    return sprite(`tokens/${token}`, rect, TOKEN_COLORS[token].fill);
  }

  /**
   * Texts kept between paints, by their words and style. A new text is measured and uploaded again,
   * so the table reuses one that looks the same.
   */
  const spareTexts = new Map<string, Text[]>();
  let drawnTexts: [key: string, node: Text][] = [];

  const text = (
    content: string,
    x: number,
    y: number,
    size: number,
    {
      fill = PALETTE.text,
      weight = '400',
      width,
    }: { fill?: string; weight?: '400' | '700'; width?: number } = {},
  ) => {
    const key = JSON.stringify([content, size, fill, weight, width ?? 0]);
    const node =
      spareTexts.get(key)?.pop() ??
      new Text({
        text: content,
        style: {
          fill,
          fontSize: size,
          fontWeight: weight,
          fontFamily: 'system-ui, sans-serif',
          ...(width ? { wordWrap: true, wordWrapWidth: width } : {}),
        },
      });
    node.position.set(x, y);
    node.anchor.set(0);
    node.alpha = 1;
    drawnTexts.push([key, node]);
    return node;
  };

  /** Takes everything off the table. The texts become spare, and the rest is destroyed. */
  function clearDrawing(): void {
    const kept = new Set<Container>(drawnTexts.map(([, node]) => node));
    for (const child of drawing.removeChildren()) {
      if (!kept.has(child)) child.destroy({ children: true });
    }
    for (const [key, node] of drawnTexts) {
      const spare = spareTexts.get(key) ?? [];
      spare.push(node);
      spareTexts.set(key, spare);
    }
    drawnTexts = [];
  }

  /** Destroys the spare texts that the last paint did not use. */
  function dropSpareTexts(): void {
    for (const spare of spareTexts.values()) for (const node of spare) node.destroy();
    spareTexts.clear();
  }

  function drawHead(current: Update, next: Layout): void {
    const status = text(describeStatus(current), 0, 4, 22, { weight: '700', width: next.width });
    drawing.addChild(status);
    const last = describeLast(current);
    let y = status.y + status.height + 2;
    if (last) {
      const line = text(last, 0, y, 14, { fill: PALETTE.dim, width: next.width });
      drawing.addChild(line);
      y += line.height;
    }
    if (alert) drawing.addChild(text(alert, 0, y, 14, { fill: PALETTE.alert, weight: '700' }));
    for (const button of next.buttons) {
      const { x, y: top, width, height } = button.rect;
      if (button.tone === 'label') {
        drawing.addChild(text(button.text, x, top + 10, 15, { fill: PALETTE.dim, weight: '700' }));
        continue;
      }
      const isPrimary = button.tone === 'primary' && button.isEnabled;
      drawing.addChild(
        new Graphics()
          .roundRect(x, top, width, height, 8)
          .fill(isPrimary ? PALETTE.primary : button.isEnabled ? PALETTE.button : PALETTE.disabled)
          .stroke({ width: 1.5, color: PALETTE.primary, alpha: button.isEnabled ? 1 : 0.3 }),
      );
      const label = text(button.text, 0, 0, 15, {
        fill: isPrimary ? '#ffffff' : PALETTE.text,
        weight: '700',
      });
      label.anchor.set(0.5);
      label.position.set(x + width / 2, top + height / 2);
      label.alpha = button.isEnabled ? 1 : 0.5;
      drawing.addChild(label);
    }
  }

  function drawBoard(current: Update, next: Layout): void {
    const { view } = current;
    drawing.addChild(sprite('board', next.board, '#2c3042'));
    const offered = isReady() ? findOffered(current) : new Set<number>();
    view.board.forEach((token, space) => {
      const rect = next.spaces[space];
      if (!rect) return;
      const isChosen = spaces.includes(space) || gold === space;
      const inner = {
        x: rect.x + 7,
        y: rect.y + 7,
        width: rect.width - 14,
        height: rect.height - 14,
      };
      if (offered.has(space) && !isChosen) {
        drawing.addChild(
          new Graphics()
            .circle(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width / 2 - 3)
            .stroke({ width: 2, color: PALETTE.offered, alpha: 0.7 }),
        );
      }
      if (isChosen) {
        drawing.addChild(
          new Graphics()
            .circle(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width / 2 - 1)
            .stroke({ width: 5, color: PALETTE.mark }),
        );
      }
      if (token && !(drag?.kind === 'gem' && drag.space === space)) {
        drawing.addChild(tokenNode(token, inner));
      }
    });
    drawing.addChild(
      text(
        `Bag: ${String(view.bagCount)} · Privileges on the table: ${String(view.privileges)}`,
        next.bag.x,
        next.bag.y,
        14,
        { fill: PALETTE.dim },
      ),
    );
  }

  /** A mark around the card or deck that is picked, or that the player can use. */
  function outline(rect: Rectangle, isPicked: boolean): Graphics {
    return new Graphics()
      .roundRect(rect.x - 3, rect.y - 3, rect.width + 6, rect.height + 6, 10)
      .stroke({
        width: isPicked ? 5 : 2,
        color: isPicked ? PALETTE.mark : PALETTE.primary,
        alpha: isPicked ? 1 : 0.5,
      });
  }

  function drawMarket(current: Update, next: Layout): void {
    const { view } = current;
    const ready = isReady();
    for (const level of LEVELS) {
      const rect = next.decks[level];
      const deckCount = view.deckCounts[level];
      if (deckCount > 0) {
        drawing.addChild(sprite(`backs/${String(level)}`, rect, '#25365c'));
        const badge = text(
          String(deckCount),
          rect.x + rect.width - 10,
          rect.y + rect.height - 12,
          14,
          {
            fill: '#ffffff',
            weight: '700',
          },
        );
        badge.anchor.set(1, 1);
        drawing.addChild(badge);
      } else {
        drawing.addChild(
          new Graphics()
            .roundRect(rect.x, rect.y, rect.width, rect.height, 8)
            .stroke({ width: 2, color: PALETTE.zoneEdge }),
        );
      }
      const deck: Thing = { kind: 'deck', level };
      if (ready && canAct(current, deck)) {
        drawing.addChild(outline(rect, picked !== null && thingKey(picked) === thingKey(deck)));
      }
    }
    for (const [id, rect] of next.cards) {
      if (drag?.kind === 'thing' && drag.thing.kind === 'card' && drag.thing.id === id) continue;
      // The reserved cards are drawn with their panel.
      if (!LEVELS.some((level) => view.pyramid[level].includes(id))) continue;
      // A card that comes from its deck shows where it lands only when it is there.
      if (isAnimating && arriving.has(id)) continue;
      drawing.addChild(sprite(`cards/${id}`, rect));
      const thing: Thing = { kind: 'card', id };
      if (ready && canAct(current, thing)) {
        drawing.addChild(outline(rect, picked !== null && thingKey(picked) === thingKey(thing)));
      }
    }
    drawing.addChild(
      text('Royal cards', next.royalRow.x, next.royalRow.y + 28, 15, {
        fill: PALETTE.dim,
        weight: '700',
      }),
    );
    const canChooseRoyal = ready && actionsOf(current, 'CHOOSE_ROYAL').length > 0;
    for (const [id, rect] of next.royals) {
      drawing.addChild(sprite(`royals/${id}`, rect, '#f6ecd2'));
      if (canChooseRoyal) drawing.addChild(outline(rect, false));
    }
  }

  function drawPanel(current: Update, panel: PanelLayout): void {
    const { view, playerId } = current;
    const id = panel.playerId;
    const seat = view.seats[id];
    if (!seat) return;
    const isOwn = id === playerId;
    const isActive = view.activePlayer === id && !view.winner;
    const { x, y, width, height } = panel.rect;
    if (isActive) {
      // A soft glow around the panel of the player whose turn it is.
      const glow = new Graphics();
      for (let ring = 4; ring >= 1; ring--) {
        const grow = ring * 5;
        glow
          .roundRect(x - grow, y - grow, width + grow * 2, height + grow * 2, 12 + grow)
          .fill({ color: PALETTE.active, alpha: 0.07 });
      }
      drawing.addChild(glow);
    }
    drawing.addChild(
      new Graphics()
        .roundRect(x, y, width, height, 12)
        .fill(PALETTE.panel)
        .stroke({ width: isActive ? 4 : 1.5, color: isActive ? PALETTE.active : PALETTE.zoneEdge }),
    );
    drawing.addChild(
      text(
        `${isActive ? '▶ ' : ''}${nameOf(id)}${isOwn ? ' (you)' : ''}: ${count(seat.points, 'point')}`,
        x + 10,
        y + 8,
        17,
        { weight: '700', width: width - 20 },
      ),
    );
    const best = Math.max(...COLORS.map((color) => seat.colorPoints[color]));
    drawing.addChild(
      text(
        `Points ${String(seat.points)}/${String(GOALS.points)} · Crowns ${String(seat.crowns)}/${String(GOALS.crowns)} · One color ${String(best)}/${String(GOALS.color)} · Privileges ${String(seat.privileges)}`,
        x + 10,
        y + 32,
        12,
        { fill: PALETTE.dim, width: width - 20 },
      ),
    );
    for (const token of TOKENS) {
      const rect = panel.tokens[token];
      const amount = seat.tokens[token];
      const icon = tokenNode(token, {
        x: rect.x + 4,
        y: rect.y,
        width: rect.width - 8,
        height: rect.width - 8,
      });
      icon.alpha = amount > 0 ? 1 : 0.3;
      drawing.addChild(icon);
      const label = text(String(amount), rect.x + rect.width / 2, rect.y + rect.width - 6, 14, {
        weight: '700',
      });
      label.anchor.set(0.5, 0);
      drawing.addChild(label);
      const bonus = token === 'pearl' || token === 'gold' ? 0 : seat.bonuses[token];
      if (bonus > 0) {
        const tag = text(
          `+${String(bonus)}`,
          rect.x + rect.width / 2,
          rect.y + rect.width + 10,
          12,
          {
            fill: TOKEN_COLORS[token].dark,
            weight: '700',
          },
        );
        tag.anchor.set(0.5, 0);
        drawing.addChild(tag);
      }
    }
    const zone = (rect: Rectangle) =>
      new Graphics()
        .roundRect(rect.x, rect.y, rect.width, rect.height, 8)
        .fill(PALETTE.zone)
        .stroke({
          width: isOwn && drag ? 3 : 1,
          color: isOwn && drag ? PALETTE.mark : PALETTE.zoneEdge,
        });
    drawing.addChild(zone(panel.buy));
    const owned = COLORS.filter((color) => seat.bonuses[color] > 0);
    drawing.addChild(
      text(
        isOwn ? 'Bonuses (drop a card here to buy it)' : 'Bonuses',
        panel.buy.x + 8,
        panel.buy.y + 5,
        12,
        { fill: PALETTE.dim, width: panel.buy.width - 16 },
      ),
    );
    // Each colour of the cards bought, as a little stack of cards with its count.
    let chipX = panel.buy.x + 8;
    const chipY = panel.buy.y + 22;
    for (const color of owned) {
      const colors = TOKEN_COLORS[color];
      drawing.addChild(
        new Graphics()
          .roundRect(chipX + 3, chipY - 2, 30, 22, 4)
          .fill({ color: colors.dark, alpha: 0.6 })
          .roundRect(chipX, chipY, 30, 22, 4)
          .fill(colors.fill)
          .stroke({ width: 1.5, color: colors.dark }),
      );
      const label = text(String(seat.bonuses[color]), chipX + 15, chipY + 11, 14, {
        weight: '700',
        fill: color === 'white' ? '#1f2430' : '#ffffff',
      });
      label.anchor.set(0.5);
      drawing.addChild(label);
      chipX += 38;
    }
    const extra = [
      owned.length === 0 ? 'No cards yet' : '',
      seat.royals.length > 0 ? `♛ ${count(seat.royals.length, 'royal card')}` : '',
    ].filter(Boolean);
    if (extra.length > 0) {
      drawing.addChild(
        text(extra.join(' · '), chipX + (owned.length > 0 ? 4 : 0), chipY + 3, 12, {
          width: panel.buy.x + panel.buy.width - chipX - 8,
        }),
      );
    }
    drawing.addChild(zone(panel.reserve));
    drawing.addChild(
      text(
        `Reserved ${String(seat.reserved.length)}/${String(MAX_RESERVED)}${isOwn ? ' (drop a card or a deck here)' : ''}`,
        panel.reserve.x + 8 + panel.reserved.length * 62,
        panel.reserve.y + 8,
        12,
        { fill: PALETTE.dim, width: panel.reserve.width - 16 - panel.reserved.length * 62 },
      ),
    );
    for (const card of panel.reserved) {
      if (card.id === null) {
        drawing.addChild(sprite(`backs/${String(card.level)}`, card.rect, '#25365c'));
        continue;
      }
      if (drag?.kind === 'thing' && drag.thing.kind === 'card' && drag.thing.id === card.id)
        continue;
      drawing.addChild(sprite(`cards/${card.id}`, card.rect));
      const thing: Thing = { kind: 'card', id: card.id };
      if (isOwn && isReady() && canAct(current, thing)) {
        drawing.addChild(
          outline(card.rect, picked !== null && thingKey(picked) === thingKey(thing)),
        );
      }
    }
  }

  /** Draws the whole table again for the current update and the choices of the player. */
  function paint(): void {
    const current = update;
    if (!current || isStopped) return;
    // The shape of the table that shows it largest on this screen.
    const buttons = findButtons(current);
    const fit = ({ width, height }: Layout) =>
      Math.min((pixi.size.width - 16) / width, (pixi.size.height - 16) / height);
    const next = SHAPES.map((shape) =>
      layOut(current.view, current.playerId, shape, buttons),
    ).reduce((best, item) => (fit(item) > fit(best) + 0.01 ? item : best));
    const isTall = next.shape;
    layout = next;
    camera.update(
      {
        bounds: { x: 0, y: 0, width: next.width, height: next.height },
        insets: { top: 8, right: 8, bottom: 8, left: 8 },
        maxZoom: 1.5,
        resetKey: String(isTall),
      },
      pixi.size,
    );
    clearDrawing();
    drawHead(current, next);
    drawBoard(current, next);
    drawMarket(current, next);
    for (const panel of next.panels) drawPanel(current, panel);
    dropSpareTexts();
    if (drag) flying.addChild(drag.node);
    place();
  }

  function toScreen({ x, y, width, height }: Rectangle): Rectangle {
    const corner = camera.toScreen({ x, y });
    const { scale } = camera.view;
    return { ...corner, width: width * scale, height: height * scale };
  }

  /** Puts the world where the camera says, and the invisible elements over the things. */
  function place(): void {
    const { x, y, scale } = camera.view;
    world.position.set(x, y);
    world.scale.set(scale);
    const visit = (node: Container) => {
      if (node instanceof Text) node.resolution = window.devicePixelRatio * scale;
      for (const child of node.children) visit(child);
    };
    visit(world);
    describe();
    pixi.redraw();
  }

  /** Tells the access layer what is on the table, in the order of reading. */
  function describe(): void {
    const current = update;
    const next = layout;
    if (!current || !next) return;
    const { view, playerId } = current;
    const ready = isReady();
    const last = describeLast(current);
    const items: AccessItem[] = [
      {
        id: 'status',
        label: [describeStatus(current), last].filter(Boolean).join('. ') || 'Gem Rivals',
        bounds: toScreen(next.status),
      },
    ];
    for (const button of next.buttons) {
      items.push({
        id: button.id,
        label: button.text,
        bounds: toScreen(button.rect),
        ...(button.tone === 'label'
          ? {}
          : { isUsable: true, isDisabled: !ready || !button.isEnabled }),
      });
    }
    const offered = ready ? findOffered(current) : new Set<number>();
    view.board.forEach((token, space) => {
      const rect = next.spaces[space];
      if (!rect) return;
      items.push({
        id: `space-${String(space)}`,
        label: `${token ? TOKEN_NAMES[token] : 'Empty'}, row ${String(Math.floor(space / 5) + 1)}, column ${String((space % 5) + 1)}`,
        bounds: toScreen(rect),
        isUsable: true,
        isPressed: spaces.includes(space) || gold === space,
        isDisabled: !offered.has(space),
      });
    });
    items.push({
      id: 'bag',
      label: `Bag: ${String(view.bagCount)}. Privileges on the table: ${String(view.privileges)}`,
      bounds: toScreen(next.bag),
    });
    const thingItem = (thing: Thing, label: string, rect: Rectangle): AccessItem => {
      const usable = canAct(current, thing);
      return {
        id: thingKey(thing),
        label,
        bounds: toScreen(rect),
        isUsable: usable,
        ...(usable
          ? {
              isPressed: picked !== null && thingKey(picked) === thingKey(thing),
              isDisabled: !ready,
            }
          : {}),
      };
    };
    for (const level of [...LEVELS].reverse()) {
      items.push(
        thingItem(
          { kind: 'deck', level },
          `Deck of level ${String(level)}, ${count(view.deckCounts[level], 'card')}`,
          next.decks[level],
        ),
      );
      for (const id of view.pyramid[level]) {
        const rect = id ? next.cards.get(id) : undefined;
        if (id && rect) items.push(thingItem({ kind: 'card', id }, describeCard(id), rect));
      }
    }
    const royalChoices = actionsOf(current, 'CHOOSE_ROYAL');
    for (const [id, rect] of next.royals) {
      const usable = royalChoices.some((action) => action.royal === id);
      items.push({
        id: `royal-${id}`,
        label: describeRoyal(id),
        bounds: toScreen(rect),
        isUsable: usable,
        ...(usable ? { isDisabled: !ready } : {}),
      });
    }
    for (const panel of next.panels) {
      const id = panel.playerId;
      const seat = view.seats[id];
      if (!seat) continue;
      const isOwn = id === playerId;
      const best = Math.max(...COLORS.map((color) => seat.colorPoints[color]));
      const tokens = TOKENS.filter((token) => seat.tokens[token] > 0).map((token) =>
        count(seat.tokens[token], TOKEN_NAMES[token]),
      );
      const bonuses = COLORS.filter((color) => seat.bonuses[color] > 0).map(
        (color) => `${String(seat.bonuses[color])} ${color}`,
      );
      items.push({
        id: `player-${id}`,
        label: `${nameOf(id)}${isOwn ? ' (you)' : ''}: ${count(seat.points, 'point')}${view.activePlayer === id ? ', playing' : ''}. Crowns ${String(seat.crowns)}/${String(GOALS.crowns)}, one color ${String(best)}/${String(GOALS.color)}, privileges ${String(seat.privileges)}. Tokens, ${String(seat.tokenCount)} of ${String(MAX_TOKENS)}: ${tokens.join(', ') || 'none'}. Bonuses: ${bonuses.join(', ') || 'none'}${seat.royals.length > 0 ? `; ${count(seat.royals.length, 'royal card')}` : ''}`,
        bounds: toScreen({ ...panel.rect, height: panel.buy.y - panel.rect.y }),
      });
      if (isOwn) {
        items.push({
          id: 'zone-buy',
          label: 'Bonuses: drop a card here to buy it',
          bounds: toScreen(panel.buy),
        });
        items.push({
          id: 'zone-reserve',
          label: `Reserved ${String(seat.reserved.length)}/${String(MAX_RESERVED)}: drop a card or a deck here to reserve it`,
          bounds: toScreen(panel.reserve),
        });
      }
      for (const card of panel.reserved) {
        items.push(
          card.id === null
            ? {
                id: `reserved-${id}-${String(card.level)}-${String(card.rect.x)}`,
                label: `A reserved card of level ${String(card.level)}`,
                bounds: toScreen(card.rect),
              }
            : thingItem({ kind: 'card', id: card.id }, describeCard(card.id), card.rect),
        );
      }
    }
    layer.update(items);
  }

  // Input.

  /** What is under a point of the world, as an ID of `activate`. */
  function hitAt(point: Point): string | null {
    const next = layout;
    if (!next) return null;
    const button = next.buttons.find(({ rect, tone }) => tone !== 'label' && contains(rect, point));
    if (button) return button.id;
    const space = next.spaces.findIndex((rect) => contains(rect, point));
    if (space >= 0) return `space-${String(space)}`;
    for (const [id, rect] of next.cards) if (contains(rect, point)) return `card-${id}`;
    for (const level of LEVELS)
      if (contains(next.decks[level], point)) return `deck-${String(level)}`;
    for (const [id, rect] of next.royals) if (contains(rect, point)) return `royal-${id}`;
    return null;
  }

  const ownPanel = () => layout?.panels.find(({ playerId }) => playerId === update?.playerId);

  function startDrag(id: string): boolean {
    const current = update;
    const next = layout;
    if (!current || !next || !isReady()) return false;
    const [kind = '', value = ''] = id.split(/-(.*)/s);
    if (kind === 'card' || kind === 'deck') {
      const thing: Thing =
        kind === 'card' ? { kind, id: value as CardId } : { kind, level: Number(value) as Level };
      if (!canAct(current, thing)) return false;
      const rect = thing.kind === 'card' ? next.cards.get(thing.id) : next.decks[thing.level];
      if (!rect) return false;
      const node = new Container();
      node.addChild(
        sprite(thing.kind === 'card' ? `cards/${thing.id}` : `backs/${String(thing.level)}`, {
          x: -rect.width / 2,
          y: -rect.height / 2,
          width: rect.width,
          height: rect.height,
        }),
      );
      node.position.set(rect.x + rect.width / 2, rect.y + rect.height / 2);
      drag = { kind: 'thing', thing, node };
      return true;
    }
    if (kind === 'space') {
      const space = Number(value);
      const token = current.view.board[space];
      const rect = next.spaces[space];
      if (!token || !rect || !findOffered(current).has(space)) return false;
      const node = new Container();
      node.addChild(
        tokenNode(token, {
          x: -rect.width / 2 + 7,
          y: -rect.height / 2 + 7,
          width: rect.width - 14,
          height: rect.height - 14,
        }),
      );
      node.position.set(rect.x + rect.width / 2, rect.y + rect.height / 2);
      drag = { kind: 'gem', space, node };
      return true;
    }
    return false;
  }

  function finishDrag(point: Point): void {
    const current = update;
    const held = drag;
    drag = null;
    if (held) held.node.destroy({ children: true });
    const panel = ownPanel();
    if (!current || !held || !panel) {
      paint();
      return;
    }
    if (held.kind === 'gem') {
      if (!contains(panel.rect, point)) {
        paint();
        return;
      }
      // A gem dropped on the own panel takes it with the gems chosen so far.
      const space = held.space;
      if (current.view.board[space] === 'gold') {
        gold = space;
        paint();
        return;
      }
      const tokenTake = actionsOf(current, 'TAKE_TOKEN').find((action) => action.space === space);
      if (tokenTake) {
        play(tokenTake);
        return;
      }
      const chosen = spaces.includes(space) ? spaces : [...spaces, space].sort((a, b) => a - b);
      const command = findTake(current.actions, chosen) ?? findPrivilege(current.actions, chosen);
      if (command) play(command);
      else {
        spaces = chosen.length > 3 ? [space] : chosen;
        paint();
      }
      return;
    }
    const { thing } = held;
    if (contains(panel.reserve, point) && canReserve(current, thing)) {
      play(findReserve(current, thing));
      return;
    }
    if (contains(panel.rect, point) && thing.kind === 'card' && canBuy(current, thing.id)) {
      buy(current, thing.id);
      return;
    }
    paint();
  }

  const stopPointer = connectPointer(pixi.canvas, {
    hover: (point) => {
      const id = point ? hitAt(camera.toWorld(point)) : null;
      pixi.canvas.style.cursor = id ? 'pointer' : 'default';
    },
    press: (point) => {
      const id = hitAt(camera.toWorld(point));
      if (id && startDrag(id)) return 'drag';
      return 'pan';
    },
    click: (point) => {
      if (drag) {
        drag.node.destroy({ children: true });
        drag = null;
      }
      const id = hitAt(camera.toWorld(point));
      if (id) activate(id);
      else paint();
    },
    drag: (point) => {
      if (!drag) return;
      const at = camera.toWorld(point);
      if (drag.node.parent !== flying) {
        flying.addChild(drag.node);
        paint();
      }
      drag.node.position.set(at.x, at.y);
      pixi.redraw();
    },
    drop: (point) => {
      finishDrag(camera.toWorld(point));
    },
    cancel: () => {
      if (drag) drag.node.destroy({ children: true });
      drag = null;
      paint();
    },
    panBy: (x, y) => {
      camera.panBy(x, y);
      place();
    },
    zoomBy: (factor, around) => {
      camera.zoomBy(factor, around);
      place();
    },
    canMove: () => camera.canMove,
  });

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || (picked === null && joker === null)) return;
    picked = null;
    joker = null;
    paint();
  };
  layer.element.addEventListener('keydown', onKey);

  // Animation.

  interface Flight {
    readonly node: Container;
    readonly from: Point;
    readonly to: Point;
    /** When it starts, as a part of the whole motion, so that gems fly one after another. */
    delay: number;
    /** How much the node grows to fit its place at the end: a card shrinks into a panel. */
    readonly scale: number;
    /** A card that comes face down from its deck turns over on its way. */
    readonly turn: Container | null;
  }

  function flight(id: string, from: Rectangle, to: Rectangle, fallback?: string): Flight {
    const node = new Container();
    node.addChild(
      sprite(
        id,
        { x: -from.width / 2, y: -from.height / 2, width: from.width, height: from.height },
        fallback,
      ),
    );
    const start = middle(from);
    node.position.set(start.x, start.y);
    flying.addChild(node);
    return {
      node,
      from: start,
      to: middle(to),
      delay: 0,
      scale: Math.min(to.width / from.width, to.height / from.height),
      turn: null,
    };
  }

  /** The flights of the events: taken gems, paid gems, and bought or reserved cards. */
  function findFlights(
    before: Layout,
    after: Layout,
    view: View,
    events: readonly Event[],
  ): Flight[] {
    const flights: Flight[] = [];
    const panelOf = (layoutOf: Layout, id: PlayerId) =>
      layoutOf.panels.find(({ playerId }) => playerId === id);
    const tokenFlight = (token: Token, from: Rectangle | undefined, to: Rectangle | undefined) => {
      if (from && to) flights.push(flight(`tokens/${token}`, from, to, TOKEN_COLORS[token].fill));
    };
    const cardRect = (id: CardId) => before.cards.get(id);
    for (const event of events) {
      const fromPanel = panelOf(before, event.playerId);
      const toPanel = panelOf(after, event.playerId);
      switch (event.type) {
        case 'TOKENS_TAKEN':
          event.spaces.forEach((space, index) => {
            const token = event.tokens[index];
            if (token) tokenFlight(token, before.spaces[space], toPanel?.tokens[token]);
          });
          break;
        case 'PRIVILEGE_USED':
          tokenFlight(event.token, before.spaces[event.space], toPanel?.tokens[event.token]);
          break;
        case 'CARD_RESERVED': {
          tokenFlight('gold', before.spaces[event.gold], toPanel?.tokens.gold);
          const from = event.card ? cardRect(event.card) : before.decks[event.level];
          const to = toPanel?.reserved.at(-1)?.rect;
          if (from && to) {
            flights.push(
              flight(event.card ? `cards/${event.card}` : `backs/${String(event.level)}`, from, to),
            );
          }
          break;
        }
        case 'CARD_BOUGHT': {
          const from = cardRect(event.card);
          if (from && toPanel) flights.push(flight(`cards/${event.card}`, from, toPanel.buy));
          for (const token of TOKENS) {
            const paid = event.paid[token] ?? 0;
            for (let index = 0; index < paid; index++) {
              tokenFlight(token, fromPanel?.tokens[token], after.bag);
            }
          }
          break;
        }
        case 'TOKEN_STOLEN':
          tokenFlight(
            event.token,
            panelOf(before, event.from)?.tokens[event.token],
            toPanel?.tokens[event.token],
          );
          break;
        case 'TOKEN_RETURNED':
          tokenFlight(event.token, fromPanel?.tokens[event.token], after.bag);
          break;
        case 'BOARD_REFILLED':
          for (const space of event.spaces) {
            const token = view.board[space];
            if (token) tokenFlight(token, before.bag, after.spaces[space]);
          }
          break;
        case 'ROYAL_TAKEN': {
          const from = before.royals.get(event.royal);
          if (from && toPanel) flights.push(flight(`royals/${event.royal}`, from, toPanel.buy));
          break;
        }
        case 'PRIVILEGE_GIVEN':
        case 'EXTRA_TURN':
        case 'GAME_WON':
          break;
      }
    }
    // A card that is new in the market comes face down from its deck and turns over.
    for (const level of LEVELS) {
      for (const id of view.pyramid[level]) {
        if (!id || before.cards.has(id)) continue;
        const to = after.cards.get(id);
        if (!to) continue;
        const item = flight(`cards/${id}`, before.decks[level], to);
        const back = sprite(
          `backs/${String(level)}`,
          {
            x: -to.width / 2,
            y: -to.height / 2,
            width: to.width,
            height: to.height,
          },
          '#25365c',
        );
        item.node.addChild(back);
        flights.push({ ...item, delay: 0.25, turn: back });
      }
    }
    // Gems and cards set off one after another, and the last lands at the end.
    const count = flights.filter(({ turn }) => turn === null).length;
    let index = 0;
    for (const item of flights) {
      if (item.turn !== null) continue;
      item.delay = count > 1 ? (index / (count - 1)) * 0.25 : 0;
      index += 1;
    }
    return flights;
  }

  /** Shows who won for a while, over the middle of the table. It does not hold up the game. */
  function showBanner(current: Update, speed: number, isMoving: boolean): void {
    const winner = current.view.winner;
    if (!winner || !layout) return;
    const { title, detail, isMine } = describeWin(
      winner,
      current.playerId,
      nameOf(winner.playerId),
    );
    for (const child of banner.removeChildren()) child.destroy({ children: true });
    const heading = text(title, 0, -14, 28, { weight: '700', fill: '#1f2430' });
    const words = text(detail, 0, 20, 16, { fill: '#1f2430' });
    heading.anchor.set(0.5);
    words.anchor.set(0.5);
    const width = Math.max(heading.width, words.width) + 70;
    banner.addChild(
      new Graphics()
        .roundRect(-width / 2 + 5, -44, width, 96, 16)
        .fill({ color: '#000000', alpha: 0.3 })
        .roundRect(-width / 2, -48, width, 96, 16)
        .fill(isMine ? '#7fd18b' : PALETTE.active)
        .stroke({ width: 3, color: '#ffffff', alpha: 0.8 }),
      heading,
      words,
    );
    banner.position.set(layout.width / 2, layout.height / 2);
    banner.visible = true;
    banner.alpha = 1;
    banner.scale.set(1);
    if (isMoving) {
      void tween({
        duration: 360 / speed,
        signal: abort.signal,
        onUpdate: (amount) => {
          banner.scale.set(0.6 + 0.4 * amount + Math.sin(amount * Math.PI) * 0.08);
          banner.alpha = amount;
          pixi.redraw();
        },
      });
    }
    window.clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => {
      banner.visible = false;
      pixi.redraw();
    }, 3200 / speed);
    pixi.redraw();
  }

  /** A burst where something lands, from 0 to 1. */
  function landing(at: Point, color: string): (amount: number) => void {
    const ring = new Graphics();
    flying.addChild(ring);
    return (amount) => {
      ring.clear();
      if (amount <= 0 || amount >= 1) return;
      ring
        .circle(at.x, at.y, 10 + amount * 22)
        .stroke({ width: 4 * (1 - amount), color, alpha: 1 - amount });
    };
  }

  async function animate(before: Layout, events: readonly Event[], speed: number): Promise<void> {
    const current = update;
    const after = layout;
    if (!current || !after) return;
    const flights = findFlights(before, after, current.view, events);
    if (flights.length === 0) return;
    const bursts = flights.map(({ to }) => landing(to, PALETTE.active));
    // Each flight takes this part of the whole, then its burst a fifth; the last ends at the end.
    const span = 0.55;
    await tween({
      duration: (DURATION * 1.6) / speed,
      signal: abort.signal,
      onUpdate: (progress) => {
        flights.forEach(({ node, from, to, delay, scale, turn }, index) => {
          const local = Math.min(Math.max((progress - delay) / span, 0), 1);
          const eased = local < 0.5 ? 2 * local * local : 1 - (-2 * local + 2) ** 2 / 2;
          // Things fly in an arc over the table, a little larger at its top.
          const height = Math.min(Math.hypot(to.x - from.x, to.y - from.y) * 0.25, 90);
          node.position.set(
            mix(from.x, to.x, eased),
            mix(from.y, to.y, eased) - Math.sin(eased * Math.PI) * height,
          );
          node.scale.set(mix(1, scale, eased) * (1 + Math.sin(eased * Math.PI) * 0.15));
          node.visible = progress >= delay || turn !== null;
          if (turn) {
            // The back shows for the first half, and the face after it.
            node.scale.x *= Math.max(Math.abs(1 - 2 * eased), 0.02);
            turn.visible = eased < 0.5;
          }
          bursts[index]?.((progress - delay - span) / 0.2);
        });
        pixi.redraw();
      },
    });
    for (const { node } of flights) node.destroy({ children: true });
    flying.removeChildren().forEach((child) => child.destroy({ children: true }));
  }

  return {
    async receive(message) {
      if (message.type === 'refused') {
        isWaiting = false;
        alert = message.refusal.message;
        alertElement.textContent = alert;
        spaces = [];
        gold = null;
        joker = null;
        picked = null;
        paint();
        return null;
      }
      const before = update ? layout : null;
      update = message;
      isWaiting = false;
      spaces = [];
      gold = null;
      joker = null;
      picked = null;
      alert = null;
      alertElement.textContent = '';
      if (drag) drag.node.destroy({ children: true });
      drag = null;
      const said = message.events
        .map((event) => describeEvent(event, nameOf))
        .filter((line) => line !== null);
      if (said.length > 0) announcer.textContent = said.join('. ');
      const speed = Math.max(host.getAnimationSpeed(), 0.1);
      // After a jump, as in a replay, nothing moves: the table is simply as it is.
      const isMoving =
        before !== null &&
        message.events.length > 0 &&
        DURATION / speed >= 4 &&
        !prefersReducedMotion();
      if (isMoving) {
        arriving = new Set(
          LEVELS.flatMap((level) =>
            message.view.pyramid[level].flatMap((id) => (id && !before.cards.has(id) ? [id] : [])),
          ),
        );
        isAnimating = true;
        try {
          paint();
          await animate(before, message.events, speed);
        } finally {
          isAnimating = false;
        }
      }
      if (stopped()) return null;
      paint();
      if (message.events.some(({ type }) => type === 'GAME_WON')) {
        showBanner(message, speed, !prefersReducedMotion());
      }
      pixi.draw();
      return message.revision;
    },
    stop() {
      isStopped = true;
      window.clearTimeout(bannerTimer);
      abort.abort();
      stopPointer();
      layer.element.removeEventListener('keydown', onKey);
      layer.stop();
      pixi.stop();
      assets.destroy();
      root.remove();
    },
  };
}
