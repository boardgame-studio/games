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
  createCardBack,
  createCardFace,
  getCardName,
  spreadCards,
} from '@boardgame-studio/plugin-playing-cards/pixi';
import { PASS_SIZE, type Command, type Event, type PlayedCard, type View } from 'hearts/rules';
import type { BrowserHost, HostMessage, RendererUpdate } from '@boardgame-studio/renderer-protocol';
import { Container, Graphics, Text } from 'pixi.js';

type PlayerId = string;
type Update = RendererUpdate<View, Command, Event>;

/** How long a card takes to reach the table, and a trick to leave it, at the normal speed. */
const DURATION = 350;
/** How long a full trick stays on the table before it goes to its winner. */
const HOLD = 600;
/** The seats around the table, from the player who looks, in the order of play. */
const SEATS = ['bottom', 'left', 'top', 'right'] as const;
type Seat = (typeof SEATS)[number];

const COLORS = {
  background: '#1f3b2d',
  felt: '#2e6b48',
  text: '#f4f1ea',
  dim: '#c9d6cc',
  legal: '#f7c948',
  marked: '#7fd18b',
  active: '#f7c948',
  button: '#f7c948',
  buttonOff: '#8c958f',
  buttonText: '#1f2430',
} as const;

const HIDDEN =
  'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap';

export interface Table {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

/** Where a card is: its middle, its width, and how much it shows. */
interface Pose {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly alpha: number;
}

const plural = (count: number, word: string) => `${String(count)} ${word}${count === 1 ? '' : 's'}`;
const sameCards = (a: readonly PlayingCard[], b: ReadonlySet<PlayingCard>) =>
  a.length === b.size && a.every((card) => b.has(card));
const contains = ({ x, y, width, height }: Rectangle, point: Point) =>
  point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height;
const cardRect = ({ x, y, width }: Pose): Rectangle => {
  const height = (width * CARD_SIZE.height) / CARD_SIZE.width;
  return { x: x - width / 2, y: y - height / 2, width, height };
};

/** What happened, in words, for the announcements. */
function describeEvent(event: Event, name: (id: PlayerId) => string): string | null {
  switch (event.type) {
    case 'PASS_CHOSEN':
      return `${name(event.playerId)} chose the cards to pass`;
    case 'CARDS_PASSED':
      return event.cards
        ? `${name(event.from)} passed ${event.cards.map(getCardName).join(', ')} to ${name(event.to)}`
        : null;
    case 'CARD_PLAYED':
      return `${name(event.playerId)} played the ${getCardName(event.card)}`;
    case 'TRICK_TAKEN':
      return `${name(event.playerId)} took the trick, with ${plural(event.points, 'point')}`;
    case 'ROUND_SCORED':
      return event.moonShooter
        ? `${name(event.moonShooter)} shot the moon`
        : `The round is over: ${Object.entries(event.points)
            .map(([id, points]) => `${name(id)} ${String(points)}`)
            .join(', ')}`;
    case 'ROUND_STARTED':
      return `Round ${String(event.round)} starts`;
  }
}

/** Where the parts of the table lie in the world, for a wide or a tall screen. */
interface Geometry {
  readonly width: number;
  readonly height: number;
  readonly felt: Rectangle;
  /** The middle of each seat. For the other players, their back of a card is there. */
  readonly seats: Readonly<Record<Seat, Point>>;
  readonly trick: Point;
  readonly trickArea: Rectangle;
  /** How far each played card lies from the middle of the trick, toward its player. */
  readonly slots: Readonly<Record<Seat, Point>>;
  readonly trickWidth: number;
  readonly backWidth: number;
  readonly handY: number;
  readonly handWidth: number;
  /** A tall screen puts a long hand in two rows, so that each card is wide enough to tap. */
  readonly handRows: 1 | 2;
  readonly pass: Rectangle;
}

function geometry(isTall: boolean): Geometry {
  if (isTall) {
    const width = 600;
    return {
      width,
      height: 930,
      felt: { x: 0, y: 76, width, height: 580 },
      seats: {
        bottom: { x: width / 2, y: 890 },
        left: { x: 58, y: 400 },
        top: { x: width / 2, y: 140 },
        right: { x: width - 58, y: 400 },
      },
      trick: { x: width / 2, y: 412 },
      trickArea: { x: 110, y: 240, width: 380, height: 340 },
      slots: {
        bottom: { x: 0, y: 72 },
        left: { x: -80, y: 0 },
        top: { x: 0, y: -72 },
        right: { x: 80, y: 0 },
      },
      trickWidth: 72,
      backWidth: 50,
      handY: 750,
      handWidth: width - 16,
      handRows: 2,
      pass: { x: width / 2 - 140, y: 590, width: 280, height: 48 },
    };
  }
  const width = 1000;
  return {
    width,
    height: 760,
    felt: { x: 0, y: 76, width, height: 450 },
    seats: {
      bottom: { x: width / 2, y: 728 },
      left: { x: 100, y: 340 },
      top: { x: width / 2, y: 140 },
      right: { x: width - 100, y: 340 },
    },
    trick: { x: width / 2, y: 362 },
    trickArea: { x: 300, y: 232, width: 400, height: 260 },
    slots: {
      bottom: { x: 0, y: 70 },
      left: { x: -95, y: 0 },
      top: { x: 0, y: -70 },
      right: { x: 95, y: 0 },
    },
    trickWidth: 80,
    backWidth: 60,
    handY: 620,
    handWidth: width - 40,
    handRows: 1,
    pass: { x: width / 2 - 150, y: 470, width: 300, height: 48 },
  };
}

/** One card that shows its face, in the hand or on the table. It keeps its place, to move from it. */
class CardNode {
  readonly container = new Container();
  readonly #outline = new Graphics();
  #pose: Pose = { x: 0, y: 0, width: CARD_SIZE.width, alpha: 1 };

  constructor(card: PlayingCard) {
    this.container.addChild(createCardFace(card), this.#outline);
  }

  get pose(): Pose {
    return this.#pose;
  }

  setPose(pose: Pose): void {
    this.#pose = pose;
    this.container.position.set(pose.x, pose.y);
    this.container.scale.set(pose.width / CARD_SIZE.width);
    this.container.alpha = pose.alpha;
  }

  setOutline(color: string | null): void {
    this.#outline.clear();
    if (!color) return;
    const { width, height } = CARD_SIZE;
    this.#outline
      .roundRect(-width / 2 - 3, -height / 2 - 3, width + 6, height + 6, 12)
      .stroke({ width: 5, color });
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}

/** The table of one player: the other players around it, the trick in the middle, and the hand. */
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
      host.reportNotice(`Hearts: ${error.message}`);
    },
  });
  if (!(CARD_BACK_ASSET in host.assets)) {
    hasMissing = true;
    host.reportNotice(`Hearts has no image "${CARD_BACK_ASSET}".`);
  }

  const camera = new Camera();
  const world = new Container();
  const feltLayer = new Graphics();
  const seatLayer = new Container();
  const cardLayer = new Container();
  const uiLayer = new Container();
  world.addChild(feltLayer, seatLayer, cardLayer, uiLayer);
  const style = { fill: COLORS.text, fontWeight: '700', align: 'center' } as const;
  const status = new Text({
    text: '',
    style: { ...style, fontSize: 24, wordWrap: true, wordWrapWidth: 560 },
  });
  const info = new Text({
    text: '',
    style: { ...style, fill: COLORS.dim, fontSize: 15, fontWeight: '400' },
  });
  const passBox = new Graphics();
  const passText = new Text({
    text: '',
    style: { ...style, fill: COLORS.buttonText, fontSize: 18 },
  });
  for (const text of [status, info, passText]) text.anchor.set(0.5);
  uiLayer.addChild(status, info, passBox, passText);

  /** The back of a card, the name and the points of each player around the table. */
  const seatViews = Object.fromEntries(
    SEATS.map((seat) => {
      const container = new Container();
      const ring = new Graphics();
      const back = createCardBack(assets.getTexture(CARD_BACK_ASSET));
      const count = new Text({ text: '', style: { ...style, fontSize: 18 } });
      const badge = new Graphics().circle(0, 0, 16).fill({ color: '#000000', alpha: 0.7 });
      const name = new Text({ text: '', style: { ...style, fontSize: 17 } });
      const points = new Text({
        text: '',
        style: { ...style, fill: COLORS.dim, fontSize: 14, fontWeight: '400' },
      });
      for (const text of [count, name, points]) text.anchor.set(0.5, 0);
      count.anchor.set(0.5);
      container.addChild(ring, back, badge, count, name, points);
      seatLayer.addChild(container);
      return [seat, { container, ring, back, badge, count, name, points }];
    }),
  ) as Record<
    Seat,
    {
      container: Container;
      ring: Graphics;
      back: Container;
      badge: Graphics;
      count: Text;
      name: Text;
      points: Text;
    }
  >;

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
  /** The cards that the player marked for the pass. */
  let marked = new Set<PlayingCard>();
  let isWaiting = false;
  let isAnimating = false;
  let isStopped = false;
  /** While a finished trick stays on the table, it replaces the trick of the view. */
  let shownTrick: readonly PlayedCard[] | null = null;
  let dragged: PlayingCard | null = null;
  let shape = geometry(false);
  const nodes = new Map<PlayingCard, CardNode>();
  /** Where each card on the screen should be, from the last layout. */
  let spots: { card: PlayingCard; pose: Pose; place: 'hand' | 'trick' }[] = [];
  const abort = new AbortController();
  const stopped = () => isStopped;

  const nameOf = (id: PlayerId) => update?.names[id] ?? id;
  const legalCards = (current: Update) =>
    new Set(
      current.actions.flatMap((action) => (action.type === 'PLAY_CARD' ? [action.card] : [])),
    );
  const canPlay = (card: PlayingCard) =>
    !isWaiting && !isAnimating && update?.view.phase === 'PLAY' && legalCards(update).has(card);
  const canMark = () =>
    !isWaiting &&
    !isAnimating &&
    update?.view.phase === 'PASS' &&
    update.view.passing !== null &&
    update.actions.length > 0;

  function sendOnce(command: Command): void {
    if (isWaiting) return;
    isWaiting = true;
    alert.textContent = '';
    send(command);
    paint();
  }

  function play(card: PlayingCard): void {
    const command = update?.actions.find(
      (action) => action.type === 'PLAY_CARD' && action.card === card,
    );
    if (command && canPlay(card)) sendOnce(command);
  }

  function pass(): void {
    const command = update?.actions.find(
      (action) => action.type === 'PASS_CARDS' && sameCards(action.cards, marked),
    );
    if (command && canMark()) sendOnce(command);
  }

  function toggle(card: PlayingCard): void {
    if (!canMark()) return;
    const next = new Set(marked);
    if (next.has(card)) next.delete(card);
    else if (next.size < PASS_SIZE) next.add(card);
    marked = next;
    paint();
  }

  /** Does what a tap, a click or Enter on a thing means. */
  function activate(id: string): void {
    if (id === 'pass') pass();
    else if (id.startsWith('card-')) {
      const card = id.slice(5) as PlayingCard;
      if (update?.view.phase === 'PASS') toggle(card);
      else play(card);
    }
  }

  /** The players in the order of their seats, starting with the player who looks. */
  function seatsOf(view: View, playerId: PlayerId): readonly (readonly [Seat, PlayerId])[] {
    const start = Math.max(view.players.indexOf(playerId), 0);
    return SEATS.map(
      (seat, index) => [seat, view.players[(start + index) % view.players.length] ?? ''] as const,
    );
  }

  const seatOf = (current: Update, id: PlayerId): Seat =>
    seatsOf(current.view, current.playerId).find(([, player]) => player === id)?.[0] ?? 'bottom';

  function describeStatus(current: Update): string {
    const { view } = current;
    if (current.result) return describeTurn(current);
    if (isWaiting || isAnimating) return '';
    const isActive = view.activePlayers.includes(current.playerId);
    if (view.phase === 'PASS') {
      if (isActive && view.passing && current.actions.length > 0) {
        const left = PASS_SIZE - marked.size;
        return left > 0
          ? `Choose ${plural(left, 'more card')} to pass to ${nameOf(view.passing.to)}.`
          : `Pass these cards to ${nameOf(view.passing.to)}.`;
      }
      const waiting = view.activePlayers.filter((id) => id !== current.playerId).map(nameOf);
      return waiting.length > 0 ? `Waiting for ${waiting.join(', ')} to pass.` : '';
    }
    if (isActive) return 'Your turn. Tap a card to play it, or drag it to the table.';
    return describeTurn(current);
  }

  /** Where every card with a face should be: the hand, and the trick. */
  function layOut(current: Update): typeof spots {
    const { view } = current;
    const own = view.hands[current.playerId]?.cards ?? [];
    const rows =
      shape.handRows === 2 && own.length > 7
        ? [own.slice(0, Math.ceil(own.length / 2)), own.slice(Math.ceil(own.length / 2))]
        : [own];
    const hand = rows.flatMap((row, rowIndex) => {
      const xs = spreadCards(row.length, {
        x: shape.width / 2,
        cardWidth: CARD_SIZE.width,
        gap: 8,
        maxWidth: shape.handWidth,
      });
      const y = shape.handY + (rows.length === 1 ? 0 : (rowIndex - 0.5) * 92);
      return row.map((card, index) => {
        const lift = marked.has(card) ? 26 : canPlay(card) ? 8 : 0;
        return {
          card,
          place: 'hand' as const,
          pose: { x: xs[index] ?? 0, y: y - lift, width: CARD_SIZE.width, alpha: 1 },
        };
      });
    });
    const trick = (shownTrick ?? view.trick).map(({ card, playerId }) => {
      const slot = shape.slots[seatOf(current, playerId)];
      return {
        card,
        place: 'trick' as const,
        pose: {
          x: shape.trick.x + slot.x,
          y: shape.trick.y + slot.y,
          width: shape.trickWidth,
          alpha: 1,
        },
      };
    });
    return [...trick, ...hand];
  }

  /** Brings the card nodes in line with the spots: new ones appear, and gone ones leave. */
  function syncCards(current: Update, move: boolean): void {
    const shown = new Set(spots.map(({ card }) => card));
    for (const [card, node] of nodes) {
      if (shown.has(card)) continue;
      node.destroy();
      nodes.delete(card);
    }
    const received = new Set(current.view.received?.cards ?? []);
    const own = current.view.hands[current.playerId]?.cards ?? [];
    for (const { card, pose, place } of spots) {
      let node = nodes.get(card);
      if (!node) {
        node = new CardNode(card);
        nodes.set(card, node);
        node.setPose(pose);
      }
      if (move && dragged !== card) node.setPose(pose);
      node.setOutline(
        place !== 'hand'
          ? null
          : marked.has(card)
            ? COLORS.marked
            : canPlay(card)
              ? COLORS.legal
              : received.has(card) && own.length === 13
                ? COLORS.marked
                : null,
      );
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
    feltLayer.roundRect(felt.x + 6, felt.y, felt.width - 12, felt.height, 140).fill(COLORS.felt);

    status.text = describeStatus(current);
    status.style.wordWrapWidth = shape.width - 40;
    status.position.set(shape.width / 2, 8 + status.height / 2);
    info.text = `Round ${String(view.round)} · the match ends at ${String(view.target)} points · lowest wins${
      view.heartsBroken ? ' · hearts are broken' : ''
    }`;
    info.position.set(shape.width / 2, Math.max(56, status.height + 20));

    for (const [seat, id] of seatsOf(view, current.playerId)) {
      const views = seatViews[seat];
      const at = shape.seats[seat];
      const count = view.hands[id]?.count ?? 0;
      const isActive = view.activePlayers.includes(id) && !current.result;
      const isWinner = current.result?.winners.includes(id) ?? false;
      const isMe = seat === 'bottom';
      views.container.position.set(at.x, at.y);
      views.back.visible = !isMe && count > 0;
      views.back.scale.set(shape.backWidth / CARD_SIZE.width);
      views.count.visible = !isMe && count > 0;
      views.badge.visible = views.count.visible;
      views.count.text = String(count);
      const below = isMe ? -12 : (shape.backWidth * 1.4) / 2 + 6;
      views.name.text = `${isActive ? '▶ ' : ''}${isWinner ? '★ ' : ''}${isMe ? `${nameOf(id)} (you)` : nameOf(id)}`;
      views.name.position.set(0, below);
      const isSide = isTall && (seat === 'left' || seat === 'right');
      views.points.text = `${String(view.roundPoints[id] ?? 0)} this round${isSide ? '\n' : ' · '}${String(
        view.scores[id] ?? 0,
      )} in all`;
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

    const canPass = canMark();
    passBox.clear();
    passText.text = '';
    if (canPass && view.passing) {
      const { x, y, width, height } = shape.pass;
      passBox
        .roundRect(x, y, width, height, 10)
        .fill(marked.size === PASS_SIZE ? COLORS.button : COLORS.buttonOff);
      passText.text = `Pass ${plural(PASS_SIZE, 'card')} to ${nameOf(view.passing.to)}`;
      passText.position.set(x + width / 2, y + height / 2);
    }

    spots = layOut(current);
    syncCards(current, !isAnimating);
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

  /** Tells the access layer what is on the table: the others, the trick, the button and the hand. */
  function describe(): void {
    const current = update;
    if (!current) return;
    const { view } = current;
    const seat = (where: Seat, id: PlayerId): AccessItem => {
      const at = shape.seats[where];
      const count = view.hands[id]?.count ?? 0;
      const turn = view.activePlayers.includes(id) && !current.result ? ', playing' : '';
      const who = where === 'bottom' ? 'You' : nameOf(id);
      return {
        id: `seat-${id}`,
        label: `${who}${turn}: ${where === 'bottom' ? '' : `${plural(count, 'card')}, `}${plural(
          view.roundPoints[id] ?? 0,
          'point',
        )} this round, ${String(view.scores[id] ?? 0)} in all`,
        bounds: toScreen({ x: at.x - 90, y: at.y - 60, width: 180, height: 120 }),
      };
    };
    const order = seatsOf(view, current.playerId);
    const played = (shownTrick ?? view.trick).map(
      ({ card, playerId }) =>
        `${playerId === current.playerId ? 'you' : nameOf(playerId)} played the ${getCardName(card)}`,
    );
    const hand = spots.filter(({ place }) => place === 'hand');
    const items: AccessItem[] = [
      {
        id: 'status',
        label: `${status.text} ${info.text}`.trim(),
        bounds: toScreen({ x: 0, y: 0, width: shape.width, height: 70 }),
      },
      ...order.filter(([where]) => where !== 'bottom').map(([where, id]) => seat(where, id)),
      {
        id: 'trick',
        label: played.length > 0 ? `Table: ${played.join(', ')}` : 'Table: no cards yet',
        bounds: toScreen(shape.trickArea),
      },
      ...(passText.text
        ? [
            {
              id: 'pass',
              label: passText.text,
              bounds: toScreen(shape.pass),
              isUsable: true,
              isDisabled: marked.size !== PASS_SIZE,
            },
          ]
        : []),
      ...hand.map(({ card, pose }) => {
        const isPass = view.phase === 'PASS';
        return {
          id: `card-${card}`,
          label: getCardName(card),
          bounds: toScreen(cardRect(pose)),
          isUsable: true,
          isDisabled: isPass
            ? !canMark() || (!marked.has(card) && marked.size >= PASS_SIZE)
            : !canPlay(card),
          ...(isPass ? { isPressed: marked.has(card) } : {}),
        };
      }),
      seat('bottom', order[0]?.[1] ?? current.playerId),
    ];
    layer.update(items);
  }

  /** The card of the hand under a point of the world. The cards on the right lie on top. */
  function handCardAt(point: Point): PlayingCard | null {
    const hand = spots.filter(({ place }) => place === 'hand');
    return [...hand].reverse().find(({ pose }) => contains(cardRect(pose), point))?.card ?? null;
  }

  const stopPointer = connectPointer(pixi.canvas, {
    hover: (point) => {
      const world = point ? camera.toWorld(point) : null;
      const card = world ? handCardAt(world) : null;
      const isButton = world !== null && passText.text !== '' && contains(shape.pass, world);
      const usable = card !== null && (canPlay(card) || canMark());
      pixi.canvas.style.cursor = usable || isButton ? 'pointer' : 'default';
    },
    press: (point) => {
      const card = handCardAt(camera.toWorld(point));
      if (card === null) return 'pan';
      if (!canPlay(card)) return 'nothing';
      dragged = card;
      return 'drag';
    },
    click: (point) => {
      dragged = null;
      const at = camera.toWorld(point);
      if (passText.text && contains(shape.pass, at)) {
        pass();
        return;
      }
      const card = handCardAt(at);
      if (card !== null) activate(`card-${card}`);
      else paint();
    },
    drag: (point) => {
      if (!dragged) return;
      const node = nodes.get(dragged);
      if (!node) return;
      const at = camera.toWorld(point);
      cardLayer.addChild(node.container);
      node.setPose({ ...node.pose, x: at.x, y: at.y });
      pixi.redraw();
    },
    drop: (point) => {
      const card = dragged;
      dragged = null;
      if (card !== null && contains(shape.trickArea, camera.toWorld(point))) play(card);
      else paint();
    },
    cancel: () => {
      dragged = null;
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

  /** The arrow keys move along the hand. */
  layer.element.addEventListener('keydown', (event) => {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
    const step = steps[event.key];
    const id = event.target instanceof HTMLElement ? event.target.dataset.id : undefined;
    if (step === undefined || !id?.startsWith('card-')) return;
    const hand = spots.filter(({ place }) => place === 'hand').map(({ card }) => card);
    const next = hand[hand.indexOf(id.slice(5) as PlayingCard) + step];
    if (next === undefined) return;
    event.preventDefault();
    layer.element.querySelector<HTMLElement>(`[data-id="card-${next}"]`)?.focus();
  });

  /** Moves the cards from where they are to their spots, or to other poses for some of them. */
  async function animate(
    duration: number,
    targets?: ReadonlyMap<PlayingCard, Pose>,
  ): Promise<void> {
    const moves = [...nodes].map(([card, node]) => {
      const spot =
        targets?.get(card) ?? spots.find((entry) => entry.card === card)?.pose ?? node.pose;
      return { node, from: node.pose, to: spot };
    });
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

  /** Puts the cards that came to the table at the seats of their players, to fly in from there. */
  function startNewCards(current: Update, before: ReadonlySet<PlayingCard>): void {
    for (const { card, place: where, pose } of spots) {
      if (before.has(card)) continue;
      const node = nodes.get(card);
      if (!node) continue;
      if (where === 'trick') {
        const player = (shownTrick ?? current.view.trick).find(
          (entry) => entry.card === card,
        )?.playerId;
        const at = shape.seats[seatOf(current, player ?? current.playerId)];
        node.setPose({ x: at.x, y: at.y, width: shape.backWidth, alpha: 0.4 });
      } else {
        node.setPose({ ...pose, y: pose.y + 40, alpha: 0 });
      }
    }
  }

  const wait = (milliseconds: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, milliseconds);
      abort.signal.addEventListener('abort', () => {
        clearTimeout(timer);
        resolve();
      });
    });

  return {
    async receive(message) {
      if (message.type === 'refused') {
        isWaiting = false;
        alert.textContent = message.refusal.message;
        paint();
        return null;
      }
      const previous = update?.view ?? null;
      const before = new Set(nodes.keys());
      update = message;
      isWaiting = false;
      dragged = null;
      if (message.view.phase !== 'PASS' || !message.actions.length) marked = new Set();
      alert.textContent = '';
      const said = message.events
        .map((event) => describeEvent(event, nameOf))
        .filter((text) => text !== null);
      if (message.result) said.push(describeTurn(message));
      if (said.length > 0) announcer.textContent = said.join('. ');

      const speed = Math.max(host.getAnimationSpeed(), 0.1);
      const duration = DURATION / speed;
      // After a jump, as in a replay, nothing moves: the table is simply as it is.
      if (previous && message.events.length > 0 && duration >= 4 && !prefersReducedMotion()) {
        isAnimating = true;
        try {
          const taken = message.events.find((event) => event.type === 'TRICK_TAKEN');
          const last = message.view.lastTrick;
          if (taken && last) {
            // The full trick stays a moment, and then goes to the player who took it.
            shownTrick = last.cards;
            paint();
            startNewCards(message, before);
            await animate(duration);
            await wait(HOLD / speed);
            if (stopped()) return null;
            const at = shape.seats[seatOf(message, last.winner)];
            const away = new Map(
              last.cards.map(
                ({ card }) =>
                  [card, { x: at.x, y: at.y, width: shape.backWidth, alpha: 0 }] as const,
              ),
            );
            await animate(duration, away);
            shownTrick = null;
          } else {
            paint();
            startNewCards(message, before);
            await animate(duration);
          }
        } finally {
          isAnimating = false;
          shownTrick = null;
        }
      }
      if (stopped()) return null;
      paint();
      pixi.draw();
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
