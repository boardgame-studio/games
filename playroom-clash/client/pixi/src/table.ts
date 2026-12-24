import {
  Camera,
  connectPointer,
  createAccessLayer,
  loadAssets,
  prefersReducedMotion,
  startPixi,
  tween,
  type CameraFrame,
  type Point,
  type Rectangle,
} from '@boardgame-studio/renderer-kit-pixi';
import { Container, Graphics, Sprite, Text } from 'pixi.js';
import {
  describeEvent,
  isHeadquarters,
  kindLabel,
  otherPlayer,
  specialOf,
  TROOPS,
  type Command,
  type Event,
  type Kind,
  type Troop,
  type View,
} from 'playroom-clash/rules';
import {
  BACK_ASSET,
  baseCommand,
  buttonsOf,
  canPlace,
  describeBase,
  describeBox,
  describeCounts,
  describeDiscard,
  describeHiddenRack,
  describeKind,
  describeSpecial,
  discardOf,
  getSeatLooks,
  HIGHLIGHT,
  INK,
  instruction,
  isBaseUsable,
  layoutBoard,
  outlineOf,
  PAPER,
  specialAsset,
  targetsOf,
  TERRAIN_LOOKS,
  toyAsset,
  type BoardLayout,
  type Button,
  type Update,
} from 'playroom-clash-shared';
import type { BrowserHost, HostMessage } from '@boardgame-studio/renderer-protocol';

type PlayerId = string;

/** One step between two bases, in the renderer's own units. */
const STEP = 96;
const BASE_RADIUS = STEP * 0.31;
const HQ_RADIUS = STEP * 0.42;
const TOY = 76;
const TOY_GAP = 10;
const TOP = 250;
/** A face-down troop of the enemy rack, and a troop in a pile. */
const BACK = 32;
const PILE = 26;
/** How long a troop takes to drop onto its base, at the normal speed. */
const DURATION = 320;
const HIDDEN =
  'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap';

export interface Table {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

interface Hit {
  readonly id: string;
  readonly bounds: Rectangle;
}

const inside = ({ x, y }: Point, { x: left, y: top, width, height }: Rectangle, slack = 0) =>
  x >= left - slack && x <= left + width + slack && y >= top - slack && y <= top + height + slack;

/**
 * The table of one player, drawn with Pixi: the status and the buttons of the moment at the top,
 * the enemy's rack, the board, and the player's rack at the bottom. The kit's access layer puts a
 * button over each base, troop and button, so that the keys and screen readers can play too.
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
      host.reportNotice(`Playroom Clash: ${error.message}`);
    },
  });

  const camera = new Camera();
  const world = new Container();
  const ground = new Graphics();
  const marks = new Graphics();
  const tokens = new Container();
  const ui = new Container();
  const ghost = new Container();
  const text = (size: number, color: string, weight: 'normal' | '700' = 'normal') =>
    new Text({
      text: '',
      style: {
        fill: color,
        fontSize: size,
        fontWeight: weight,
        fontFamily: 'system-ui, sans-serif',
      },
    });
  const status = text(22, PAPER, '700');
  const info = text(15, '#f3e2c4');
  const warning = text(16, '#ffd0c4');
  const enemyLine = text(17, PAPER);
  const myLine = text(17, PAPER);
  for (const item of [status, info, warning]) item.anchor.set(0.5, 0.5);
  enemyLine.anchor.set(0, 0.5);
  myLine.anchor.set(0, 0.5);
  world.addChild(ground, marks, tokens, ui, status, info, warning, enemyLine, myLine, ghost);

  const pixi = await startPixi(root, {
    background: TERRAIN_LOOKS.rug.floor,
    onResize: () => {
      layout();
    },
  });
  pixi.stage.addChild(world);
  const layer = createAccessLayer({
    label: 'Playroom Clash',
    onActivate: (id) => {
      activate(id);
    },
  });
  root.append(layer.element, alert, announcer);

  let update: Update | null = null;
  let looks: ReturnType<typeof getSeatLooks> = {};
  const lookOf = (id: string) => looks[id] ?? { color: PAPER, tint: PAPER };
  let board: BoardLayout | null = null;
  let isWaiting = false;
  /** The index of the picked troop on the rack. */
  let picked: number | null = null;
  let hovered: string | null = null;
  let focused: string | null = null;
  let dragging: { index: number; at: Point } | null = null;
  /** How far each newly placed troop has dropped, from 0 to 1. */
  const dropped = new Map<string, number>();
  let hits: Hit[] = [];
  let buttons: Button[] = [];
  let width = 700;
  let height = 900;
  /** Where the board starts across, so that it stands in the middle. */
  let boardLeft = 0;
  const abort = new AbortController();

  const nameOf = (id: PlayerId) => update?.names[id] ?? id;
  const pickedKind = (): Kind | null =>
    picked === null ? null : ((update?.view.rack[picked] ?? null) as Kind | null);

  /** Where a place of the board is in the world. */
  const pointOf = (place: string): Point => {
    const { x, y } = board?.at(place) ?? { x: 0, y: 0 };
    return { x: boardLeft + x * STEP, y: TOP + (y + 0.5) * STEP };
  };
  const radiusOf = (place: string) => (isHeadquarters(place) ? HQ_RADIUS : BASE_RADIUS);
  const rackTop = () => TOP + ((board?.height ?? 6) + 1) * STEP + 20;
  const toyBounds = (index: number): Rectangle => {
    const count = update?.view.rack.length ?? 0;
    const total = count * TOY + Math.max(count - 1, 0) * TOY_GAP;
    return {
      x: width / 2 - total / 2 + index * (TOY + TOY_GAP),
      y: rackTop() + 34,
      width: TOY,
      height: TOY,
    };
  };

  function sendOnce(command: Command | null): void {
    if (!command || isWaiting) return;
    isWaiting = true;
    picked = null;
    alert.textContent = '';
    warning.text = '';
    send(command);
    paint();
  }

  const isToyLegal = (index: number) => {
    const kind = update?.view.rack[index];
    return !isWaiting && update !== null && kind !== undefined && canPlace(update, kind);
  };

  const isBaseLive = (place: string) =>
    update !== null && !isWaiting && isBaseUsable(update, pickedKind(), place);

  /** What a click or Enter on a thing does. */
  function activate(id: string): void {
    const current = update;
    if (!current || isWaiting) return;
    const [kind, value = ''] = id.split(':');
    if (kind === 'button') {
      sendOnce(buttons.find((button) => button.id === value)?.command ?? null);
    } else if (kind === 'toy') {
      const index = Number(value);
      if (!isToyLegal(index)) return;
      picked = picked === index ? null : index;
      const troop = current.view.rack[index];
      if (troop !== undefined) info.text = `${describeKind(troop)}: ${TROOPS[troop]?.rule ?? ''}`;
      paint();
    } else if (kind === 'base') {
      const command = baseCommand(current, pickedKind(), value);
      if (command) sendOnce(command);
      else if (picked !== null) {
        picked = null;
        paint();
      }
    }
  }

  function hitAt(point: Point, tolerance = 0): string | null {
    const at = camera.toWorld(point);
    const slack = tolerance / Math.max(camera.view.scale, 0.01);
    for (const hit of hits) if (inside(at, hit.bounds, slack)) return hit.id;
    return null;
  }

  const stopPointer = connectPointer(pixi.canvas, {
    hover: (point) => {
      const id = point ? hitAt(point) : null;
      if (id === hovered) return;
      hovered = id;
      const usable =
        id !== null &&
        ((id.startsWith('base:') && isBaseLive(id.slice(5))) ||
          (id.startsWith('toy:') && isToyLegal(Number(id.slice(4)))) ||
          id.startsWith('button:'));
      pixi.canvas.style.cursor = usable ? 'pointer' : 'default';
      if (id?.startsWith('base:') && update) {
        const place = id.slice(5);
        const rule = describeSpecial(update.view, place);
        const label = describeBase(update.view, place, update.names);
        info.text = rule ? `${label}. ${rule}` : label;
      }
      paint();
    },
    press: (point, tolerance) => {
      const id = hitAt(point, tolerance);
      if (id?.startsWith('toy:') && isToyLegal(Number(id.slice(4)))) {
        dragging = { index: Number(id.slice(4)), at: camera.toWorld(point) };
        return 'drag';
      }
      return 'nothing';
    },
    click: (point, tolerance) => {
      dragging = null;
      const id = hitAt(point, tolerance);
      if (id) activate(id);
      else if (picked !== null) {
        picked = null;
        paint();
      }
    },
    drag: (point) => {
      if (!dragging) return;
      dragging = { ...dragging, at: camera.toWorld(point) };
      picked = dragging.index;
      paint();
    },
    drop: (point) => {
      const from = dragging;
      dragging = null;
      const id = hitAt(point, 8);
      const kind = from ? update?.view.rack[from.index] : undefined;
      if (update && kind !== undefined && id?.startsWith('base:')) {
        const command = baseCommand(update, kind, id.slice(5));
        if (command?.type === 'PLACE') {
          sendOnce(command);
          return;
        }
      }
      picked = null;
      paint();
    },
    cancel: () => {
      dragging = null;
      paint();
    },
    panBy: () => undefined,
    zoomBy: () => undefined,
    canMove: () => false,
  });

  layer.element.addEventListener('focusin', (event) => {
    const id = event.target instanceof HTMLElement ? event.target.dataset.id : undefined;
    focused = id ?? null;
    paint();
  });
  layer.element.addEventListener('focusout', () => {
    focused = null;
    paint();
  });

  function frame(): CameraFrame {
    return {
      bounds: { x: 0, y: 0, width, height },
      insets: { top: 6, right: 6, bottom: 6, left: 6 },
      maxZoom: 1,
    };
  }

  /** Places the world on the screen, and the buttons over the things. */
  function layout(): void {
    camera.update(frame(), pixi.size);
    const { x, y, scale } = camera.view;
    world.position.set(x, y);
    world.scale.set(scale);
    for (const item of [status, info, warning, enemyLine, myLine])
      item.resolution = window.devicePixelRatio * scale;
    describe();
    pixi.redraw();
  }

  /** Tells the access layer what is on the table, and where. */
  function describe(): void {
    const current = update;
    if (!current) return;
    const { view } = current;
    const toScreen = ({ x, y, width: w, height: h }: Rectangle): Rectangle => {
      const corner = camera.toScreen({ x, y });
      const { scale } = camera.view;
      return { ...corner, width: w * scale, height: h * scale };
    };
    const rival = otherPlayer(view, view.me);
    layer.update([
      { id: 'status', label: status.text, bounds: toScreen({ x: 0, y: 0, width, height: 70 }) },
      ...buttons.map((button) => ({
        id: `button:${button.id}`,
        label: button.label,
        bounds: toScreen(
          hits.find((hit) => hit.id === `button:${button.id}`)?.bounds ?? {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
          },
        ),
        isUsable: true,
        isDisabled: isWaiting,
      })),
      {
        id: 'enemy',
        label: `${nameOf(rival)}: ${describeCounts(view, rival)}`,
        bounds: toScreen({ x: 0, y: TOP - 130, width, height: 24 }),
      },
      {
        id: 'enemy-rack',
        label: describeHiddenRack(view, rival, current.names),
        bounds: toScreen({ x: 0, y: TOP - 100, width, height: BACK + 4 }),
      },
      {
        id: 'enemy-discard',
        label: describeDiscard(view, rival, current.names),
        bounds: toScreen({ x: 0, y: TOP - 56, width: width / 2, height: PILE + 6 }),
      },
      {
        id: 'enemy-box',
        label: describeBox(view, rival, current.names),
        bounds: toScreen({ x: width / 2, y: TOP - 56, width: width / 2, height: PILE + 6 }),
      },
      ...(board?.places ?? []).map((place) => {
        const center = pointOf(place);
        const radius = radiusOf(place);
        const rule = describeSpecial(view, place);
        const label = describeBase(view, place, current.names);
        return {
          id: `base:${place}`,
          label: rule ? `${label}. ${rule}` : label,
          bounds: toScreen({
            x: center.x - radius,
            y: center.y - radius,
            width: radius * 2,
            height: radius * 2,
          }),
          isUsable: true,
          isDisabled: !isBaseLive(place),
        };
      }),
      ...(view.isWatching
        ? [
            {
              id: 'near-rack',
              label: describeHiddenRack(view, view.me, current.names),
              bounds: toScreen({ x: 0, y: rackTop() + 34, width, height: TOY }),
            },
          ]
        : []),
      ...view.rack.map((troop, index) => ({
        id: `toy:${String(index)}`,
        label: describeKind(troop),
        bounds: toScreen(toyBounds(index)),
        isUsable: true,
        isPressed: picked === index,
        isDisabled: !isToyLegal(index),
      })),
      {
        id: 'mine',
        label: `${view.isWatching ? nameOf(view.me) : 'You'}: ${describeCounts(view, view.me)}`,
        bounds: toScreen({ x: 0, y: rackTop(), width, height: 30 }),
      },
      {
        id: 'my-discard',
        label: describeDiscard(view, view.me, current.names),
        bounds: toScreen({
          x: 0,
          y: rackTop() + 34 + TOY + 12,
          width: width / 2,
          height: PILE + 6,
        }),
      },
      {
        id: 'my-box',
        label: describeBox(view, view.me, current.names),
        bounds: toScreen({
          x: width / 2,
          y: rackTop() + 34 + TOY + 12,
          width: width / 2,
          height: PILE + 6,
        }),
      },
    ]);
  }

  /** A troop on a disc of its owner's colour, with its strength. */
  function drawToken(
    view: View,
    troop: Troop,
    center: Point,
    radius: number,
    alpha = 1,
    scale = 1,
  ): void {
    const r = radius * scale;
    // A toy block: the colour of its owner, with a darker lower edge.
    const block = new Graphics()
      .roundRect(center.x - r, center.y - r, r * 2, r * 2, r * 0.36)
      .fill({ color: lookOf(troop.owner).color, alpha })
      .roundRect(center.x - r + 2, center.y + r * 0.72, r * 2 - 4, r * 0.24, r * 0.12)
      .fill({ color: '#000000', alpha: 0.22 * alpha })
      .roundRect(center.x - r, center.y - r, r * 2, r * 2, r * 0.36)
      .stroke({ width: 3, color: INK, alpha });
    tokens.addChild(block);
    const texture = assets.getTexture(toyAsset(troop.kind));
    if (texture) {
      const sprite = new Sprite(texture);
      sprite.anchor.set(0.5);
      sprite.width = r * 1.5;
      sprite.height = r * 1.5;
      sprite.position.set(center.x, center.y);
      sprite.alpha = alpha;
      tokens.addChild(sprite);
    }
    const badge = { x: center.x - r * 0.78, y: center.y + r * 0.78 };
    tokens.addChild(
      new Graphics()
        .circle(badge.x, badge.y, Math.max(r * 0.36, 7))
        .fill({ color: PAPER, alpha })
        .stroke({ width: 2, color: INK, alpha }),
    );
    const label = text(Math.max(10, r * 0.46), INK, '700');
    label.text = kindLabel(troop.kind);
    label.anchor.set(0.5);
    label.position.set(badge.x, badge.y);
    label.alpha = alpha;
    label.resolution = window.devicePixelRatio * camera.view.scale;
    tokens.addChild(label);
  }

  /** A face-down troop: a block of its owner's colour with the back printed on it. */
  function drawBack(view: View, owner: PlayerId, center: Point, size: number, alpha = 1): void {
    ui.addChild(
      new Graphics()
        .roundRect(center.x - size / 2, center.y - size / 2, size, size, size * 0.2)
        .fill({ color: lookOf(owner).color, alpha })
        .stroke({ width: 2, color: INK, alpha }),
    );
    const texture = assets.getTexture(BACK_ASSET);
    if (!texture) return;
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    sprite.width = size * 0.8;
    sprite.height = size * 0.8;
    sprite.alpha = alpha;
    sprite.position.set(center.x, center.y);
    ui.addChild(sprite);
  }

  /** One line: the discard of a player face up, and their troops in the box face down. */
  function drawPiles(view: View, owner: PlayerId, x: number, y: number): void {
    const label = (words: string, at: number) => {
      const item = text(14, '#f3e2c4');
      item.text = words;
      item.anchor.set(0, 0.5);
      item.position.set(at, y);
      item.resolution = window.devicePixelRatio * camera.view.scale;
      ui.addChild(item);
      return at + item.width + 8;
    };
    let at = label('Discard', x);
    const discard = discardOf(view, owner);
    if (discard.length === 0) at = label('—', at);
    for (const troop of discard) {
      drawToken(view, troop, { x: at + PILE / 2, y }, PILE / 2);
      at += PILE + 4;
    }
    at = label('Box', Math.max(at + 16, x + width / 2 - 40));
    for (let index = 0; index < (view.removedSizes[owner] ?? 0); index++) {
      drawBack(view, owner, { x: at + 11, y }, 22, 0.7);
      at += 26;
    }
  }

  function drawButton(button: Button, bounds: Rectangle): void {
    const isHot = hovered === `button:${button.id}` || focused === `button:${button.id}`;
    ui.addChild(
      new Graphics()
        .roundRect(bounds.x, bounds.y, bounds.width, bounds.height, bounds.height / 2)
        .fill(button.isPrimary ? HIGHLIGHT : PAPER)
        .stroke({ width: isHot ? 4 : 2, color: INK }),
    );
    const label = text(16, INK, '700');
    label.text = button.label;
    label.anchor.set(0.5);
    label.position.set(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    label.resolution = window.devicePixelRatio * camera.view.scale;
    ui.addChild(label);
  }

  /** Draws the table as it is now. */
  function paint(): void {
    const current = update;
    if (!current || !board) return;
    const { view } = current;
    const look = TERRAIN_LOOKS[view.terrain];
    pixi.setBackground(look.floor);
    hits = [];
    for (const child of [
      ...tokens.removeChildren(),
      ...ui.removeChildren(),
      ...ghost.removeChildren(),
    ])
      child.destroy();

    // The board: the ground, the regions with their medals, the paths and the bases.
    const boardWidth = board.width * STEP;
    const left = boardLeft;
    // The ground follows the outline of the bases, softened at its corners by a stroke.
    const outline = outlineOf(board).flatMap(({ x, y }) => [
      boardLeft + x * STEP,
      TOP + (y + 0.5) * STEP,
    ]);
    ground.clear();
    ground
      .poly(outline)
      .fill(look.ground)
      .stroke({ width: 0.3 * STEP, color: look.ground, join: 'round' });
    for (const region of board.regions) {
      const owner = view.claimed[region.id];
      const points = region.border.flatMap((place) => {
        const { x, y } = pointOf(place);
        return [x, y];
      });
      ground
        .poly(points)
        .fill(owner ? { color: lookOf(owner).tint } : { color: '#ffffff', alpha: 0.16 });
    }
    for (const [a, b] of board.links) {
      const from = pointOf(a);
      const to = pointOf(b);
      ground.moveTo(from.x, from.y).lineTo(to.x, to.y);
    }
    ground.stroke({ width: 0.14 * STEP, color: look.path, cap: 'round' });
    for (const region of board.regions) {
      const center = board.regionCenter(region);
      const at = { x: left + center.x * STEP, y: TOP + (center.y + 0.5) * STEP };
      const owner = view.claimed[region.id];
      ground
        .circle(at.x, at.y, 0.2 * STEP)
        .fill(owner ? lookOf(owner).color : HIGHLIGHT)
        .stroke({ width: 3, color: INK });
      const medals = text(0.26 * STEP, INK, '700');
      medals.text = String(region.medals);
      medals.anchor.set(0.5);
      medals.position.set(at.x, at.y);
      medals.resolution = window.devicePixelRatio * camera.view.scale;
      ui.addChild(medals);
    }

    marks.clear();
    const kind = pickedKind();
    const targets = new Set(kind === null || isWaiting ? [] : targetsOf(current, kind));
    for (const place of board.places) {
      const center = pointOf(place);
      const radius = radiusOf(place);
      hits.push({
        id: `base:${place}`,
        bounds: {
          x: center.x - radius,
          y: center.y - radius,
          width: radius * 2,
          height: radius * 2,
        },
      });
      const hq = isHeadquarters(place);
      const owner = hq ? view.players[place === 'hq-1' ? 0 : 1] : undefined;
      const fill = owner ? lookOf(owner).tint : look.base;
      if (hq)
        ground.roundRect(
          center.x - radius,
          center.y - radius,
          radius * 2,
          radius * 2,
          radius * 0.4,
        );
      else
        ground.roundRect(
          center.x - radius,
          center.y - radius,
          radius * 2,
          radius * 2,
          radius * 0.3,
        );
      ground.fill(fill).stroke({ width: 3, color: INK });
      const live = targets.has(place) || (kind === null && isBaseLive(place));
      const halo = (grow: number) =>
        marks.roundRect(
          center.x - radius - grow,
          center.y - radius - grow,
          (radius + grow) * 2,
          (radius + grow) * 2,
          radius * 0.4,
        );
      if (live) halo(7).stroke({ width: 5, color: HIGHLIGHT });
      if (hovered === `base:${place}` || focused === `base:${place}`) {
        halo(12).stroke({ width: 3, color: PAPER });
      }
      if (hq) {
        const label = text(16, INK, '700');
        label.text = 'HQ';
        label.anchor.set(0.5);
        label.position.set(center.x, center.y);
        label.resolution = window.devicePixelRatio * camera.view.scale;
        ui.addChild(label);
      }
      const stack = view.board[place] ?? [];
      const top = stack.at(-1);
      if (top) {
        const progress = dropped.get(place) ?? 1;
        drawToken(
          view,
          top,
          { x: center.x, y: center.y - (1 - progress) * 40 },
          radius * 0.86,
          progress,
          1 + (1 - progress) * 0.3,
        );
      }
      if (stack.length > 1) {
        const depth = text(13, PAPER, '700');
        depth.text = `×${String(stack.length)}`;
        depth.anchor.set(0.5);
        const at = { x: center.x + radius * 0.85, y: center.y + radius * 0.85 };
        ui.addChild(new Graphics().roundRect(at.x - 14, at.y - 9, 28, 18, 8).fill(INK));
        depth.position.set(at.x, at.y);
        depth.resolution = window.devicePixelRatio * camera.view.scale;
        ui.addChild(depth);
      }
      const special = specialOf(view, place);
      if (special) {
        const at = { x: center.x + radius * 0.82, y: center.y - radius * 0.82 };
        ui.addChild(
          new Graphics()
            .circle(at.x, at.y, radius * 0.42)
            .fill(PAPER)
            .stroke({ width: 2, color: INK }),
        );
        const texture = assets.getTexture(specialAsset(special));
        if (texture) {
          const sprite = new Sprite(texture);
          sprite.anchor.set(0.5);
          sprite.width = radius * 0.7;
          sprite.height = radius * 0.7;
          sprite.position.set(at.x, at.y);
          ui.addChild(sprite);
        }
      }
    }

    // The head: the status, the buttons and the enemy's line.
    status.text = instruction(current, kind, isWaiting);
    status.position.set(width / 2, 22);
    info.position.set(width / 2, 50);
    warning.position.set(width / 2, 50);
    info.visible = warning.text === '';
    buttons = isWaiting || current.result ? [] : buttonsOf(current);
    const buttonWidth = (button: Button) => Math.max(110, button.label.length * 9 + 30);
    const total = buttons.reduce((sum, button) => sum + buttonWidth(button) + 10, -10);
    let x = width / 2 - total / 2;
    for (const button of buttons) {
      const bounds = { x, y: 70, width: buttonWidth(button), height: 38 };
      hits.push({ id: `button:${button.id}`, bounds });
      drawButton(button, bounds);
      x += bounds.width + 10;
    }
    const rival = otherPlayer(view, view.me);
    const isActive = (id: PlayerId) => !current.result && current.activePlayers.includes(id);
    enemyLine.text = `${isActive(rival) ? '▶ ' : ''}${nameOf(rival)} · ${describeCounts(view, rival)}`;
    enemyLine.position.set(left + 0.25 * STEP, TOP - 118);
    const count = view.rackSizes[rival] ?? 0;
    for (let index = 0; index < count; index++) {
      drawBack(
        view,
        rival,
        { x: left + 0.25 * STEP + index * (BACK + 6) + BACK / 2, y: TOP - 82 },
        BACK,
      );
    }
    drawPiles(view, rival, left + 0.25 * STEP, TOP - 40);

    // The player's line and rack.
    myLine.text = `${isActive(view.me) ? '▶ ' : ''}${view.isWatching ? nameOf(view.me) : 'You'} · ${describeCounts(view, view.me)}`;
    myLine.position.set(left + 0.25 * STEP, rackTop() + 12);
    drawPiles(view, view.me, left + 0.25 * STEP, rackTop() + 34 + TOY + 28);
    const closed = view.isWatching ? (view.rackSizes[view.me] ?? 0) : 0;
    for (let index = 0; index < closed; index++) {
      const x = width / 2 + (index - (closed - 1) / 2) * (BACK + 12);
      drawBack(view, view.me, { x, y: rackTop() + 34 + TOY / 2 }, BACK);
    }
    view.rack.forEach((troop, index) => {
      const bounds = toyBounds(index);
      hits.push({ id: `toy:${String(index)}`, bounds });
      const legal = isToyLegal(index);
      const center = { x: bounds.x + TOY / 2, y: bounds.y + TOY / 2 };
      if (dragging?.index === index) {
        drawToken(view, { owner: view.me, kind: troop }, center, TOY / 2, 0.3);
        return;
      }
      drawToken(view, { owner: view.me, kind: troop }, center, TOY / 2, legal ? 1 : 0.5);
      if (picked === index)
        marks
          .roundRect(center.x - TOY / 2 - 6, center.y - TOY / 2 - 6, TOY + 12, TOY + 12, 18)
          .stroke({ width: 5, color: HIGHLIGHT });
      if (hovered === `toy:${String(index)}` || focused === `toy:${String(index)}`) {
        marks
          .roundRect(center.x - TOY / 2 - 11, center.y - TOY / 2 - 11, TOY + 22, TOY + 22, 20)
          .stroke({ width: 3, color: PAPER });
      }
    });
    if (dragging) {
      const troop = view.rack[dragging.index];
      if (troop !== undefined) {
        const before = tokens.children.length;
        drawToken(view, { owner: view.me, kind: troop }, dragging.at, TOY / 2);
        ghost.addChild(...tokens.removeChildren(before));
      }
    }
    describe();
    pixi.redraw();
  }

  return {
    async receive(message) {
      if (message.type === 'refused') {
        isWaiting = false;
        alert.textContent = message.refusal.message;
        warning.text = message.refusal.message;
        paint();
        return null;
      }
      const previous = update?.view ?? null;
      update = message;
      looks = getSeatLooks(message.view.players, message.colors);
      isWaiting = false;
      picked = null;
      alert.textContent = '';
      warning.text = '';
      board = layoutBoard(message.view, message.view.me);
      // The words about the thing under the pointer may have changed.
      info.text = hovered?.startsWith('base:')
        ? describeBase(message.view, hovered.slice(5), message.names)
        : '';
      width = Math.max(board.width * STEP, 8 * (TOY + TOY_GAP) + 40);
      height = rackTop() + 34 + TOY + 60;
      boardLeft = (width - board.width * STEP) / 2;
      const said = message.events.flatMap(
        (event) => describeEvent(event, { playerId: message.playerId, names: message.names }) ?? [],
      );
      if (message.result) said.push(instruction(message, null, false));
      if (said.length > 0) announcer.textContent = said.join(' ');
      const speed = Math.max(host.getAnimationSpeed(), 0.1);
      const duration = prefersReducedMotion() ? 0 : DURATION / speed;
      // After a jump, as in a replay, nothing moves.
      const isLive = previous !== null && message.events.length > 0;
      const placed = message.events.flatMap((event) =>
        event.type === 'PLACED' ? [event.base] : [],
      );
      dropped.clear();
      if (isLive) for (const place of placed) dropped.set(place, 0);
      layout();
      paint();
      if (isLive && placed.length > 0) {
        await tween({
          duration,
          signal: abort.signal,
          onUpdate: (progress) => {
            for (const place of placed) dropped.set(place, progress);
            paint();
          },
        });
      }
      dropped.clear();
      paint();
      pixi.draw();
      return message.revision;
    },
    stop() {
      abort.abort();
      stopPointer();
      layer.stop();
      assets.destroy();
      pixi.stop();
      root.remove();
    },
  };
}
