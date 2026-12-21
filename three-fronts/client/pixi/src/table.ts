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
import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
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
import { CardView } from './card-view.js';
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
  type Pose,
  type Update,
  COLORS,
  describeBattle,
  drawFelt,
  layOut,
  NO_MOTION,
  planMotion,
  shareOf,
  type Exit,
  type Layout,
  type Look,
  type Motion,
} from 'three-fronts-shared';
import type { BattleRecord } from 'three-fronts/rules';

/** How long cards take to move, flip and fade, at the normal speed. */
const DURATION = 520;
/** How long the banner at the end of a battle stays, at the normal speed. */
const BANNER = 2400;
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
  /** What moves with the cards: the strength bars of the fronts and the pulses of a capture. */
  const fx = new Graphics();
  const banner = new Container();
  banner.visible = false;
  world.addChild(ui, fx, cardLayer, status, score, info, banner);
  /** The felt of the table, under everything, in the size of the screen. */
  const felt = new Sprite(Texture.from(drawFelt()));

  const pixi = await startPixi(root, {
    background: COLORS.background,
    onResize: () => {
      paint();
    },
  });
  pixi.stage.addChild(felt, world);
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
  /** Cards that leave the table, while they go. */
  const leaving = new Map<string, { view: CardView; exit: Exit }>();
  /** What moves now, read from the events of the last update. */
  let motion: Motion = NO_MOTION;
  /** The share of each front's strength that the viewer had before the last update. */
  let shares: readonly number[] = [];
  /** How far the moving things are, from 0 to 1. */
  let progress = 1;
  let bannerTimer = 0;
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
    // A soft glow behind the hand of the commander whose turn it is.
    if (!current.result) {
      const mine = current.activePlayers.includes(view.me);
      const theirs = current.activePlayers.includes(rival);
      const glow = (prefix: string, color: string) => {
        const hand = next.cards.filter(({ key }) => key.startsWith(prefix));
        if (hand.length === 0) return;
        const left = Math.min(...hand.map(({ pose }) => pose.x - pose.width / 2));
        const right = Math.max(...hand.map(({ pose }) => pose.x + pose.width / 2));
        const top = Math.min(...hand.map(({ pose }) => pose.y - pose.width * 0.7));
        const bottom = Math.max(...hand.map(({ pose }) => pose.y + pose.width * 0.7));
        const shine = new Graphics();
        for (let ring = 4; ring >= 1; ring--) {
          const grow = ring * 7;
          shine
            .roundRect(
              left - grow,
              top - grow,
              right - left + grow * 2,
              bottom - top + grow * 2,
              12 + grow,
            )
            .fill({ color, alpha: 0.05 });
        }
        ui.addChild(shine);
      };
      if (mine) glow('hand-', COLORS.mine);
      if (theirs) glow('other-', COLORS.theirs);
    }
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
      // The tile wears the colour of the commander who holds the front.
      const holder = table.controller === view.me ? COLORS.mine : COLORS.theirs;
      box
        .roundRect(front.tile.x + 2, front.tile.y + 4, front.tile.width, front.tile.height, 10)
        .fill({ color: '#000000', alpha: 0.25 })
        .roundRect(front.tile.x, front.tile.y, front.tile.width, front.tile.height, 10)
        .fill({ color: holder, alpha: 0.12 })
        .stroke({
          width: front.isLit ? 3 : 2,
          color: front.isLit ? COLORS.marked : holder,
          alpha: front.isLit ? 1 : 0.55,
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
    const origins = new Set(motion.origins.values());
    for (const [key, view] of views) {
      if (keys.has(key)) continue;
      views.delete(key);
      // A card that becomes another, as a card of the hand that is played, needs no way out.
      if (isAnimating && !origins.has(key)) {
        leaving.set(key, { view, exit: motion.exits.get(key) ?? 'away' });
        cardLayer.addChild(view.container);
      } else view.destroy();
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
    felt.width = pixi.size.width;
    felt.height = pixi.size.height;
    drawUi(current, next);
    drawEffects(current, next);
    syncCards(next, !isAnimating);
    place();
  }

  /** Draws what moves with the cards: the strength bar of each front, and the pulse of a capture. */
  function drawEffects(current: Update, next: Layout): void {
    fx.clear();
    const { view } = current;
    for (const front of next.fronts) {
      const table = view.fronts[front.index];
      if (!table) continue;
      // A bar beside the front, theirs from the top and mine from the bottom, as a tug of war.
      const now = shareOf(table.strength, view.me);
      const share = mix(shares[front.index] ?? now, now, progress);
      const bar = { x: front.tile.x + front.tile.width - 9, y: front.tile.y + 30, height: 80 };
      const split = bar.y + bar.height * (1 - share);
      fx.roundRect(bar.x - 1, bar.y - 1, 6, bar.height + 2, 3).fill({
        color: '#000000',
        alpha: 0.35,
      });
      if (split > bar.y) fx.rect(bar.x, bar.y, 4, split - bar.y).fill(COLORS.theirs);
      if (split < bar.y + bar.height) {
        fx.rect(bar.x, split, 4, bar.y + bar.height - split).fill(COLORS.mine);
      }
      const holder = motion.captured.get(front.index);
      if (holder !== undefined && progress < 1) {
        const grow = progress * 22;
        fx.roundRect(
          front.tile.x - grow,
          front.tile.y - grow,
          front.tile.width + grow * 2,
          front.tile.height + grow * 2,
          10 + grow,
        ).stroke({
          width: 6 * (1 - progress) + 1,
          color: holder === view.me ? COLORS.mine : COLORS.theirs,
          alpha: 1 - progress,
        });
      }
    }
  }

  /** Shows who won a battle for a while, over the fronts. It does not hold up the game. */
  function showBanner(record: BattleRecord, speed: number, isMoving: boolean): void {
    const current = update;
    if (!current || !layout) return;
    const { title, detail, isMine } = describeBattle(record, current.view.me, {
      ...current.names,
      [current.view.me]: 'You',
    });
    for (const child of banner.removeChildren()) child.destroy({ children: true });
    const heading = new Text({
      text: title,
      style: { fill: COLORS.buttonText, fontSize: 26, fontWeight: '800', align: 'center' },
    });
    const words = new Text({
      text: detail,
      style: { fill: COLORS.buttonText, fontSize: 16, align: 'center' },
    });
    for (const text of [heading, words]) {
      text.anchor.set(0.5);
      text.resolution = window.devicePixelRatio * camera.view.scale * 1.5;
    }
    heading.position.set(0, -12);
    words.position.set(0, 20);
    const width = Math.max(heading.width, words.width) + 64;
    banner.addChild(
      new Graphics()
        .roundRect(-width / 2 + 4, -42, width, 92, 16)
        .fill({ color: '#000000', alpha: 0.35 })
        .roundRect(-width / 2, -46, width, 92, 16)
        .fill(isMine ? COLORS.mine : COLORS.theirs)
        .stroke({ width: 3, color: '#ffffff', alpha: 0.7 }),
      heading,
      words,
    );
    const tile = layout.fronts[0]?.tile;
    banner.position.set(layout.center, tile ? tile.y + tile.height / 2 : layout.height / 2);
    banner.visible = true;
    banner.alpha = 1;
    banner.scale.set(1);
    if (isMoving) {
      void tween({
        duration: 320 / speed,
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
    }, BANNER / speed);
    pixi.redraw();
  }

  /** Moves, turns over, brings and takes away cards between two layouts. */
  async function animate(
    before: ReadonlyMap<string, { pose: Pose; look: Look | null }>,
    duration: number,
  ): Promise<void> {
    const current = update;
    if (!layout || !current || duration <= 0) return;
    const moves = layout.cards.map((spot) => {
      const origin = motion.origins.get(spot.key);
      const from = before.get(spot.key)?.pose ??
        (origin ? before.get(origin)?.pose : undefined) ?? {
          ...spot.pose,
          y: spot.pose.y + 24,
          alpha: 0,
        };
      const distance = Math.hypot(spot.pose.x - from.x, spot.pose.y - from.y);
      const turnFrom = motion.flips.has(spot.key) ? (before.get(spot.key)?.look ?? null) : null;
      return { spot, from, distance, turnFrom };
    });
    // A card that goes back to the hand goes to the place of its new self there.
    const targets = new Map(
      [...motion.origins].flatMap(([key, origin]) => {
        const spot = layout?.cards.find((card) => card.key === key);
        return spot ? [[origin, spot.pose] as const] : [];
      }),
    );
    const exits = [...leaving].map(([key, { view, exit }]) => ({
      view,
      exit,
      from: view.pose,
      to: targets.get(key) ?? null,
    }));
    isAnimating = true;
    try {
      await tween({
        duration,
        signal: abort.signal,
        onUpdate: (amount) => {
          progress = amount;
          for (const { spot, from, distance, turnFrom } of moves) {
            const view = views.get(spot.key);
            if (!view) continue;
            view.setPose({
              x: mix(from.x, spot.pose.x, amount),
              y: mix(from.y, spot.pose.y, amount),
              width: mix(from.width, spot.pose.width, amount),
              alpha: mix(from.alpha, spot.pose.alpha, amount),
            });
            // A card that travels or turns over rises from the table on its way.
            const rise = Math.sin(amount * Math.PI);
            view.setLift(turnFrom ? rise : rise * Math.min(distance / 160, 1));
            if (turnFrom) {
              view.setLook(amount < 0.5 ? turnFrom : spot.look);
              view.setSqueeze(Math.abs(1 - 2 * amount));
            }
          }
          for (const { view, exit, from, to } of exits) {
            if (exit === 'destroyed') view.setBurn(amount);
            else if (exit === 'to-hand' && to) {
              view.setPose({
                x: mix(from.x, to.x, amount),
                y: mix(from.y, to.y, amount),
                width: mix(from.width, to.width, amount),
                alpha: from.alpha * (1 - amount),
              });
              view.setLift(Math.sin(amount * Math.PI));
            } else view.setPose({ ...from, alpha: from.alpha * (1 - amount) });
          }
          if (update && layout) drawEffects(update, layout);
          pixi.redraw();
        },
      });
    } finally {
      for (const view of views.values()) {
        view.setLift(0);
        view.setSqueeze(1);
      }
      for (const { view } of leaving.values()) view.destroy();
      leaving.clear();
      progress = 1;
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
      const before = new Map(
        [...views].map(([key, view]) => [key, { pose: view.pose, look: view.look }]),
      );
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
      motion = planMotion(previous, message.view, message.events, new Set(before.keys()));
      shares =
        previous && isLive
          ? previous.fronts.map((table) => shareOf(table.strength, previous.me))
          : [];
      isAnimating = duration > 0;
      progress = duration > 0 ? 0 : 1;
      paint();
      if (motion.battle && previous) {
        showBanner(motion.battle, speed, !prefersReducedMotion());
      }
      await animate(before, duration);
      motion = NO_MOTION;
      paint();
      pixi.draw();
      return message.revision;
    },
    stop() {
      abort.abort();
      window.clearTimeout(bannerTimer);
      stopPointer();
      layer.stop();
      for (const view of views.values()) view.destroy();
      pixi.stop();
      assets.destroy();
      root.remove();
    },
  };
}
