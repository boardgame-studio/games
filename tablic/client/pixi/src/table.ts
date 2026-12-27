import {
  Camera,
  connectPointer,
  createAccessLayer,
  describeTurn,
  loadAssets,
  mix,
  prefersReducedMotion,
  startPixi,
  tween,
  type AccessItem,
  type Point,
  type Rectangle,
} from '@boardgame-studio/renderer-kit-pixi';
import type { PlayingCard } from '@boardgame-studio/plugin-playing-cards/core';
import {
  CARD_BACK_ASSET,
  CARD_SIZE,
  CardStack,
  FaceCard,
  getCardBounds,
  getCardName,
  spreadCards,
  type CardPose,
} from '@boardgame-studio/plugin-playing-cards/pixi';
import { getTeam, getValue, type Command, type Event, type View } from 'tablic/rules';
import type { BrowserHost, HostMessage, RendererUpdate } from '@boardgame-studio/renderer-protocol';
import { Container, Graphics, Text } from 'pixi.js';
import { previewSets } from './sets.js';

type PlayerId = string;
type Update = RendererUpdate<View, Command, Event>;
type Take = Extract<Command, { type: 'TAKE' }>;

/** How long cards take to come and go, at the normal speed. */
const DURATION = 380;
type Seat = 'bottom' | 'left' | 'top' | 'right';
/** The seats around the table by the number of players, in the order of play. */
const SEATS: Readonly<Record<number, readonly Seat[]>> = {
  2: ['bottom', 'top'],
  3: ['bottom', 'left', 'right'],
  4: ['bottom', 'left', 'top', 'right'],
};

const COLORS = {
  background: '#1d3346',
  felt: '#2a5d7c',
  text: '#f4f1ea',
  dim: '#c8d6df',
  legal: '#f7c948',
  chosen: '#7fd18b',
  preview: '#f7c948',
  active: '#f7c948',
  button: '#f7c948',
  buttonText: '#1f2430',
} as const;

const HIDDEN =
  'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap';

export interface Table {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

const plural = (count: number, word: string) => `${String(count)} ${word}${count === 1 ? '' : 's'}`;
const listCards = (cards: readonly PlayingCard[]) => cards.map(getCardName).join(', ');
const byValue = (cards: readonly PlayingCard[]) =>
  [...cards].sort((a, b) => getValue(a) - getValue(b) || (a < b ? -1 : 1));
const contains = ({ x, y, width, height }: Rectangle, point: Point) =>
  point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height;
const isSubset = (cards: readonly PlayingCard[], of: ReadonlySet<PlayingCard>) =>
  cards.every((card) => of.has(card));

/** What happened, in words, for the announcements. */
function describeEvent(event: Event, name: (id: PlayerId) => string): string {
  switch (event.type) {
    case 'CARD_PLAYED':
      return `${name(event.playerId)} played the ${getCardName(event.card)}`;
    case 'CARDS_TAKEN':
      return `${name(event.playerId)} took ${listCards(event.cards)}`;
    case 'TABLA':
      return `Tabla for ${name(event.playerId)}!`;
    case 'HANDS_DEALT':
      return `New hands of ${plural(event.count, 'card')}`;
    case 'REST_TAKEN':
      return `${name(event.playerId)} gets the last ${plural(event.cards.length, 'card')} of the table`;
    case 'DEAL_SCORED':
      return 'The deal is over';
    case 'DEAL_STARTED':
      return `A new deal. ${name(event.dealer)} deals`;
  }
}

/** Where the parts of the table lie in the world, for a wide or a tall screen. */
interface Geometry {
  readonly width: number;
  readonly height: number;
  readonly felt: Rectangle;
  readonly seats: Readonly<Record<Seat, Point>>;
  /** The pile of taken cards of the team whose first player sits at a seat. */
  readonly piles: Readonly<Record<Seat, Point>>;
  /** The open cards of the table, in rows. */
  readonly table: Rectangle;
  readonly tableCard: number;
  /** The played card that is taking cards, and what it took so far. */
  readonly play: Point;
  readonly finish: Rectangle;
  readonly handY: number;
  readonly handWidth: number;
  readonly backWidth: number;
}

function geometry(isTall: boolean): Geometry {
  if (isTall) {
    const width = 600;
    return {
      width,
      height: 960,
      felt: { x: 0, y: 84, width, height: 580 },
      seats: {
        bottom: { x: 250, y: 900 },
        left: { x: 52, y: 400 },
        top: { x: width / 2, y: 150 },
        right: { x: width - 52, y: 400 },
      },
      piles: {
        bottom: { x: 490, y: 892 },
        left: { x: 52, y: 560 },
        top: { x: 460, y: 150 },
        right: { x: width - 52, y: 560 },
      },
      table: { x: 106, y: 330, width: 388, height: 320 },
      tableCard: 68,
      play: { x: 200, y: 268 },
      finish: { x: 330, y: 240, width: 160, height: 48 },
      handY: 770,
      handWidth: width - 16,
      backWidth: 50,
    };
  }
  const width = 1000;
  return {
    width,
    height: 800,
    felt: { x: 0, y: 84, width, height: 490 },
    seats: {
      bottom: { x: 430, y: 760 },
      left: { x: 90, y: 300 },
      top: { x: width / 2, y: 150 },
      right: { x: width - 90, y: 300 },
    },
    piles: {
      bottom: { x: 800, y: 740 },
      left: { x: 90, y: 470 },
      top: { x: 680, y: 150 },
      right: { x: width - 90, y: 470 },
    },
    table: { x: 220, y: 330, width: 560, height: 240 },
    tableCard: 80,
    play: { x: 400, y: 260 },
    finish: { x: 560, y: 236, width: 180, height: 48 },
    handY: 650,
    handWidth: 640,
    backWidth: 60,
  };
}

/** The table of one player: the others, the open cards, the card in play, the hand and the piles. */
export async function createTable(
  host: BrowserHost,
  send: (command: Command) => void,
): Promise<Table> {
  const root = document.createElement('div');
  root.style.cssText = 'position: relative; width: 100%; height: 100%; overflow: hidden';
  const alert = document.createElement('p');
  alert.setAttribute('role', 'alert');
  alert.style.cssText = HIDDEN;
  const announcer = document.createElement('p');
  announcer.setAttribute('aria-live', 'polite');
  announcer.style.cssText = HIDDEN;
  host.element.append(root);

  let hasMissing = false;
  const assets = await loadAssets(host.assets, {
    onError: (error) => {
      if (hasMissing) return;
      hasMissing = true;
      host.reportNotice(`Tablić: ${error.message}`);
    },
  });
  if (!(CARD_BACK_ASSET in host.assets)) {
    hasMissing = true;
    host.reportNotice(`Tablić has no image "${CARD_BACK_ASSET}".`);
  }
  const backTexture = assets.getTexture(CARD_BACK_ASSET);

  const camera = new Camera();
  const world = new Container();
  const feltLayer = new Graphics();
  const seatLayer = new Container();
  const cardLayer = new Container();
  const uiLayer = new Container();
  world.addChild(feltLayer, seatLayer, cardLayer, uiLayer);
  const style = { fill: COLORS.text, fontWeight: '700', align: 'center' } as const;
  const dimStyle = { ...style, fill: COLORS.dim, fontSize: 14, fontWeight: '400' } as const;
  const status = new Text({
    text: '',
    style: { ...style, fontSize: 24, wordWrap: true, wordWrapWidth: 560 },
  });
  const info = new Text({ text: '', style: { ...dimStyle, fontSize: 15, wordWrap: true } });
  const finishBox = new Graphics();
  const finishText = new Text({
    text: '',
    style: { ...style, fill: COLORS.buttonText, fontSize: 18 },
  });
  for (const text of [status, info, finishText]) text.anchor.set(0.5);
  uiLayer.addChild(status, info, finishBox, finishText);

  const seatViews = new Map<
    Seat,
    { container: Container; ring: Graphics; hand: CardStack; name: Text; points: Text }
  >();
  const pileViews = new Map<Seat, { container: Container; stack: CardStack; text: Text }>();
  for (const seat of ['bottom', 'left', 'top', 'right'] as const) {
    const container = new Container();
    const ring = new Graphics();
    const hand = new CardStack(backTexture);
    const name = new Text({ text: '', style: { ...style, fontSize: 17 } });
    const points = new Text({ text: '', style: dimStyle });
    for (const text of [name, points]) text.anchor.set(0.5, 0);
    container.addChild(ring, hand.container, name, points);
    seatViews.set(seat, { container, ring, hand, name, points });
    const pile = new Container();
    const stack = new CardStack(backTexture);
    const text = new Text({ text: '', style: dimStyle });
    text.anchor.set(0.5, 0);
    pile.addChild(stack.container, text);
    pileViews.set(seat, { container: pile, stack, text });
    seatLayer.addChild(container, pile);
  }

  const pixi = await startPixi(root, {
    background: COLORS.background,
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
  root.append(layer.element, alert, announcer);

  let update: Update | null = null;
  let isWaiting = false;
  let isAnimating = false;
  /**
   * The cards from before a change, which stay until its animation ends. The table can be painted
   * again before that: a local host answers a command at once, while it is still being sent.
   */
  let kept: ReadonlySet<PlayingCard> = new Set();
  let isStopped = false;
  /** The open cards that the player chose to take. */
  let chosen = new Set<PlayingCard>();
  /** The cards that a dragged card would take, lit while it is over the table. */
  let preview = new Set<PlayingCard>();
  /** What the player meant to take with the card just played. The renderer takes it set by set. */
  let intent: { cards: Set<PlayingCard>; tookAny: boolean } | null = null;
  let dragged: PlayingCard | null = null;
  let shape = geometry(false);
  const nodes = new Map<PlayingCard, FaceCard>();
  let spots: { card: PlayingCard; pose: CardPose; place: 'hand' | 'table' | 'play' }[] = [];
  const abort = new AbortController();
  const stopped = () => isStopped;

  const nameOf = (id: PlayerId) => update?.names[id] ?? id;
  const isMyTurn = () => !!update && update.view.activePlayer === update.playerId && !update.result;
  const isChoosing = () => isMyTurn() && update?.view.play?.status === 'CHOOSING';
  const takes = (): Take[] =>
    isWaiting || isAnimating || !update
      ? []
      : update.actions.flatMap((action) => (action.type === 'TAKE' ? [action] : []));
  const canPlay = (card: PlayingCard) =>
    !isWaiting &&
    !isAnimating &&
    (update?.actions.some((action) => action.type === 'PLAY_CARD' && action.card === card) ??
      false);
  const canChoose = (card: PlayingCard) => {
    if (isWaiting || isAnimating || !update) return false;
    if (isChoosing()) return takes().some(({ cards }) => cards.includes(card));
    return (
      update.view.table.includes(card) && update.actions.some(({ type }) => type === 'PLAY_CARD')
    );
  };

  function sendOnce(command: Command): void {
    if (isWaiting) return;
    isWaiting = true;
    alert.textContent = '';
    send(command);
    paint();
  }

  /** Plays a card, to take the chosen cards with it, or the set under the point where it fell. */
  function playCard(card: PlayingCard, onto: PlayingCard | null = null): void {
    const command = update?.actions.find(
      (action) => action.type === 'PLAY_CARD' && action.card === card,
    );
    if (!command || !canPlay(card) || !update) return;
    const aimed =
      chosen.size > 0
        ? chosen
        : new Set(onto === null ? [] : (smallestSet(update.view.table, card, onto) ?? []));
    intent = { cards: new Set(aimed), tookAny: false };
    chosen = new Set();
    preview = new Set();
    sendOnce(command);
  }

  /** The smallest set that a card would take and that holds one card of the table. */
  function smallestSet(table: readonly PlayingCard[], card: PlayingCard, holding: PlayingCard) {
    return previewSets(table, card)
      .filter((set) => set.includes(holding))
      .sort((a, b) => a.length - b.length)[0];
  }

  /** A tap on an open card: chooses it, or takes the set it belongs to. */
  function chooseCard(card: PlayingCard): void {
    if (!canChoose(card)) return;
    const wasEmpty = chosen.size === 0;
    const next = new Set(chosen);
    if (next.has(card)) next.delete(card);
    else next.add(card);
    chosen = next;
    if (isChoosing()) {
      const sets = takes();
      const exact = sets.find(
        ({ cards }) => cards.length === chosen.size && isSubset(cards, chosen),
      );
      const only = sets.filter(({ cards }) => cards.includes(card));
      const command = exact ?? (wasEmpty && only.length === 1 ? only[0] : undefined);
      if (command) {
        chosen = new Set();
        sendOnce(command);
        return;
      }
    }
    paint();
  }

  /** Does what a tap, a click or Enter on a thing means. */
  function activate(id: string): void {
    if (id === 'finish') {
      const finish = update?.actions.find(({ type }) => type === 'FINISH');
      if (finish && !isWaiting && !isAnimating) {
        chosen = new Set();
        sendOnce(finish);
      }
    } else if (id.startsWith('hand-')) playCard(id.slice(5) as PlayingCard);
    else if (id.startsWith('open-')) chooseCard(id.slice(5) as PlayingCard);
  }

  /** After a played card, takes the sets that the player meant, one command at a time. */
  function takeIntended(): void {
    const current = update;
    if (!current || !intent || isWaiting) return;
    if (!isChoosing()) {
      intent = null;
      paint();
      return;
    }
    const match = takes().find(({ cards }) => isSubset(cards, intent?.cards ?? new Set()));
    if (match) {
      for (const card of match.cards) intent.cards.delete(card);
      intent.tookAny = true;
      sendOnce(match);
      return;
    }
    const { tookAny, cards } = intent;
    intent = null;
    const finish = current.actions.find(({ type }) => type === 'FINISH');
    if (tookAny && finish) sendOnce(finish);
    else {
      if (cards.size > 0) {
        alert.textContent = `Those cards do not add up to ${String(getValue(current.view.play?.card ?? '2C'))}. Choose what to take.`;
      }
      paint();
    }
  }

  /** The players in the order of their seats, starting with the player who looks. */
  function seatsOf(view: View, playerId: PlayerId): readonly (readonly [Seat, PlayerId])[] {
    const seats = SEATS[view.players.length] ?? SEATS[4] ?? [];
    const start = Math.max(view.players.indexOf(playerId), 0);
    return seats.map(
      (seat, index) => [seat, view.players[(start + index) % view.players.length] ?? ''] as const,
    );
  }

  /** The seat at which the pile of a team lies: the seat of its first player, from the bottom. */
  function pileSeat(current: Update, team: number): Seat {
    return (
      seatsOf(current.view, current.playerId).find(
        ([, id]) => getTeam(current.view.players, id) === team,
      )?.[0] ?? 'bottom'
    );
  }

  /** Someone who watches sees the near player as one more seat, where a player has their hand. */
  const seatAt = (current: Update, seat: Seat): Point =>
    seat === 'bottom' && !current.view.players.includes(current.playerId)
      ? { x: shape.seats.bottom.x, y: shape.handY }
      : shape.seats[seat];

  function describeStatus(current: Update): string {
    const { view } = current;
    if (current.result || view.activePlayer !== current.playerId) return describeTurn(current);
    if (isWaiting || isAnimating || intent) return '';
    if (view.play?.status === 'CHOOSING') {
      return `Take cards that add up to ${String(getValue(view.play.card))}: tap them.`;
    }
    return chosen.size > 0
      ? 'Now play a card that takes the chosen cards.'
      : 'Your turn. Drag a card onto the cards it takes, or choose them first.';
  }

  function describePlay({ view }: Update): string {
    const { play } = view;
    if (!play) return '';
    const start = `${nameOf(play.playerId)} played the ${getCardName(play.card)}`;
    const cards = plural(play.taken.length, 'card');
    switch (play.status) {
      case 'CHOOSING':
        return play.taken.length === 0 ? `${start}.` : `${start} and took ${cards} so far.`;
      case 'LEFT':
        return `${start} and took nothing.`;
      case 'TAKEN':
        return `${start} and took ${cards}.`;
      case 'TABLA':
        return `${start} and took ${cards}. Tabla!`;
    }
  }

  /** Where every card with a face should be: the open cards, the card in play, and the hand. */
  function layOut(current: Update): typeof spots {
    const { view } = current;
    const inPlay = view.play?.status === 'CHOOSING' ? view.play : null;
    const play = inPlay
      ? [inPlay.card, ...inPlay.taken].map((card, index) => ({
          card,
          place: 'play' as const,
          pose: {
            x: shape.play.x + index * 30 - (index > 0 ? 10 : 0),
            y: shape.play.y,
            width: index === 0 ? shape.tableCard : shape.tableCard * 0.8,
            alpha: 1,
          },
        }))
      : [];
    const step = shape.tableCard + 10;
    const perRow = Math.max(Math.floor(shape.table.width / step), 1);
    const rowHeight = (shape.tableCard * CARD_SIZE.height) / CARD_SIZE.width + 8;
    const table = view.table.map((card, index) => {
      const row = Math.floor(index / perRow);
      const inRow = Math.min(view.table.length - row * perRow, perRow);
      const xs = spreadCards(inRow, {
        x: shape.table.x + shape.table.width / 2,
        cardWidth: shape.tableCard,
        gap: 10,
        maxWidth: shape.table.width,
      });
      return {
        card,
        place: 'table' as const,
        pose: {
          x: xs[index % perRow] ?? 0,
          y: shape.table.y + rowHeight / 2 + row * rowHeight,
          width: shape.tableCard,
          alpha: 1,
        },
      };
    });
    const own = byValue(view.hands[current.playerId]?.cards ?? []);
    const xs = spreadCards(own.length, {
      x: shape.width / 2,
      cardWidth: CARD_SIZE.width,
      gap: 8,
      maxWidth: shape.handWidth,
    });
    const hand = own.map((card, index) => ({
      card,
      place: 'hand' as const,
      pose: {
        x: xs[index] ?? 0,
        y: shape.handY - (canPlay(card) ? 10 : 0),
        width: CARD_SIZE.width,
        alpha: 1,
      },
    }));
    return [...table, ...play, ...hand];
  }

  function outlineOf(card: PlayingCard, place: 'hand' | 'table' | 'play'): string | null {
    if (place === 'hand') return canPlay(card) ? COLORS.legal : null;
    if (place === 'play') return null;
    if (chosen.has(card)) return COLORS.chosen;
    if (preview.has(card)) return COLORS.preview;
    if (isChoosing() && canChoose(card)) return COLORS.legal;
    return null;
  }

  /** Brings the card nodes in line with the spots: new ones appear, and gone ones leave. */
  function syncCards(move: boolean): void {
    const shown = new Set(spots.map(({ card }) => card));
    for (const [card, node] of nodes) {
      if (shown.has(card) || kept.has(card)) continue;
      node.destroy();
      nodes.delete(card);
    }
    for (const { card, pose, place: where } of spots) {
      let node = nodes.get(card);
      if (!node) {
        node = new FaceCard(card);
        nodes.set(card, node);
        node.setPose(pose);
      }
      if (move && dragged !== card) node.setPose(pose);
      node.setOutline(outlineOf(card, where));
      cardLayer.addChild(node.container);
    }
    if (dragged) {
      const node = nodes.get(dragged);
      if (node) cardLayer.addChild(node.container);
    }
  }

  /** Lays out and draws everything for the current update. */
  function paint(): void {
    const current = update;
    if (!current || isStopped) return;
    const { view } = current;
    const isTall = pixi.size.width < pixi.size.height;
    shape = geometry(isTall);
    camera.update(
      {
        bounds: { x: 0, y: 0, width: shape.width, height: shape.height },
        insets: { top: 6, right: 6, bottom: 6, left: 6 },
        maxZoom: 1.6,
        resetKey: String(isTall),
      },
      pixi.size,
    );

    const { felt } = shape;
    feltLayer.clear();
    feltLayer.roundRect(felt.x + 6, felt.y, felt.width - 12, felt.height, 120).fill(COLORS.felt);
    if (view.table.length === 0) {
      const { x, y, width, height } = shape.table;
      feltLayer
        .roundRect(x, y, width, Math.min(height, 130), 14)
        .stroke({ width: 2, color: '#ffffff', alpha: 0.25 });
    }

    status.text = describeStatus(current);
    status.style.wordWrapWidth = shape.width - 40;
    status.position.set(shape.width / 2, 8 + status.height / 2);
    info.text = [
      describePlay(current),
      `Deal ${String(view.deal)} · ${plural(view.deckCount, 'card')} in the deck · the match ends after a deal with ${String(view.target)} points`,
    ]
      .filter(Boolean)
      .join('\n');
    info.style.wordWrapWidth = shape.width - 40;
    info.position.set(shape.width / 2, status.height + 14 + info.height / 2);

    const order = seatsOf(view, current.playerId);
    const ownTeam = getTeam(view.players, current.playerId);
    const isPlaying = view.players.includes(current.playerId);
    for (const seat of ['bottom', 'left', 'top', 'right'] as const) {
      const views = seatViews.get(seat);
      const pile = pileViews.get(seat);
      if (!views || !pile) continue;
      const entry = order.find(([where]) => where === seat);
      views.container.visible = entry !== undefined;
      pile.container.visible = false;
      if (!entry) continue;
      const [, id] = entry;
      const at = seatAt(current, seat);
      const isMe = id === current.playerId;
      const team = getTeam(view.players, id);
      const isActive = view.activePlayer === id && !current.result;
      const isWinner = current.result?.winners.includes(id) ?? false;
      views.container.position.set(at.x, at.y);
      views.hand.setCount(isMe ? 0 : (view.hands[id]?.count ?? 0));
      views.hand.container.scale.set(shape.backWidth / CARD_SIZE.width);
      const below = isMe ? -12 : (shape.backWidth * 1.4) / 2 + 6;
      const partner = !isMe && isPlaying && team === ownTeam ? ' (partner)' : '';
      views.name.text = `${isActive ? '▶ ' : ''}${isWinner ? '★ ' : ''}${isMe ? `${nameOf(id)} (you)` : nameOf(id)}${partner}`;
      views.name.position.set(0, below);
      views.points.text = plural(view.teams[team]?.score ?? 0, 'point');
      views.points.position.set(0, below + 22);
      views.ring.clear();
      if (!isMe && (isActive || isWinner)) {
        const width = shape.backWidth + 12;
        const height = shape.backWidth * 1.4 + 12;
        views.ring
          .roundRect(-width / 2, -height / 2, width, height, 10)
          .stroke({ width: 4, color: COLORS.active });
      }
    }
    view.teams.forEach((team, index) => {
      const seat = pileSeat(current, index);
      const pile = pileViews.get(seat);
      if (!pile) return;
      const at = shape.piles[seat];
      pile.container.visible = true;
      pile.container.position.set(at.x, at.y);
      pile.stack.setCount(team.cards);
      pile.stack.container.scale.set(shape.backWidth / CARD_SIZE.width);
      pile.text.text = `${team.cards > 0 ? 'taken' : 'nothing taken'}${
        team.tablas > 0 ? ` · ${plural(team.tablas, 'tabla')}` : ''
      }`;
      pile.text.position.set(0, (shape.backWidth * 1.4) / 2 + 4);
    });

    const finish =
      !isWaiting && !isAnimating && !intent
        ? current.actions.find(({ type }) => type === 'FINISH')
        : undefined;
    finishBox.clear();
    finishText.text = '';
    if (finish) {
      const { x, y, width, height } = shape.finish;
      finishBox.roundRect(x, y, width, height, 10).fill(COLORS.button);
      finishText.text = view.play?.taken.length ? 'Finish' : 'Take nothing';
      finishText.position.set(x + width / 2, y + height / 2);
    }

    spots = layOut(current);
    syncCards(!isAnimating);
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

  /** Tells the access layer what is on the table. */
  function describe(): void {
    const current = update;
    if (!current) return;
    const { view } = current;
    const order = seatsOf(view, current.playerId);
    const ownTeam = getTeam(view.players, current.playerId);
    const isPlaying = view.players.includes(current.playerId);
    const others = order
      .filter(([, id]) => id !== current.playerId)
      .map(([seat, id]): AccessItem => {
        const at = seatAt(current, seat);
        const team = getTeam(view.players, id);
        const turn = view.activePlayer === id && !current.result ? ', playing' : '';
        return {
          id: `seat-${id}`,
          label: `${nameOf(id)}${isPlaying && team === ownTeam ? ' (partner)' : ''}${turn}: ${plural(
            view.hands[id]?.count ?? 0,
            'card',
          )}, ${plural(view.teams[team]?.score ?? 0, 'point')}`,
          bounds: toScreen({ x: at.x - 80, y: at.y - 60, width: 160, height: 120 }),
        };
      });
    const piles = view.teams.map((team, index): AccessItem => {
      const seat = pileSeat(current, index);
      const at = shape.piles[seat];
      const whose =
        isPlaying && index === ownTeam
          ? team.players.length > 1
            ? 'Your team'
            : 'You'
          : team.players.map(nameOf).join(' and ');
      return {
        id: `pile-${String(index)}`,
        label: `${whose}: ${plural(team.score, 'point')}, ${plural(team.cards, 'card')} taken in this deal, ${plural(team.tablas, 'tabla')}`,
        bounds: toScreen({ x: at.x - 50, y: at.y - 50, width: 100, height: 100 }),
      };
    });
    const inPlay = view.play?.status === 'CHOOSING' ? view.play : null;
    const items: AccessItem[] = [
      {
        id: 'status',
        label: [status.text, info.text.replaceAll('\n', '. ')].filter(Boolean).join(' '),
        bounds: toScreen({ x: 0, y: 0, width: shape.width, height: 80 }),
      },
      ...others,
      ...(inPlay
        ? [
            {
              id: 'play',
              label: `Card in play: ${getCardName(inPlay.card)}${
                inPlay.taken.length > 0 ? `, taken so far: ${listCards(inPlay.taken)}` : ''
              }`,
              bounds: toScreen({
                x: shape.play.x - 50,
                y: shape.play.y - 60,
                width: 160,
                height: 120,
              }),
            },
          ]
        : []),
      ...spots
        .filter(({ place: where }) => where === 'table')
        .map(({ card, pose }) => ({
          id: `open-${card}`,
          label: `${getCardName(card)}, on the table`,
          bounds: toScreen(getCardBounds(pose)),
          isUsable: true,
          isDisabled: !canChoose(card),
          isPressed: chosen.has(card),
        })),
      ...(view.table.length === 0
        ? [
            {
              id: 'empty',
              label: 'The table is empty',
              bounds: toScreen({ ...shape.table, height: 130 }),
            },
          ]
        : []),
      ...(finishText.text
        ? [{ id: 'finish', label: finishText.text, bounds: toScreen(shape.finish), isUsable: true }]
        : []),
      ...spots
        .filter(({ place: where }) => where === 'hand')
        .map(({ card, pose }) => ({
          id: `hand-${card}`,
          label: getCardName(card),
          bounds: toScreen(getCardBounds(pose)),
          isUsable: true,
          isDisabled: !canPlay(card),
        })),
      ...piles,
    ];
    layer.update(items);
  }

  /** The card under a point of the world in one place. The cards drawn later lie on top. */
  function cardAt(point: Point, where: 'hand' | 'table'): PlayingCard | null {
    return (
      [...spots]
        .reverse()
        .find(({ place: at, pose }) => at === where && contains(getCardBounds(pose), point))
        ?.card ?? null
    );
  }

  /** The cards that a card would take if it fell at a point: the chosen ones, or one set. */
  function previewAt(card: PlayingCard, point: Point): Set<PlayingCard> {
    if (!update || !contains(dropArea(), point)) return new Set();
    if (chosen.size > 0) return new Set(chosen);
    const under = cardAt(point, 'table');
    return new Set(under ? (smallestSet(update.view.table, card, under) ?? []) : []);
  }

  const dropArea = (): Rectangle => ({
    x: shape.felt.x,
    y: shape.felt.y,
    width: shape.felt.width,
    height: shape.felt.height,
  });

  const stopPointer = connectPointer(pixi.canvas, {
    hover: (point) => {
      const world = point ? camera.toWorld(point) : null;
      const hand = world ? cardAt(world, 'hand') : null;
      const open = world ? cardAt(world, 'table') : null;
      const isButton = world !== null && finishText.text !== '' && contains(shape.finish, world);
      const usable = (hand !== null && canPlay(hand)) || (open !== null && canChoose(open));
      pixi.canvas.style.cursor = usable || isButton ? 'pointer' : 'default';
    },
    press: (point) => {
      const at = camera.toWorld(point);
      const card = cardAt(at, 'hand');
      if (card !== null && canPlay(card)) {
        dragged = card;
        return 'drag';
      }
      return card !== null || cardAt(at, 'table') !== null ? 'nothing' : 'pan';
    },
    click: (point) => {
      dragged = null;
      const at = camera.toWorld(point);
      if (finishText.text && contains(shape.finish, at)) {
        activate('finish');
        return;
      }
      const hand = cardAt(at, 'hand');
      if (hand !== null) {
        playCard(hand);
        return;
      }
      const open = cardAt(at, 'table');
      if (open !== null) chooseCard(open);
      else paint();
    },
    drag: (point) => {
      if (!dragged) return;
      const node = nodes.get(dragged);
      if (!node) return;
      const at = camera.toWorld(point);
      cardLayer.addChild(node.container);
      node.setPose({ ...node.pose, x: at.x, y: at.y });
      const next = previewAt(dragged, at);
      if ([...next].join() !== [...preview].join()) {
        preview = next;
        for (const spot of spots) {
          if (spot.place === 'table')
            nodes.get(spot.card)?.setOutline(outlineOf(spot.card, 'table'));
        }
      }
      pixi.redraw();
    },
    drop: (point) => {
      const card = dragged;
      dragged = null;
      preview = new Set();
      const at = camera.toWorld(point);
      if (card !== null && contains(dropArea(), at)) playCard(card, cardAt(at, 'table'));
      else paint();
    },
    cancel: () => {
      dragged = null;
      preview = new Set();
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

  /** The arrow keys move along the hand, and along the open cards. */
  layer.element.addEventListener('keydown', (event) => {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
    const step = steps[event.key];
    const id = event.target instanceof HTMLElement ? event.target.dataset.id : undefined;
    const prefix = id?.startsWith('hand-') ? 'hand' : id?.startsWith('open-') ? 'table' : null;
    if (step === undefined || !id || !prefix) return;
    const row = spots.filter(({ place: where }) => where === prefix).map(({ card }) => card);
    const next = row[row.indexOf(id.slice(5) as PlayingCard) + step];
    if (next === undefined) return;
    event.preventDefault();
    layer.element
      .querySelector<HTMLElement>(`[data-id="${prefix === 'hand' ? 'hand' : 'open'}-${next}"]`)
      ?.focus();
  });

  /** Moves the cards from where they are to their spots, and the leaving ones to their piles. */
  async function animate(
    duration: number,
    leaving: ReadonlyMap<PlayingCard, CardPose>,
  ): Promise<void> {
    const moves = [...nodes].map(([card, node]) => ({
      node,
      from: node.pose,
      to: leaving.get(card) ?? spots.find((entry) => entry.card === card)?.pose ?? node.pose,
    }));
    await tween({
      duration,
      signal: abort.signal,
      onUpdate: (progress) => {
        for (const { node, from, to } of moves) {
          node.setPose({
            x: mix(from.x, to.x, progress),
            y: mix(from.y, to.y, progress),
            width: mix(from.width, to.width, progress),
            alpha: mix(from.alpha, to.alpha, progress),
          });
        }
        pixi.redraw();
      },
    });
  }

  return {
    async receive(message) {
      if (message.type === 'refused') {
        isWaiting = false;
        intent = null;
        alert.textContent = message.refusal.message;
        paint();
        return null;
      }
      const previous = update;
      const before = new Set(nodes.keys());
      update = message;
      isWaiting = false;
      dragged = null;
      preview = new Set();
      if (!isMyTurn()) {
        chosen = new Set();
        intent = null;
      } else {
        // Chosen cards that left the table can no longer be taken.
        chosen = new Set([...chosen].filter((card) => message.view.table.includes(card)));
      }
      alert.textContent = '';
      const said = message.events.map((event) => describeEvent(event, nameOf));
      if (message.result) said.push(describeTurn(message));
      if (said.length > 0) announcer.textContent = said.join('. ');

      const duration = DURATION / Math.max(host.getAnimationSpeed(), 0.1);
      const isLive =
        previous !== null &&
        message.events.length > 0 &&
        !message.events.some(({ type }) => type === 'DEAL_STARTED');
      if (isLive && duration >= 4 && !prefersReducedMotion()) {
        isAnimating = true;
        kept = before;
        try {
          // Taken cards go to the pile of the team of the player who took them.
          const takers = new Map<PlayingCard, PlayerId>();
          for (const event of message.events) {
            if (event.type === 'CARDS_TAKEN' || event.type === 'REST_TAKEN') {
              for (const card of event.cards) takers.set(card, event.playerId);
            }
          }
          const lastPlay = previous.view.play;
          paint();
          const leaving = new Map<PlayingCard, CardPose>();
          const shown = new Set(spots.map(({ card }) => card));
          for (const card of before) {
            if (shown.has(card)) continue;
            const taker =
              takers.get(card) ??
              (lastPlay?.card === card || lastPlay?.taken.includes(card)
                ? lastPlay.playerId
                : null);
            if (taker === null) continue;
            const at = shape.piles[pileSeat(message, getTeam(message.view.players, taker))];
            leaving.set(card, { x: at.x, y: at.y, width: shape.backWidth, alpha: 0 });
          }
          // A card of another player comes from their seat.
          for (const { card } of spots) {
            if (before.has(card)) continue;
            const played = message.events.find(
              (event) => event.type === 'CARD_PLAYED' && event.card === card,
            );
            if (played?.type !== 'CARD_PLAYED') continue;
            const seat = seatsOf(message.view, message.playerId).find(
              ([, id]) => id === played.playerId,
            )?.[0];
            const at = seatAt(message, seat ?? 'top');
            nodes.get(card)?.setPose({ x: at.x, y: at.y, width: shape.backWidth, alpha: 0.4 });
          }
          await animate(duration, leaving);
        } finally {
          isAnimating = false;
          kept = new Set();
        }
      }
      if (stopped()) return null;
      paint();
      pixi.draw();
      if (intent) {
        setTimeout(() => {
          takeIntended();
        }, 0);
      }
      return message.revision;
    },
    stop() {
      isStopped = true;
      abort.abort();
      stopPointer();
      layer.stop();
      for (const node of nodes.values()) node.destroy();
      pixi.stop();
      assets.destroy();
      root.remove();
    },
  };
}
