import {
  Camera,
  connectPointer,
  createAccessLayer,
  prefersReducedMotion,
  startPixi,
  tween,
  type CameraFrame,
  type Point,
  type Rectangle,
} from '@boardgame-studio/renderer-kit-pixi';
import { Container, Graphics, Text } from 'pixi.js';
import type { Command, MarkPlaced, View } from 'tic-tac-toe/rules';
import type { BrowserHost, HostMessage, RendererUpdate } from '@boardgame-studio/renderer-protocol';

type PlayerId = string;
type Update = RendererUpdate<View, Command, MarkPlaced>;

/** The first player uses X, and the second uses O. */
const MARKS = ['X', 'O'] as const;
const SIZE = 3;
/** The world in the renderer's own units: the status, the board, and the players below. */
const CELL = 100;
const BOARD = { x: 10, y: 64, size: CELL * SIZE };
const FRAME: CameraFrame = {
  bounds: { x: 0, y: 0, width: BOARD.size + 20, height: 450 },
  insets: { top: 8, right: 8, bottom: 8, left: 8 },
  maxZoom: 1,
};
/** How long a mark and the winning line take to draw, at the normal speed. */
const DURATION = 300;
const COLORS = {
  background: '#1f2933',
  grid: '#9aa5b1',
  X: '#7fc4e8',
  O: '#f7c948',
  text: '#f5f7fa',
  dim: '#9aa5b1',
  alert: '#ff9b8a',
  focus: '#f5f7fa',
  win: '#f5f7fa',
} as const;
/** Hidden from the eye, but read by screen readers. */
const HIDDEN =
  'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap';

export interface Board {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, MarkPlaced>) => Promise<number | null>;
  readonly stop: () => void;
}

const markOf = (view: View, playerId: PlayerId) => MARKS[view.players.indexOf(playerId)] ?? 'X';
const placeOf = (cell: number) =>
  `row ${String(Math.floor(cell / SIZE) + 1)}, column ${String((cell % SIZE) + 1)}`;
const cellRect = (cell: number): Rectangle => ({
  x: BOARD.x + (cell % SIZE) * CELL,
  y: BOARD.y + Math.floor(cell / SIZE) * CELL,
  width: CELL,
  height: CELL,
});
const centerOf = (cell: number): Point => {
  const { x, y } = cellRect(cell);
  return { x: x + CELL / 2, y: y + CELL / 2 };
};

/** The status line: whose turn it is, with the mark, or how the match ended. */
export function describeStatus(update: Update): string {
  const name = (id: PlayerId) => update.names[id] ?? id;
  if (update.result) {
    const [winner] = update.result.winners;
    if (winner === undefined) return 'A draw.';
    return winner === update.playerId ? 'You win!' : `${name(winner)} wins.`;
  }
  const [active] = update.activePlayers;
  if (active === undefined) return '';
  const mark = markOf(update.view, active);
  return active === update.playerId
    ? `Your turn. You play ${mark}.`
    : `${name(active)} plays ${mark}.`;
}

/** Draws a mark in a cell. `progress` grows the stroke from nothing to the whole mark. */
function drawMark(
  graphics: Graphics,
  mark: 'X' | 'O',
  cell: number,
  progress: number,
  alpha = 1,
): void {
  const { x, y } = centerOf(cell);
  const reach = CELL * 0.3;
  const stroke = { width: 10, color: COLORS[mark], alpha, cap: 'round' as const };
  if (progress <= 0) return;
  if (mark === 'O') {
    const start = -Math.PI / 2;
    // The arc starts a path of its own, so that it does not join the mark before it.
    graphics
      .moveTo(x, y - reach)
      .arc(x, y, reach, start, start + Math.PI * 2 * progress)
      .stroke(stroke);
    return;
  }
  const first = Math.min(progress * 2, 1);
  graphics
    .moveTo(x - reach, y - reach)
    .lineTo(x - reach + 2 * reach * first, y - reach + 2 * reach * first)
    .stroke(stroke);
  const second = Math.max(progress * 2 - 1, 0);
  if (second > 0) {
    graphics
      .moveTo(x + reach, y - reach)
      .lineTo(x + reach - 2 * reach * second, y - reach + 2 * reach * second)
      .stroke(stroke);
  }
}

/**
 * The board of one player, drawn with Pixi: the status, the grid with the marks, and the players.
 * A click places a mark. The kit's access layer puts a button over each cell, so that the keys and
 * screen readers can play too; the arrow keys move between the cells.
 */
export async function createBoard(
  host: BrowserHost,
  send: (command: Command) => void,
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

  const camera = new Camera();
  const world = new Container();
  const grid = new Graphics();
  const marks = new Graphics();
  const overlay = new Graphics();
  const status = new Text({
    text: '',
    style: { fill: COLORS.text, fontSize: 22, fontWeight: '700' },
  });
  const players = new Text({
    text: '',
    style: { fill: COLORS.dim, fontSize: 17, align: 'center' },
  });
  const warning = new Text({ text: '', style: { fill: COLORS.alert, fontSize: 16 } });
  for (const text of [status, players, warning]) text.anchor.set(0.5, 0.5);
  status.position.set(FRAME.bounds.width / 2, 28);
  players.position.set(FRAME.bounds.width / 2, BOARD.y + BOARD.size + 36);
  warning.position.set(FRAME.bounds.width / 2, BOARD.y + BOARD.size + 72);
  world.addChild(grid, marks, overlay, status, players, warning);

  const pixi = await startPixi(root, {
    background: COLORS.background,
    onResize: () => {
      layout();
    },
  });
  pixi.stage.addChild(world);
  const layer = createAccessLayer({
    label: 'Board',
    onActivate: (id) => {
      choose(Number(id.replace('cell-', '')));
    },
  });
  root.append(layer.element, alert, announcer);

  let update: Update | null = null;
  /** The cell that the player chose, until the core answers. */
  let pending: number | null = null;
  let hovered: number | null = null;
  let focused: number | null = null;
  /** How far each mark is drawn, from 0 to 1, and how far the winning line is. */
  const drawn = new Map<number, number>();
  let lineDrawn = 0;
  const abort = new AbortController();

  const isLegal = (cell: number) =>
    pending === null && (update?.actions.some((action) => action.cell === cell) ?? false);

  function choose(cell: number): void {
    if (!update || !isLegal(cell)) return;
    const command = update.actions.find((action) => action.cell === cell);
    if (!command) return;
    pending = cell;
    alert.textContent = '';
    warning.text = '';
    paint();
    send(command);
  }

  function cellAt(point: Point): number | null {
    const { x, y } = camera.toWorld(point);
    const column = Math.floor((x - BOARD.x) / CELL);
    const row = Math.floor((y - BOARD.y) / CELL);
    if (column < 0 || column >= SIZE || row < 0 || row >= SIZE) return null;
    return row * SIZE + column;
  }

  const stopPointer = connectPointer(pixi.canvas, {
    hover: (point) => {
      const cell = point ? cellAt(point) : null;
      if (cell === hovered) return;
      hovered = cell;
      pixi.canvas.style.cursor = cell !== null && isLegal(cell) ? 'pointer' : 'default';
      paint();
    },
    press: () => 'nothing',
    click: (point) => {
      const cell = cellAt(point);
      if (cell !== null) choose(cell);
    },
    drag: () => undefined,
    drop: () => undefined,
    cancel: () => undefined,
    panBy: () => undefined,
    zoomBy: () => undefined,
    canMove: () => false,
  });

  // The arrow keys move the focus between the cells, as in a grid.
  layer.element.addEventListener('keydown', (event) => {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -SIZE,
      ArrowDown: SIZE,
    };
    const step = steps[event.key];
    if (step === undefined || focused === null) return;
    const to = focused + step;
    const stays = Math.abs(step) === SIZE || Math.floor(to / SIZE) === Math.floor(focused / SIZE);
    if (to < 0 || to >= SIZE * SIZE || !stays) return;
    event.preventDefault();
    layer.element.querySelector<HTMLElement>(`[data-id="cell-${String(to)}"]`)?.focus();
  });
  layer.element.addEventListener('focusin', (event) => {
    const id = event.target instanceof HTMLElement ? event.target.dataset.id : undefined;
    focused = id?.startsWith('cell-') ? Number(id.slice(5)) : null;
    paint();
  });
  layer.element.addEventListener('focusout', () => {
    focused = null;
    paint();
  });

  /** Places the world on the screen, and the buttons over the cells. */
  function layout(): void {
    camera.update(FRAME, pixi.size);
    const { x, y, scale } = camera.view;
    world.position.set(x, y);
    world.scale.set(scale);
    // Texts stay sharp at any scale.
    for (const text of [status, players, warning])
      text.resolution = window.devicePixelRatio * scale;
    describe();
    pixi.redraw();
  }

  /** Tells the access layer what is on the board, and where. */
  function describe(): void {
    const current = update;
    if (!current) return;
    const toScreen = ({ x, y, width, height }: Rectangle): Rectangle => {
      const corner = camera.toScreen({ x, y });
      const scale = camera.view.scale;
      return { ...corner, width: width * scale, height: height * scale };
    };
    layer.update([
      {
        id: 'status',
        label: status.text,
        bounds: toScreen({ x: 0, y: 0, width: FRAME.bounds.width, height: BOARD.y }),
      },
      ...Array.from({ length: SIZE * SIZE }, (_item, cell) => {
        const owner = current.view.board[cell] ?? null;
        const content =
          owner !== null
            ? `${markOf(current.view, owner)} of ${current.names[owner] ?? owner}`
            : 'empty';
        return {
          id: `cell-${String(cell)}`,
          label: `${placeOf(cell)}, ${content}`,
          bounds: toScreen(cellRect(cell)),
          isUsable: true,
          isDisabled: !isLegal(cell),
        };
      }),
      {
        id: 'players',
        label: players.text.replaceAll('\n', ', '),
        bounds: toScreen({ x: 0, y: BOARD.y + BOARD.size, width: FRAME.bounds.width, height: 60 }),
      },
    ]);
  }

  /** Draws the board as it is now. */
  function paint(): void {
    const current = update;
    if (!current) return;
    const { view } = current;
    grid.clear();
    for (let line = 1; line < SIZE; line++) {
      const at = line * CELL;
      grid
        .moveTo(BOARD.x + at, BOARD.y + 8)
        .lineTo(BOARD.x + at, BOARD.y + BOARD.size - 8)
        .moveTo(BOARD.x + 8, BOARD.y + at)
        .lineTo(BOARD.x + BOARD.size - 8, BOARD.y + at);
    }
    grid.stroke({ width: 4, color: COLORS.grid, cap: 'round' });

    marks.clear();
    const own = markOf(view, current.playerId);
    view.board.forEach((owner, cell) => {
      if (owner !== null) drawMark(marks, markOf(view, owner), cell, drawn.get(cell) ?? 1);
      else if (pending === cell) drawMark(marks, own, cell, 1, 0.6);
      else if ((hovered === cell || focused === cell) && isLegal(cell))
        drawMark(marks, own, cell, 1, 0.25);
    });

    overlay.clear();
    if (focused !== null) {
      const { x, y } = cellRect(focused);
      overlay
        .roundRect(x + 4, y + 4, CELL - 8, CELL - 8, 10)
        .stroke({ width: 3, color: COLORS.focus });
    }
    const line = view.winningLine;
    const [first, last] = [line?.[0], line?.at(-1)];
    if (first !== undefined && last !== undefined && lineDrawn > 0) {
      const from = centerOf(first);
      const to = centerOf(last);
      // The line reaches a little past the outer marks.
      const dx = (to.x - from.x) * 0.15;
      const dy = (to.y - from.y) * 0.15;
      const start = { x: from.x - dx, y: from.y - dy };
      const end = { x: to.x + dx, y: to.y + dy };
      overlay
        .moveTo(start.x, start.y)
        .lineTo(start.x + (end.x - start.x) * lineDrawn, start.y + (end.y - start.y) * lineDrawn)
        .stroke({ width: 8, color: COLORS.win, alpha: 0.9, cap: 'round' });
    }

    status.text = describeStatus(current);
    players.text = view.players
      .map((id) => {
        const active = current.activePlayers.includes(id) ? '▶ ' : '';
        const won = current.result?.winners.includes(id) ? ' ★' : '';
        return `${active}${markOf(view, id)} ${current.names[id] ?? id}${id === current.playerId ? ' (you)' : ''}${won}`;
      })
      .join('    ');
    describe();
    pixi.redraw();
  }

  return {
    async receive(message) {
      if (message.type === 'refused') {
        pending = null;
        alert.textContent = message.refusal.message;
        warning.text = message.refusal.message;
        paint();
        return null;
      }
      const previous = update?.view ?? null;
      update = message;
      pending = null;
      alert.textContent = '';
      warning.text = '';
      const speed = Math.max(host.getAnimationSpeed(), 0.1);
      const duration = prefersReducedMotion() ? 0 : DURATION / speed;
      // After a jump, as in a replay, nothing grows: the board is simply as it is.
      const isLive = previous !== null && message.events.length > 0;
      const added = message.view.board.flatMap((owner, cell) =>
        owner !== null && previous?.board[cell] === null ? [cell] : [],
      );
      const hasNewLine = message.view.winningLine !== null && previous?.winningLine === null;
      drawn.clear();
      lineDrawn = message.view.winningLine && !(isLive && hasNewLine) ? 1 : 0;
      if (isLive) for (const cell of added) drawn.set(cell, 0);
      const said = message.events.map(
        ({ playerId, cell }) =>
          `${message.names[playerId] ?? playerId} placed ${markOf(message.view, playerId)} in ${placeOf(cell)}`,
      );
      if (message.result) said.push(describeStatus(message));
      if (said.length > 0) announcer.textContent = said.join('. ');
      layout();
      paint();
      if (isLive) {
        await Promise.all(
          added.map((cell) =>
            tween({
              duration,
              signal: abort.signal,
              onUpdate: (progress) => {
                drawn.set(cell, progress);
                paint();
              },
            }),
          ),
        );
        if (hasNewLine) {
          await tween({
            duration,
            signal: abort.signal,
            onUpdate: (progress) => {
              lineDrawn = progress;
              paint();
            },
          });
        }
      }
      pixi.draw();
      return message.revision;
    },
    stop() {
      abort.abort();
      stopPointer();
      layer.stop();
      pixi.stop();
      root.remove();
    },
  };
}
