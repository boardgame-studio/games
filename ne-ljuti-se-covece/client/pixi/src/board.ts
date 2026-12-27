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
import {
  getField,
  getSeat,
  isInGoal,
  PIECES,
  SEATS,
  TRACK_LENGTH,
  YARD,
  type Command,
  type Event,
  type Steps,
  type View,
} from 'ne-ljuti-se-covece/rules';
import type { GameSound } from 'ne-ljuti-se-covece-shared';
import type { BrowserHost, HostMessage, RendererUpdate } from '@boardgame-studio/renderer-protocol';
import { Container, Graphics, Sprite, Text } from 'pixi.js';
import { getSeatColors, lighten, type SeatColor } from './colors.js';

type PlayerId = string;
type Update = RendererUpdate<View, Command, Event>;

/** How long a piece takes to hop one field, at the normal speed. */
const HOP = 110;
/** How long the die rolls, and a captured piece takes to slide home. */
const ROLL = 450;
const SLIDE = 450;
/** The board is a cross on a grid of 11 x 11 cells. */
const SIZE = 11;
const MIDDLE = 5;
const CELL = 56;
const TOP = 84;
const BOARD = SIZE * CELL;
const PANEL_WIDTH = 250;
const PLACES = ['1st', '2nd', '3rd', '4th'];
const COLORS = {
  background: '#e9e1cf',
  board: '#fbf6ea',
  field: '#ffffff',
  line: '#8b7f6a',
  text: '#2b2620',
  dim: '#6b6152',
  mark: '#1f2430',
  path: '#1f2430',
} as const;

const HIDDEN =
  'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap';

export interface Board {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

interface Cell {
  readonly row: number;
  readonly column: number;
}

/** Turns a cell of the first seat clockwise, so that it belongs to another seat. */
function turn(seat: number, row: number, column: number): Cell {
  let cell = { row, column };
  for (let index = 0; index < seat; index++) {
    cell = { row: cell.column, column: SIZE - 1 - cell.row };
  }
  return cell;
}

/** The fields from the start of the first seat to the last one before the start of the second. */
const QUARTER = [
  ...[0, 1, 2, 3, 4].map((column) => [4, column] as const),
  ...[3, 2, 1, 0].map((row) => [row, 4] as const),
  [0, MIDDLE] as const,
];
const QUARTER_LENGTH = TRACK_LENGTH / SEATS;

const trackCell = (field: number): Cell => {
  const [row, column] = QUARTER[field % QUARTER_LENGTH] ?? [0, 0];
  return turn(Math.floor(field / QUARTER_LENGTH), row, column);
};
const goalCell = (seat: number, index: number) => turn(seat, MIDDLE, index + 1);
const yardCell = (seat: number, piece: number) =>
  turn(seat, 1 + Math.floor(piece / 2), 1 + (piece % 2));
const center = ({ row, column }: Cell): Point => ({
  x: column * CELL + CELL / 2,
  y: TOP + row * CELL + CELL / 2,
});

/** The cell that a piece of a seat stands on. */
function cellOf(seat: number, steps: Steps, piece: number): Cell {
  if (steps === YARD) return yardCell(seat, piece);
  return isInGoal(steps) ? goalCell(seat, steps - TRACK_LENGTH) : trackCell(getField(seat, steps));
}

/** The cells that a piece passes and reaches with a roll, without the one where it stands. */
function pathOf(seat: number, steps: Steps, roll: number, piece: number): Cell[] {
  if (steps === YARD) return [cellOf(seat, 0, piece)];
  return Array.from({ length: roll }, (_item, index) => cellOf(seat, steps + index + 1, piece));
}

function describePlace(steps: Steps): string {
  if (steps === YARD) return 'in the yard';
  if (isInGoal(steps)) return `in the goal, field ${String(steps - TRACK_LENGTH + 1)}`;
  return `${String(steps)} fields from the start`;
}

/** What happened, in words, for the announcements. */
function describeEvent(event: Event, name: (id: PlayerId) => string): string {
  switch (event.type) {
    case 'DIE_ROLLED':
      return `${name(event.playerId)} rolled a ${String(event.value)}`;
    case 'PIECE_MOVED':
      return event.from === YARD
        ? `${name(event.playerId)} brought a piece in`
        : `${name(event.playerId)} moved a piece ${isInGoal(event.to) ? 'into the goal' : `to ${String(event.to)} fields from the start`}`;
    case 'PIECE_CAPTURED':
      return `${name(event.by)} sent a piece of ${name(event.playerId)} back to the yard`;
    case 'PLAYER_FINISHED':
      return `${name(event.playerId)} finished ${PLACES[event.place - 1] ?? ''}`;
    case 'TURN_LOST':
      return `${name(event.playerId)} cannot move`;
  }
}

/** The pips of a die face, in a box of 1, for when its image is missing. */
const PIPS: Readonly<Record<number, readonly (readonly [number, number])[]>> = {
  1: [[0.5, 0.5]],
  2: [
    [0.27, 0.27],
    [0.73, 0.73],
  ],
  3: [
    [0.27, 0.27],
    [0.5, 0.5],
    [0.73, 0.73],
  ],
  4: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  5: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.5, 0.5],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  6: [
    [0.27, 0.25],
    [0.73, 0.25],
    [0.27, 0.5],
    [0.73, 0.5],
    [0.27, 0.75],
    [0.73, 0.75],
  ],
};

/** The board of one player: the status, the cross with the die in the middle, and the players. */
export async function createBoard(
  host: BrowserHost,
  send: (command: Command) => void,
  sound: Pick<GameSound, 'land' | 'capture'>,
): Promise<Board> {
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
      host.reportNotice(`Ne ljuti se čoveče: ${error.message}`);
    },
  });
  for (let value = 1; value <= 6; value++) {
    if (!(`die-${String(value)}` in host.assets) && missing.size === 0) {
      missing.add('die');
      host.reportNotice(`Ne ljuti se čoveče has no image "die-${String(value)}".`);
    }
  }

  const camera = new Camera();
  const world = new Container();
  const boardLayer = new Graphics();
  const pathLayer = new Graphics();
  const pieceLayer = new Container();
  const uiLayer = new Container();
  world.addChild(boardLayer, pathLayer, pieceLayer, uiLayer);
  const status = new Text({
    text: '',
    style: {
      fill: COLORS.text,
      fontSize: 24,
      fontWeight: '700',
      align: 'center',
      wordWrap: true,
      wordWrapWidth: BOARD - 20,
    },
  });
  status.anchor.set(0.5);
  const dieRing = new Graphics();
  const die = new Container();
  const dieFace = new Sprite();
  const diePips = new Graphics();
  const dieBlank = new Text({
    text: '?',
    style: { fill: COLORS.text, fontSize: 30, fontWeight: '700' },
  });
  dieBlank.anchor.set(0.5);
  die.addChild(dieFace, diePips, dieBlank);
  const playerList = new Container();
  uiLayer.addChild(status, dieRing, die, playerList);
  const DIE = 46;
  const dieCenter = center({ row: MIDDLE, column: MIDDLE });
  die.position.set(dieCenter.x, dieCenter.y);
  dieRing.position.set(dieCenter.x, dieCenter.y);

  /** The color of each side of the board, which stays the same for a whole match. */
  let seatColors: readonly SeatColor[] = [];
  const colorOf = (seat: number) => seatColors[seat]?.value ?? COLORS.line;

  /** Draws what does not change in a match: the track, the starts, the goals and the yards. */
  function drawBoard(): void {
    boardLayer
      .clear()
      .roundRect(4, TOP + 4, BOARD - 8, BOARD - 8, 24)
      .fill(COLORS.board)
      .stroke({ width: 2, color: COLORS.line });
    for (let field = 0; field < TRACK_LENGTH; field++) {
      const { x, y } = center(trackCell(field));
      const start = field % QUARTER_LENGTH === 0 ? colorOf(field / QUARTER_LENGTH) : null;
      boardLayer
        .circle(x, y, CELL * 0.38)
        .fill(start === null ? COLORS.field : lighten(start))
        .stroke({ width: start === null ? 2 : 5, color: start ?? COLORS.line });
    }
    for (let seat = 0; seat < SEATS; seat++) {
      const color = colorOf(seat);
      for (let index = 0; index < PIECES; index++) {
        for (const cell of [goalCell(seat, index), yardCell(seat, index)]) {
          const { x, y } = center(cell);
          boardLayer
            .circle(x, y, CELL * 0.38)
            .fill(lighten(color))
            .stroke({ width: 2, color });
        }
      }
    }
  }

  /** Takes the colors of an update. The pieces are drawn again when they are other ones. */
  function takeColors({ view, colors }: Update): void {
    const next = getSeatColors(view.players, colors);
    const isSame = (color: SeatColor, seat: number) => color.value === seatColors[seat]?.value;
    if (next.every(isSame)) return;
    seatColors = next;
    for (const { container } of pieces.values()) container.destroy({ children: true });
    pieces.clear();
    drawBoard();
  }

  /** One piece by `player:index`, which keeps its place to move from it. */
  const pieces = new Map<string, { container: Container; ring: Graphics; at: Point }>();

  const pixi = await startPixi(root, {
    background: COLORS.background,
    onResize: () => {
      paint();
    },
  });
  pixi.stage.addChild(world);
  const layer = createAccessLayer({
    label: 'Board',
    onActivate: (id) => {
      activate(id);
    },
  });
  root.append(layer.element, alert, announcer);

  let update: Update | null = null;
  let isWaiting = false;
  let isAnimating = false;
  let isStopped = false;
  /** The own piece whose path shows, while the player points at it or focuses it. */
  let shown: number | null = null;
  let dragged: number | null = null;
  /** The value that the die shows while it rolls. */
  let rolling: number | null = null;
  let isTall = false;
  const abort = new AbortController();
  const stopped = () => isStopped;

  const nameOf = (id: PlayerId) => update?.names[id] ?? id;
  const canRoll = () =>
    !isWaiting && !isAnimating && (update?.actions.some(({ type }) => type === 'ROLL') ?? false);
  const canMove = (piece: number) =>
    !isWaiting &&
    !isAnimating &&
    update?.view.roll !== null &&
    (update?.actions.some((action) => action.type === 'MOVE' && action.piece === piece) ?? false);

  function sendOnce(command: Command): void {
    if (isWaiting) return;
    isWaiting = true;
    shown = null;
    alert.textContent = '';
    send(command);
    paint();
  }

  function activate(id: string): void {
    if (id === 'die' && canRoll()) sendOnce({ type: 'ROLL' });
    else if (id.startsWith('piece-')) {
      const piece = Number(id.slice(6));
      if (canMove(piece)) sendOnce({ type: 'MOVE', piece });
    }
  }

  /** The target of an own piece with the current roll. */
  function targetOf(piece: number): { path: Cell[]; steps: Steps } | null {
    const current = update;
    const roll = current?.view.roll ?? null;
    if (!current || roll === null || !canMove(piece)) return null;
    const { view, playerId } = current;
    const steps = view.pieces[playerId]?.[piece] ?? YARD;
    const seat = getSeat(view.players, playerId);
    const path = pathOf(seat, steps, roll, piece);
    return { path, steps: steps === YARD ? 0 : steps + roll };
  }

  function describeStatus(current: Update): string {
    const { view, playerId } = current;
    if (current.result || view.activePlayer !== playerId) return describeTurn(current);
    if (isWaiting || isAnimating) return '';
    if (view.roll === null) {
      // The last roll is the own one only within the same turn: after a six, or a failed try.
      if (view.lastRoll?.playerId !== playerId) return 'Your turn. Roll the die.';
      return view.rollsLeft > 1
        ? `Roll again. ${String(view.rollsLeft)} tries left.`
        : 'Roll again.';
    }
    return `You rolled a ${String(view.roll)}. Move a marked piece.`;
  }

  function showDie(value: number | null): void {
    const texture = value === null ? null : assets.getTexture(`die-${String(value)}`);
    dieFace.visible = texture !== null;
    if (texture) {
      dieFace.texture = texture;
      dieFace.width = DIE;
      dieFace.height = DIE;
      dieFace.position.set(-DIE / 2, -DIE / 2);
    }
    diePips.clear();
    if (!texture) {
      diePips
        .roundRect(-DIE / 2, -DIE / 2, DIE, DIE, 8)
        .fill('#ffffff')
        .stroke({ width: 2, color: COLORS.line });
      for (const [px, py] of value === null ? [] : (PIPS[value] ?? [])) {
        diePips.circle(-DIE / 2 + px * DIE, -DIE / 2 + py * DIE, 4.5).fill(COLORS.mark);
      }
    }
    dieBlank.visible = value === null;
  }

  /** Puts a piece of a player in place, making it when it is new. */
  function pieceView(key: string, seat: number) {
    let view = pieces.get(key);
    if (!view) {
      const container = new Container();
      const ring = new Graphics();
      container.addChild(
        ring,
        new Graphics()
          .ellipse(0, CELL * 0.18, CELL * 0.26, CELL * 0.1)
          .fill({ color: '#000000', alpha: 0.2 })
          .circle(0, 0, CELL * 0.27)
          .fill(colorOf(seat))
          .stroke({ width: 3, color: '#ffffff' })
          .circle(-5, -6, CELL * 0.09)
          .fill({ color: '#ffffff', alpha: 0.55 }),
      );
      view = { container, ring, at: { x: 0, y: 0 } };
      pieces.set(key, view);
      pieceLayer.addChild(container);
    }
    return view;
  }

  function setAt(view: { container: Container; at: Point }, at: Point, lift = 0): void {
    view.at = at;
    view.container.position.set(at.x, at.y - lift);
  }

  /** Draws the pieces where the view has them, the die, the marks and the players. */
  function paint(): void {
    const current = update;
    if (!current || isStopped) return;
    const { view, playerId } = current;
    isTall = pixi.size.width < pixi.size.height;
    const width = isTall ? BOARD : BOARD + 24 + PANEL_WIDTH;
    const height = isTall ? TOP + BOARD + 20 + view.players.length * 46 + 10 : TOP + BOARD + 10;
    camera.update(
      {
        bounds: { x: 0, y: 0, width, height },
        insets: { top: 6, right: 6, bottom: 6, left: 6 },
        maxZoom: 1.6,
        resetKey: String(isTall),
      },
      pixi.size,
    );
    status.text = describeStatus(current);
    status.position.set(BOARD / 2, TOP / 2);

    showDie(rolling ?? view.roll ?? view.lastRoll?.value ?? null);
    dieRing.clear();
    if (canRoll())
      dieRing
        .roundRect(-DIE / 2 - 6, -DIE / 2 - 6, DIE + 12, DIE + 12, 12)
        .stroke({ width: 4, color: COLORS.mark });

    if (!isAnimating) {
      const keys = new Set<string>();
      for (const id of view.players) {
        const seat = getSeat(view.players, id);
        (view.pieces[id] ?? []).forEach((steps, piece) => {
          const key = `${id}:${String(piece)}`;
          keys.add(key);
          const piecesView = pieceView(key, seat);
          if (dragged === piece && id === playerId) return;
          setAt(piecesView, center(cellOf(seat, steps, piece)));
        });
      }
      for (const [key, value] of pieces) {
        if (keys.has(key)) continue;
        value.container.destroy({ children: true });
        pieces.delete(key);
      }
    }
    for (const [key, value] of pieces) {
      const [id, index] = key.split(':');
      const isMovable = id === playerId && canMove(Number(index));
      value.ring.clear();
      if (isMovable) value.ring.circle(0, 0, CELL * 0.36).stroke({ width: 4, color: COLORS.mark });
    }
    if (dragged !== null) {
      const view = pieces.get(`${playerId}:${String(dragged)}`);
      if (view) pieceLayer.addChild(view.container);
    }

    pathLayer.clear();
    const target = shown === null ? null : targetOf(shown);
    target?.path.forEach((cell, index) => {
      const { x, y } = center(cell);
      if (index === target.path.length - 1) {
        pathLayer.circle(x, y, CELL * 0.42).stroke({ width: 4, color: COLORS.path });
      } else {
        pathLayer.circle(x, y, 5).fill({ color: COLORS.path, alpha: 0.5 });
      }
    });

    for (const child of playerList.removeChildren()) child.destroy({ children: true });
    playerList.position.set(isTall ? 0 : BOARD + 24, isTall ? TOP + BOARD + 20 : TOP + 10);
    view.players.forEach((id, index) => {
      const seat = getSeat(view.players, id);
      const place = view.finished.indexOf(id);
      const isActive = view.activePlayer === id && !current.result;
      const row = new Container();
      row.position.set(0, index * 46);
      const box = new Graphics()
        .roundRect(0, 0, isTall ? BOARD : PANEL_WIDTH, 40, 10)
        .fill(isActive ? '#ffffff' : '#f4efe3');
      if (isActive) box.stroke({ width: 3, color: colorOf(seat) });
      const dot = new Graphics()
        .circle(22, 20, 10)
        .fill(colorOf(seat))
        .stroke({ width: 2, color: '#ffffff' });
      const name = new Text({
        text: `${isActive ? '▶ ' : ''}${nameOf(id)}${id === playerId ? ' (you)' : ''}`,
        style: { fill: COLORS.text, fontSize: 16, fontWeight: '700' },
      });
      name.position.set(42, 3);
      const info = new Text({
        text:
          place >= 0
            ? `${PLACES[place] ?? ''} place`
            : `${seatColors[seat]?.name.toLowerCase() ?? ''} · ${String((view.pieces[id] ?? []).filter(isInGoal).length)} of ${String(PIECES)} home`,
        style: { fill: COLORS.dim, fontSize: 13 },
      });
      info.position.set(42, 22);
      row.addChild(box, dot, name, info);
      playerList.addChild(row);
    });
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

  /** Tells the access layer what is on the board. */
  function describe(): void {
    const current = update;
    if (!current) return;
    const { view, playerId } = current;
    const shownValue = view.roll ?? view.lastRoll?.value ?? null;
    const square = (point: Point, size: number) =>
      toScreen({ x: point.x - size / 2, y: point.y - size / 2, width: size, height: size });
    const items: AccessItem[] = [
      {
        id: 'status',
        label: status.text,
        bounds: toScreen({ x: 0, y: 0, width: BOARD, height: TOP }),
      },
      {
        id: 'die',
        label: canRoll()
          ? 'Roll the die'
          : shownValue === null
            ? 'The die'
            : `The die shows ${String(shownValue)}${view.lastRoll ? `, rolled by ${nameOf(view.lastRoll.playerId)}` : ''}`,
        bounds: square(dieCenter, DIE + 8),
        isUsable: canRoll(),
      },
    ];
    for (const id of view.players) {
      const owned = view.pieces[id] ?? [];
      owned.forEach((steps, piece) => {
        const key = `${id}:${String(piece)}`;
        const at = pieces.get(key)?.at ?? { x: 0, y: 0 };
        const isOwn = id === playerId;
        const movable = isOwn && canMove(piece);
        items.push({
          id: isOwn ? `piece-${String(piece)}` : `other-${key}`,
          label: `${nameOf(id)}, piece ${String(piece + 1)}, ${describePlace(steps)}${movable ? `. Moves ${String(view.roll ?? 0)}` : ''}`,
          bounds: square(at, CELL * 0.8),
          isUsable: isOwn,
          ...(isOwn ? { isDisabled: !movable } : {}),
        });
      });
    }
    const target = shown === null ? null : targetOf(shown);
    const end = target?.path.at(-1);
    if (target && end) {
      items.push({
        id: 'target',
        label: `Target: ${describePlace(target.steps)}`,
        bounds: square(center(end), CELL * 0.8),
      });
    }
    view.players.forEach((id, index) => {
      const seat = getSeat(view.players, id);
      const position = view.finished.indexOf(id);
      items.push({
        id: `player-${id}`,
        label: `${nameOf(id)}${id === playerId ? ' (you)' : ''}, ${seatColors[seat]?.name.toLowerCase() ?? ''}${
          view.activePlayer === id && !current.result ? ', playing' : ''
        }: ${
          position >= 0
            ? `${PLACES[position] ?? ''} place`
            : `${String((view.pieces[id] ?? []).filter(isInGoal).length)} of ${String(PIECES)} home`
        }`,
        bounds: toScreen({
          x: playerList.x,
          y: playerList.y + index * 46,
          width: isTall ? BOARD : PANEL_WIDTH,
          height: 40,
        }),
      });
    });
    layer.update(items);
  }

  /** The own piece under a point of the world. */
  function ownPieceAt(point: Point): number | null {
    const current = update;
    if (!current) return null;
    for (const [key, value] of pieces) {
      const [id, index] = key.split(':');
      if (id !== current.playerId) continue;
      if (Math.hypot(point.x - value.at.x, point.y - value.at.y) <= CELL * 0.4)
        return Number(index);
    }
    return null;
  }

  const onDie = (point: Point) =>
    Math.abs(point.x - dieCenter.x) <= DIE / 2 + 6 &&
    Math.abs(point.y - dieCenter.y) <= DIE / 2 + 6;

  const stopPointer = connectPointer(pixi.canvas, {
    hover: (point) => {
      const at = point ? camera.toWorld(point) : null;
      const piece = at ? ownPieceAt(at) : null;
      const next = piece !== null && canMove(piece) ? piece : null;
      pixi.canvas.style.cursor =
        next !== null || (at !== null && onDie(at) && canRoll()) ? 'pointer' : 'default';
      if (next !== shown && dragged === null) {
        shown = next;
        paint();
      }
    },
    press: (point) => {
      const piece = ownPieceAt(camera.toWorld(point));
      if (piece === null || !canMove(piece)) return 'pan';
      dragged = piece;
      shown = piece;
      return 'drag';
    },
    click: (point) => {
      dragged = null;
      const at = camera.toWorld(point);
      if (onDie(at)) {
        activate('die');
        return;
      }
      const piece = ownPieceAt(at);
      if (piece !== null) activate(`piece-${String(piece)}`);
      else paint();
    },
    drag: (point) => {
      const current = update;
      if (dragged === null || !current) return;
      const view = pieces.get(`${current.playerId}:${String(dragged)}`);
      if (!view) return;
      const at = camera.toWorld(point);
      pieceLayer.addChild(view.container);
      view.container.position.set(at.x, at.y);
      pixi.redraw();
    },
    drop: (point) => {
      const piece = dragged;
      dragged = null;
      const end = piece === null ? undefined : targetOf(piece)?.path.at(-1);
      const at = camera.toWorld(point);
      if (piece !== null && end) {
        const target = center(end);
        // The piece goes to its target when it is let go near it.
        if (Math.hypot(at.x - target.x, at.y - target.y) <= CELL) {
          activate(`piece-${String(piece)}`);
          return;
        }
      }
      shown = null;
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
    const piece = id?.startsWith('piece-') ? Number(id.slice(6)) : null;
    const next = piece !== null && canMove(piece) ? piece : null;
    if (next === shown) return;
    shown = next;
    paint();
  });
  layer.element.addEventListener('focusout', () => {
    // A drag takes the focus away, but the target stays in sight until the drop.
    if (shown === null || dragged !== null) return;
    shown = null;
    paint();
  });

  /** Moves a piece along cells, hopping from one to the next. */
  async function hop(
    view: { container: Container; at: Point },
    cells: readonly Point[],
    step: number,
  ) {
    for (const to of cells) {
      if (stopped()) return;
      const from = view.at;
      await tween({
        duration: step,
        signal: abort.signal,
        onUpdate: (progress) => {
          const point = { x: mix(from.x, to.x, progress), y: mix(from.y, to.y, progress) };
          setAt(view, point, Math.sin(Math.PI * progress) * 14);
          pixi.redraw();
        },
      });
      setAt(view, to);
      if (!stopped()) sound.land();
    }
  }

  /** Plays the events from the old view: the die rolls, pieces hop, and captured pieces slide home. */
  async function animate(before: View, events: readonly Event[], speed: number): Promise<void> {
    const players = before.players;
    for (const event of events) {
      if (stopped()) return;
      if (event.type === 'DIE_ROLLED') {
        const start = performance.now();
        await tween({
          duration: ROLL / speed,
          signal: abort.signal,
          onUpdate: (progress) => {
            rolling =
              progress >= 1 ? event.value : 1 + (Math.floor((performance.now() - start) / 60) % 6);
            showDie(rolling);
            die.rotation = (1 - progress) * Math.PI * 2;
            pixi.redraw();
          },
        });
        die.rotation = 0;
      } else if (event.type === 'PIECE_MOVED') {
        const view = pieces.get(`${event.playerId}:${String(event.piece)}`);
        if (!view) continue;
        const seat = getSeat(players, event.playerId);
        const path = pathOf(seat, event.from, event.to - event.from, event.piece).map(center);
        pieceLayer.addChild(view.container);
        await hop(view, path, (event.from === YARD ? SLIDE : HOP) / speed);
      } else if (event.type === 'PIECE_CAPTURED') {
        const view = pieces.get(`${event.playerId}:${String(event.piece)}`);
        if (!view) continue;
        const from = view.at;
        const to = center(yardCell(getSeat(players, event.playerId), event.piece));
        sound.capture();
        await tween({
          duration: SLIDE / speed,
          signal: abort.signal,
          onUpdate: (progress) => {
            setAt(view, { x: mix(from.x, to.x, progress), y: mix(from.y, to.y, progress) });
            pixi.redraw();
          },
        });
      }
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
      update = message;
      takeColors(message);
      isWaiting = false;
      dragged = null;
      shown = null;
      alert.textContent = '';
      const said = message.events.map((event) => describeEvent(event, nameOf));
      if (message.result) said.push(describeTurn(message));
      if (said.length > 0) announcer.textContent = said.join('. ');
      const speed = Math.max(host.getAnimationSpeed(), 0.1);
      // After a jump, as in a replay, nothing moves: the board is simply as it is.
      if (previous && message.events.length > 0 && ROLL / speed >= 4 && !prefersReducedMotion()) {
        isAnimating = true;
        try {
          paint();
          await animate(previous, message.events, speed);
        } finally {
          isAnimating = false;
          rolling = null;
        }
      } else if (previous && message.events.some(({ type }) => type === 'PIECE_MOVED')) {
        sound.land();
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
      pixi.stop();
      assets.destroy();
      root.remove();
    },
  };
}
