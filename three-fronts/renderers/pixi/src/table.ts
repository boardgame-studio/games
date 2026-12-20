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
import { Container, Graphics, Sprite, Text } from 'pixi.js';
import {
  describeCard,
  describeEvent,
  getCard,
  type CardId,
  type Command,
  type Event,
  type View,
} from 'three-fronts/rules';
import type { BrowserHost, HostMessage } from '@boardgame-studio/renderer-protocol';
import { CardView, type Pose } from './card-view.js';
import {
  canGoFaceUp,
  describeChoice,
  find,
  frontCommand,
  handUse,
  isForced,
  NOTHING,
  tableUse,
  type Choice,
  type Update,
} from './choices.js';
import { COLORS, layOut, type Layout } from './layout.js';

/** How long cards take to move, flip and fade, at the normal speed. */
const DURATION = 400;
/** Hidden from the eye, but read by screen readers. */
const HIDDEN =
  'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap';

export interface Table {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

const contains = ({ x, y, width, height }: Rectangle, point: Point) =>
  point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height;

const cardRect = ({ x, y, width }: Pose): Rectangle => {
  const height = (width * 140) / 100;
  return { x: x - width / 2, y: y - height / 2, width, height };
};

/**
 * The table of one player, drawn with Pixi. Everything stays on the table: the fronts with their
 * strengths, both hands, the buttons of the moment, and the panel with the withdrawal table and the
 * battles. A card is played with a tap on it and then on a front, or by dragging it there.
 */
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

  const missing = new Set<string>();
  const assets = await loadAssets(host.assets, {
    onError: (error) => {
      if (missing.has(error.message)) return;
      missing.add(error.message);
      host.reportNotice(`Three Fronts: ${error.message}`);
    },
  });
  const camera = new Camera();
  const world = new Container();
  const ui = new Container();
  const cardLayer = new Container();
  const status = new Text({
    text: '',
    style: {
      fill: COLORS.text,
      fontSize: 21,
      fontWeight: '700',
      align: 'center',
      wordWrap: true,
      wordWrapWidth: 520,
    },
  });
  const score = new Text({ text: '', style: { fill: COLORS.dim, fontSize: 15, align: 'center' } });
  const info = new Text({
    text: '',
    style: {
      fill: COLORS.marked,
      fontSize: 14,
      align: 'center',
      wordWrap: true,
      wordWrapWidth: 520,
    },
  });
  for (const text of [status, score, info]) text.anchor.set(0.5, 0.5);
  world.addChild(ui, cardLayer, status, score, info);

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
  let choice: Choice = NOTHING;
  let isWaiting = false;
  let layout: Layout | null = null;
  /** While cards move, a new drawing does not jump them to their places. */
  let isAnimating = false;
  let dragged: { key: string; hit: string; isMoving: boolean } | null = null;
  const views = new Map<string, CardView>();
  const abort = new AbortController();

  const rivalOf = ({ view }: Update) => view.players.find((id) => id !== view.me) ?? view.me;
  const nameOf = (id: string) => update?.names[id] ?? id;
  const isTall = () => pixi.size.width < pixi.size.height;

  function sendOnce(command: Command | null): void {
    if (!command || isWaiting) return;
    isWaiting = true;
    choice = NOTHING;
    alert.textContent = '';
    send(command);
    paint();
  }

  /** Picks a card in the hand, or drops it when it is picked already. */
  function pickHand(current: Update, card: CardId): void {
    const isPicked = choice.picked?.kind === 'hand' && choice.picked.card === card;
    choice = isPicked
      ? NOTHING
      : {
          picked: { kind: 'hand', card },
          faceDown: isForced(current, card) || !canGoFaceUp(current, card),
          isConfirming: false,
        };
    showInfo(isPicked ? null : card);
  }

  /** Does what a tap, a click or Enter on a thing means. */
  function activate(id: string): void {
    const current = update;
    if (!current || isWaiting) return;
    const [kind, value = ''] = id.split(':');
    const actions = current.actions;
    switch (kind) {
      case 'hand': {
        const card = value as CardId;
        const use = handUse(current, card);
        if (use === 'reveal') sendOnce(find(actions, 'REVEAL', (action) => action.card === card));
        else if (use === 'pick') pickHand(current, card);
        break;
      }
      case 'uid': {
        const uid = Number(value);
        const use = tableUse(current, choice, uid);
        if (use === 'pick') {
          const isPicked = choice.picked?.kind === 'uid' && choice.picked.uid === uid;
          choice = isPicked ? NOTHING : { ...NOTHING, picked: { kind: 'uid', uid } };
        } else sendOnce(use);
        break;
      }
      case 'front':
        sendOnce(frontCommand(current, choice, Number(value)));
        break;
      case 'name':
        sendOnce(find(actions, 'NAME', (action) => action.card === value));
        break;
      case 'face':
        choice = { ...choice, faceDown: !choice.faceDown };
        break;
      case 'withdraw':
        choice = { ...NOTHING, isConfirming: true };
        break;
      case 'confirm':
        sendOnce(find(actions, 'WITHDRAW'));
        break;
      case 'cancel':
        choice = NOTHING;
        break;
      default: {
        const type = kind?.toUpperCase();
        if (type === 'COURIER' || type === 'GIVE' || type === 'KEEP' || type === 'SKIP') {
          sendOnce(find(actions, type));
        }
      }
    }
    paint();
  }

  function showInfo(card: CardId | null): void {
    if (card === null) {
      info.text = '';
    } else {
      const { text } = getCard(card);
      info.text = `${describeCard(card)}${text ? `: ${text}` : ': no ability.'}`;
    }
    pixi.redraw();
  }

  /** What is under a point of the world: a button, a card, or a front. Cards on top come first. */
  function hitAt(point: Point): string | null {
    if (!layout) return null;
    const button = layout.buttons.find(({ rect }) => contains(rect, point));
    if (button) return button.id;
    const card = [...layout.cards].reverse().find(({ pose }) => contains(cardRect(pose), point));
    if (card) return card.hit;
    return layout.fronts.find(({ column }) => contains(column, point))?.hit ?? null;
  }

  const cardAt = (point: Point) =>
    layout
      ? [...layout.cards].reverse().find(({ pose }) => contains(cardRect(pose), point))
      : undefined;

  const stopPointer = connectPointer(pixi.canvas, {
    hover: (point) => {
      const world = point ? camera.toWorld(point) : null;
      const card = world ? cardAt(world) : undefined;
      const face = card ? views.get(card.key)?.look : undefined;
      const known = face?.face ?? (card?.key.startsWith('card-') ? null : undefined);
      if (card && known) showInfo(known);
      pixi.canvas.style.cursor = world && hitAt(world) ? 'pointer' : 'default';
    },
    press: (point) => {
      const current = update;
      const card = cardAt(camera.toWorld(point));
      if (!current || isWaiting || !card?.hit) return 'pan';
      const [kind, value = ''] = card.hit.split(':');
      const canDrag =
        (kind === 'hand' && handUse(current, value as CardId) === 'pick') ||
        (kind === 'uid' && tableUse(current, choice, Number(value)) === 'pick');
      if (!canDrag) return 'nothing';
      dragged = { key: card.key, hit: card.hit, isMoving: false };
      return 'drag';
    },
    click: (point) => {
      const hit = hitAt(camera.toWorld(point));
      if (hit) activate(hit);
    },
    drag: (point) => {
      const current = update;
      if (!dragged || !current) return;
      if (!dragged.isMoving) {
        dragged.isMoving = true;
        const [kind, value = ''] = dragged.hit.split(':');
        if (kind === 'hand') {
          const picked = choice.picked;
          if (picked?.kind !== 'hand' || picked.card !== value) pickHand(current, value as CardId);
        } else {
          choice = { ...NOTHING, picked: { kind: 'uid', uid: Number(value) } };
        }
        paint();
      }
      const view = views.get(dragged.key);
      if (!view) return;
      const at = camera.toWorld(point);
      cardLayer.addChild(view.container);
      view.setPose({ ...view.pose, x: at.x, y: at.y });
      pixi.redraw();
    },
    drop: (point) => {
      const at = camera.toWorld(point);
      dragged = null;
      // A card on the table under the pointer comes first, as for Bargain, and then the front.
      const target = cardAt(at);
      const front = layout?.fronts.find(({ column }) => contains(column, at));
      const current = update;
      if (current && target?.hit?.startsWith('uid:')) {
        const use = tableUse(current, choice, Number(target.hit.slice(4)));
        if (use && use !== 'pick') {
          sendOnce(use);
          return;
        }
      }
      if (current && front) {
        const command = frontCommand(current, choice, front.index);
        if (command) {
          sendOnce(command);
          return;
        }
      }
      paint();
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

  layer.element.addEventListener('focusin', (event) => {
    const id = event.target instanceof HTMLElement ? event.target.dataset.id : undefined;
    const card = id?.startsWith('hand:') ? id.slice(5) : null;
    if (card) showInfo(card as CardId);
  });

  /** Puts the world where the camera says, and the invisible buttons over the things. */
  function place(): void {
    const { x, y, scale } = camera.view;
    world.position.set(x, y);
    world.scale.set(scale);
    for (const text of [status, score, info]) text.resolution = window.devicePixelRatio * scale;
    describe();
    pixi.redraw();
  }

  function toScreen({ x, y, width, height }: Rectangle): Rectangle {
    const corner = camera.toScreen({ x, y });
    const { scale } = camera.view;
    return { ...corner, width: width * scale, height: height * scale };
  }

  /** Tells the access layer what is on the table, and where. */
  function describe(): void {
    const current = layout;
    if (!current || !update) return;
    const items: AccessItem[] = [
      {
        id: 'status',
        label: status.text,
        bounds: toScreen({ x: 0, y: 0, width: current.center * 2, height: 34 }),
      },
      {
        id: 'score',
        label: score.text,
        bounds: toScreen({ x: 0, y: 34, width: current.center * 2, height: 24 }),
      },
      ...current.buttons.map(({ id, label, rect }) => ({
        id,
        label,
        bounds: toScreen(rect),
        isUsable: true,
        ...(id === 'face' ? { isPressed: choice.faceDown } : {}),
      })),
      ...current.fronts.flatMap((front) => [
        {
          id: front.hit,
          label: front.label,
          bounds: toScreen(front.tile),
          isUsable: true,
          isDisabled: !front.isLit,
        },
        ...current.cards
          .filter(({ hit, pose }) => hit?.startsWith('uid:') && contains(front.column, pose))
          .map((card) => ({
            id: card.hit ?? card.key,
            label: card.label,
            bounds: toScreen(cardRect(card.pose)),
            isUsable: true,
            isPressed: card.isPressed,
          })),
      ]),
      ...current.cards
        .filter(({ key }) => key.startsWith('hand-'))
        .map((card) => ({
          id: card.hit ?? card.key,
          label: card.label,
          bounds: toScreen(cardRect(card.pose)),
          isUsable: true,
          isDisabled: card.hit === null,
          ...(card.hit ? { isPressed: card.isPressed } : {}),
        })),
      {
        id: 'panel',
        label: current.panelLines.map(({ text }) => text.trim()).join(' '),
        bounds: toScreen(current.panel),
      },
    ];
    layer.update(items);
  }

  /** Draws the fronts, the buttons and the panel again. Cards are views that keep their place. */
  function drawUi(current: Update, next: Layout): void {
    for (const child of ui.removeChildren()) child.destroy({ children: true });
    const { view } = current;
    const rival = rivalOf(current);
    for (const front of next.fronts) {
      const table = view.fronts[front.index];
      if (!table) continue;
      const box = new Graphics();
      if (front.isLit) {
        box
          .roundRect(front.column.x, front.column.y, front.column.width, front.column.height, 14)
          .fill({ color: COLORS.marked, alpha: 0.08 })
          .stroke({ width: 3, color: COLORS.marked });
      }
      box
        .roundRect(front.tile.x, front.tile.y, front.tile.width, front.tile.height, 10)
        .fill({ color: '#000000', alpha: 0.2 })
        .stroke({
          width: 2,
          color: front.isLit ? COLORS.marked : '#ffffff',
          alpha: front.isLit ? 1 : 0.2,
        });
      ui.addChild(box);
      const texture = assets.getTexture(`fronts/${table.front}`);
      if (texture) {
        const board = new Sprite(texture);
        const ratio = Math.min(
          front.board.width / texture.width,
          front.board.height / texture.height,
        );
        board.scale.set(ratio);
        board.position.set(
          front.board.x + (front.board.width - texture.width * ratio) / 2,
          front.board.y + (front.board.height - texture.height * ratio) / 2,
        );
        ui.addChild(board);
      } else {
        const name = new Text({
          text: front.label.split(':')[0] ?? '',
          style: { fill: COLORS.text, fontSize: 18, fontWeight: '700' },
        });
        name.anchor.set(0.5);
        name.position.set(
          front.board.x + front.board.width / 2,
          front.board.y + front.board.height / 2,
        );
        ui.addChild(name);
      }
      for (const [owner, y] of [
        [rival, front.theirsY],
        [view.me, front.mineY],
      ] as const) {
        const supplies = table.supplies[owner] ?? 0;
        const line = new Text({
          text: `${table.controller === owner ? '★ ' : ''}${owner === view.me ? 'You' : nameOf(owner)} ${String(
            table.strength[owner] ?? 0,
          )}${supplies > 0 ? ` (+${String(supplies)} supplies)` : ''}`,
          style: {
            fill: owner === view.me ? COLORS.mine : COLORS.theirs,
            fontSize: 16,
            fontWeight: '700',
          },
        });
        line.anchor.set(0.5);
        line.resolution = window.devicePixelRatio * camera.view.scale;
        line.position.set(front.tile.x + front.tile.width / 2, y);
        ui.addChild(line);
      }
    }
    for (const button of next.buttons) {
      const { x, y, width, height } = button.rect;
      const fill =
        button.tone === 'primary'
          ? COLORS.marked
          : button.tone === 'on'
            ? COLORS.picked
            : COLORS.button;
      ui.addChild(new Graphics().roundRect(x, y, width, height, 8).fill(fill));
      const label = new Text({
        text: button.text,
        style: {
          fill: COLORS.buttonText,
          fontSize: 16,
          fontWeight: button.tone === 'normal' ? '500' : '700',
        },
      });
      label.anchor.set(0.5);
      label.resolution = window.devicePixelRatio * camera.view.scale;
      label.position.set(x + width / 2, y + height / 2);
      ui.addChild(label);
    }
    for (const caption of next.captions) {
      const text = new Text({
        text: caption.text,
        style: { fill: COLORS.text, fontSize: 16, fontWeight: '700' },
      });
      text.anchor.set(0, 0.5);
      text.position.set(caption.x, caption.y);
      ui.addChild(text);
    }
    const { panel } = next;
    const box = new Graphics();
    ui.addChild(box);
    // A long line wraps, so each line starts below the one before it.
    let y = panel.y + 10;
    for (const line of next.panelLines) {
      const text = new Text({
        text: line.text,
        style: {
          fill: line.isStrong ? COLORS.marked : COLORS.text,
          fontSize: 14,
          fontWeight: line.isStrong ? '700' : '400',
          wordWrap: true,
          wordWrapWidth: panel.width - 20,
          lineHeight: 19,
        },
      });
      text.resolution = window.devicePixelRatio * camera.view.scale;
      text.position.set(panel.x + 10, y);
      ui.addChild(text);
      y += text.height + 3;
    }
    box
      .roundRect(panel.x, panel.y, panel.width, Math.max(panel.height, y - panel.y + 8), 12)
      .fill(COLORS.panel);
  }

  /** Brings the card views in line with the layout: new ones appear, and gone ones leave. */
  function syncCards(next: Layout, move: boolean): void {
    const keys = new Set(next.cards.map(({ key }) => key));
    for (const [key, view] of views) {
      if (keys.has(key)) continue;
      view.destroy();
      views.delete(key);
    }
    for (const spot of next.cards) {
      let view = views.get(spot.key);
      if (!view) {
        view = new CardView(assets);
        views.set(spot.key, view);
        view.setPose(spot.pose);
      }
      view.setLook(spot.look);
      if (move) view.setPose(spot.pose);
      // The order of the layout is the order of drawing: covered cards first.
      cardLayer.addChild(view.container);
    }
  }

  /** Lays out and draws everything for the current update and choice. */
  function paint(): void {
    const current = update;
    if (!current) return;
    const next = layOut(current, choice, isTall(), isWaiting);
    layout = next;
    camera.update(
      {
        bounds: { x: 0, y: 0, width: next.width, height: next.height },
        insets: { top: 6, right: 6, bottom: 6, left: 6 },
        maxZoom: 3,
        resetKey: `${String(isTall())}-${String(current.view.fronts.length)}`,
      },
      pixi.size,
    );
    status.text = isWaiting ? '' : describeChoice(current, choice, nameOf(rivalOf(current)));
    const { view } = current;
    const rival = rivalOf(current);
    score.text = `Battle ${String(view.battle)} · You ${String(view.scores[view.me] ?? 0)} – ${String(
      view.scores[rival] ?? 0,
    )} ${nameOf(rival)} · to ${String(view.target)} · you are ${view.first === view.me ? '1st' : '2nd'}`;
    status.position.set(next.center, 22);
    score.position.set(next.center, 50);
    info.position.set(next.center, 74);
    drawUi(current, next);
    syncCards(next, !isAnimating);
    place();
  }

  /** Moves, flips, brings and takes away cards between two layouts. */
  async function animate(
    before: Map<string, Pose>,
    events: readonly Event[],
    duration: number,
  ): Promise<void> {
    if (!layout || duration <= 0) return;
    const flipped = new Set(
      events.flatMap((event) => (event.type === 'FLIPPED' ? [`card-${String(event.uid)}`] : [])),
    );
    const played = new Map<string, Extract<Event, { type: 'PLAYED' }>>(
      events.flatMap((event) =>
        event.type === 'PLAYED' ? [[`card-${String(event.uid)}`, event] as const] : [],
      ),
    );
    const moves = layout.cards.map((spot) => {
      const old = before.get(spot.key);
      const event = played.get(spot.key);
      const from =
        old ??
        (event && event.player === update?.view.me && event.card
          ? before.get(`hand-${event.card}`)
          : event
            ? before.get('other-0')
            : undefined);
      return { spot, from: from ?? { ...spot.pose, alpha: 0 }, isFlip: flipped.has(spot.key) };
    });
    isAnimating = true;
    try {
      await tween({
        duration,
        signal: abort.signal,
        onUpdate: (progress) => {
          for (const { spot, from, isFlip } of moves) {
            const view = views.get(spot.key);
            if (!view) continue;
            view.setPose({
              x: mix(from.x, spot.pose.x, progress),
              y: mix(from.y, spot.pose.y, progress),
              width: mix(from.width, spot.pose.width, progress),
              alpha: mix(from.alpha, spot.pose.alpha, progress),
            });
            if (isFlip) view.setSqueeze(Math.abs(1 - 2 * progress));
          }
          pixi.redraw();
        },
      });
    } finally {
      isAnimating = false;
    }
  }

  return {
    async receive(message) {
      if (message.type === 'refused') {
        isWaiting = false;
        alert.textContent = message.refusal.message;
        paint();
        return null;
      }
      const previous = update?.view ?? null;
      const before = new Map([...views].map(([key, view]) => [key, view.pose]));
      update = message;
      isWaiting = false;
      choice = NOTHING;
      dragged = null;
      alert.textContent = '';
      const said = message.events.flatMap((event) => {
        const line = describeEvent(event, { playerId: message.playerId, names: message.names });
        return line === null ? [] : [line];
      });
      if (message.result) said.push(describeTurn(message));
      if (said.length > 0) announcer.textContent = said.join('. ');
      // After a jump, as in a replay, or at a new battle, nothing moves.
      const isLive =
        previous !== null &&
        message.events.length > 0 &&
        !message.events.some(({ type }) => type === 'BATTLE_STARTED');
      const speed = Math.max(host.getAnimationSpeed(), 0.1);
      const duration = isLive && !prefersReducedMotion() ? DURATION / speed : 0;
      isAnimating = duration > 0;
      paint();
      await animate(before, message.events, duration);
      paint();
      pixi.draw();
      return message.revision;
    },
    stop() {
      abort.abort();
      stopPointer();
      layer.stop();
      for (const view of views.values()) view.destroy();
      pixi.stop();
      assets.destroy();
      root.remove();
    },
  };
}
