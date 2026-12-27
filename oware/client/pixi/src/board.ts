import {
  Camera,
  connectPointer,
  createAccessLayer,
  describeTurn,
  mix,
  prefersReducedMotion,
  startPixi,
  tween,
  type AccessItem,
  type Point,
  type Rectangle,
} from '@boardgame-studio/renderer-kit-pixi';
import { getHousesOf, HOUSES_PER_PLAYER, type Command, type Event, type View } from 'oware/rules';
import type { GameSound } from 'oware-shared';
import type { BrowserHost, HostMessage, RendererUpdate } from '@boardgame-studio/renderer-protocol';
import { Container, Graphics, Text } from 'pixi.js';

type PlayerId = string;
type Update = RendererUpdate<View, Command, Event>;

/** How long one seed takes to move to the next house, at the normal speed. */
const STEP = 160;
const HOUSES = 2 * HOUSES_PER_PLAYER;
/** All seeds of the game. They only move: from house to house, and to the stores. */
const SEEDS = 4 * HOUSES;
/** A house shows its number from this many seeds, when they are hard to count. */
const MANY = 10;
/** Where seeds lie: the twelve houses, then the stores of the first and the second player. */
const PLACES = HOUSES + 2;

const PIT = 96;
const RADIUS = 40;
const SEED = 8.5;
const PAD = 16;
const STORE = 92;

const COLORS = {
  background: '#2b3a32',
  text: '#f4efe6',
  dim: '#c9bfae',
  wood: '#9a6a3a',
  woodLight: '#b98652',
  pit: '#5e3d1e',
  legal: '#f7c948',
  pending: '#7fd18b',
  winner: '#f7c948',
} as const;
const STONES = [0xe8e1d4, 0xcfc4b0, 0xa9b3ad, 0xd8c7a8, 0xbcae9a, 0x93a3a8];

export interface Board {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

const plural = (count: number, word: string) => `${String(count)} ${word}${count === 1 ? '' : 's'}`;

/** What happened, in words, for the announcements. */
function describeEvent(event: Event, name: (id: PlayerId) => string, players: readonly PlayerId[]) {
  switch (event.type) {
    case 'SEEDS_SOWN': {
      const number = (event.house % HOUSES_PER_PLAYER) + 1;
      return `${name(event.playerId)} sowed ${plural(event.path.length, 'seed')} from house ${String(number)}`;
    }
    case 'SEEDS_CAPTURED':
      return `${name(event.playerId)} captured ${plural(event.count, 'seed')}`;
    case 'SEEDS_COLLECTED': {
      const why =
        event.reason === 'REPETITION'
          ? 'The same position came back too often'
          : 'No move could feed the opponent';
      const counts = players.map((id) => `${name(id)} ${String(event.counts[id] ?? 0)}`);
      return `${why}, so each player took the seeds in their own houses: ${counts.join(', ')}`;
    }
  }
}

/** Where the board and its parts lie in the world, for a wide or a tall screen. */
interface Geometry {
  readonly width: number;
  readonly height: number;
  readonly board: Rectangle;
  /** The middle of each house by its column on the screen, in the far and the near row. */
  readonly far: readonly Point[];
  readonly near: readonly Point[];
  readonly farStore: Rectangle;
  readonly nearStore: Rectangle;
  readonly farName: Point;
  readonly nearName: Point;
}

function geometry(isTall: boolean): Geometry {
  const row = (y: number, x0: number) =>
    Array.from({ length: HOUSES_PER_PLAYER }, (_, column) => ({
      x: x0 + PIT * column + PIT / 2,
      y,
    }));
  if (isTall) {
    // The stores lie above and below the rows, so that the board stays narrow.
    const width = 2 * PAD + HOUSES_PER_PLAYER * PIT;
    const board = { x: 0, y: 84, width, height: 2 * PAD + 2 * STORE + 2 * PIT + 16 };
    const farStore = { x: PAD, y: board.y + PAD, width: width - 2 * PAD, height: STORE };
    const rows = farStore.y + STORE + 8;
    const nearStore = { x: PAD, y: rows + 2 * PIT + 8, width: width - 2 * PAD, height: STORE };
    return {
      width,
      height: board.y + board.height + 44,
      board,
      far: row(rows + PIT / 2, PAD),
      near: row(rows + PIT * 1.5, PAD),
      farStore,
      nearStore,
      farName: { x: width / 2, y: board.y - 14 },
      nearName: { x: width / 2, y: board.y + board.height + 18 },
    };
  }
  const width = 2 * PAD + 2 * STORE + 2 * 8 + HOUSES_PER_PLAYER * PIT;
  const board = { x: 0, y: 84, width, height: 2 * PAD + 2 * PIT };
  const x0 = PAD + STORE + 8;
  const store = (x: number) => ({ x, y: board.y + PAD, width: STORE, height: 2 * PIT });
  return {
    width,
    height: board.y + board.height + 44,
    board,
    far: row(board.y + PAD + PIT / 2, x0),
    near: row(board.y + PAD + PIT * 1.5, x0),
    farStore: store(PAD),
    nearStore: store(width - PAD - STORE),
    farName: { x: width / 2, y: board.y - 14 },
    nearName: { x: width / 2, y: board.y + board.height + 18 },
  };
}

/** The place of a seed in a house: a spiral, so that the seeds fill the middle first. */
function houseSlot(center: Point, index: number): Point {
  const ring = index % 12;
  const radius = (RADIUS - SEED - 2) * Math.sqrt((ring + 0.5) / 12);
  const angle = ring * 2.4 + Math.floor(index / 12) * 0.9;
  return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
}

/** The place of a seed in a store: rows of seeds, from the top. */
function storeSlot(store: Rectangle, index: number): Point {
  const gap = 2 * SEED + 3;
  const columns = Math.max(Math.floor((store.width - 12) / gap), 1);
  const rows = Math.max(Math.floor((store.height - 30) / gap), 1);
  const slot = index % (columns * rows);
  const shift = Math.floor(index / (columns * rows)) * 4;
  return {
    x: store.x + 6 + SEED + (slot % columns) * gap + shift,
    y: store.y + 26 + SEED + Math.floor(slot / columns) * gap + shift,
  };
}

/** The board of one player, drawn with Pixi: the two rows of houses with their seeds, and the stores. */
export async function createBoard(
  host: BrowserHost,
  send: (command: Command) => void,
  sound: Pick<GameSound, 'land' | 'capture'>,
): Promise<Board> {
  const root = document.createElement('div');
  root.style.cssText = 'position: relative; width: 100%; height: 100%; overflow: hidden';
  const hidden =
    'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap';
  const alert = document.createElement('p');
  alert.setAttribute('role', 'alert');
  alert.style.cssText = hidden;
  const announcer = document.createElement('p');
  announcer.setAttribute('aria-live', 'polite');
  announcer.style.cssText = hidden;
  host.element.append(root);

  const camera = new Camera();
  const world = new Container();
  const wood = new Graphics();
  const marks = new Graphics();
  const seedLayer = new Container();
  const textStyle = { fill: COLORS.text, fontWeight: '700', align: 'center' } as const;
  const status = new Text({ text: '', style: { ...textStyle, fontSize: 24 } });
  const farName = new Text({ text: '', style: { ...textStyle, fontSize: 17 } });
  const nearName = new Text({ text: '', style: { ...textStyle, fontSize: 17 } });
  const counts = Array.from(
    { length: PLACES },
    () => new Text({ text: '', style: { fill: COLORS.text, fontSize: 15, fontWeight: '800' } }),
  );
  for (const text of [status, farName, nearName, ...counts]) text.anchor.set(0.5);
  const texts = new Container();
  texts.addChild(status, farName, nearName, ...counts);
  world.addChild(wood, marks, seedLayer, texts);

  // Every seed is a stone of its own, so that a seed can travel from house to house.
  const seeds = Array.from({ length: SEEDS }, (_, index) => {
    const stone = new Graphics()
      .circle(0, 0, SEED)
      .fill(STONES[index % STONES.length] ?? 0xffffff)
      .stroke({ width: 1, color: 0x3b2a18, alpha: 0.5 })
      .circle(-2.5, -3, 2.6)
      .fill({ color: 0xffffff, alpha: 0.55 });
    seedLayer.addChild(stone);
    return stone;
  });
  /** The seeds in each place, by their number. */
  const places: number[][] = Array.from({ length: PLACES }, () => []);
  places[0] = seeds.map((_, index) => index);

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
      if (id.startsWith('house-')) choose(Number(id.slice(6)));
    },
  });
  root.append(layer.element, alert, announcer);

  let update: Update | null = null;
  let pending: number | null = null;
  let hovered: number | null = null;
  let focused: number | null = null;
  /** The house whose seeds the player holds in a drag. */
  let held: { house: number; at: Point } | null = null;
  let isAnimating = false;
  let isStopped = false;
  /** A function, because the animation reads it again after each wait. */
  const stopped = () => isStopped;
  let shape = geometry(false);
  const abort = new AbortController();

  const nameOf = (id: PlayerId) => update?.names[id] ?? id;
  const isLegal = (house: number) =>
    pending === null &&
    !isAnimating &&
    (update?.actions.some((action) => action.house === house) ?? false);

  /** The player who looks sits near. A watcher sees the first player there. */
  function seats(view: View): { readonly near: PlayerId; readonly far: PlayerId } {
    const [first = '', second = ''] = view.players;
    const near = update && view.players.includes(update.playerId) ? update.playerId : first;
    return { near, far: near === first ? second : first };
  }

  /** The middle of each house on the screen. The near row goes from left to right, the far row back. */
  function centers(view: View): Map<number, Point> {
    const { near, far } = seats(view);
    const result = new Map<number, Point>();
    getHousesOf(view.players, near).forEach((house, column) => {
      const point = shape.near[column];
      if (point) result.set(house, point);
    });
    [...getHousesOf(view.players, far)].reverse().forEach((house, column) => {
      const point = shape.far[column];
      if (point) result.set(house, point);
    });
    return result;
  }

  const storeOf = (view: View, id: PlayerId) => HOUSES + Math.max(view.players.indexOf(id), 0);
  const storeRect = (view: View, place: number) =>
    view.players[place - HOUSES] === seats(view).near ? shape.nearStore : shape.farStore;

  /** Where the seed in this slot of a place lies. */
  function slotOf(view: View, place: number, index: number): Point {
    if (place >= HOUSES) return storeSlot(storeRect(view, place), index);
    return houseSlot(centers(view).get(place) ?? { x: 0, y: 0 }, index);
  }

  /** Moves seeds between places until each holds as many as the view says. */
  function reconcile(view: View): void {
    const wanted = [
      ...view.houses,
      ...[0, 1].map((index) => view.captured[view.players[index] ?? ''] ?? 0),
    ];
    const loose: number[] = [];
    places.forEach((list, place) => {
      while (list.length > (wanted[place] ?? 0)) loose.push(list.pop() ?? 0);
    });
    places.forEach((list, place) => {
      while (list.length < (wanted[place] ?? 0) && loose.length > 0) list.push(loose.pop() ?? 0);
    });
  }

  /** Puts every seed in its slot, except those in the hand of the player. */
  function placeSeeds(view: View): void {
    places.forEach((list, place) => {
      list.forEach((seed, index) => {
        const stone = seeds[seed];
        if (!stone) return;
        if (held?.house === place) {
          const point = houseSlot(held.at, index);
          stone.position.set(mix(held.at.x, point.x, 0.6), mix(held.at.y, point.y, 0.6) - 6);
        } else {
          const { x, y } = slotOf(view, place, index);
          stone.position.set(x, y);
        }
      });
    });
  }

  function choose(house: number): void {
    const current = update;
    if (!current || !isLegal(house)) return;
    const command = current.actions.find((action) => action.house === house);
    if (!command) return;
    pending = house;
    alert.textContent = '';
    send(command);
    paint();
  }

  /** The house under a point of the world, if any. */
  function houseAt(point: Point): number | null {
    if (!update) return null;
    for (const [house, center] of centers(update.view)) {
      if (Math.hypot(point.x - center.x, point.y - center.y) <= PIT / 2 - 2) return house;
    }
    return null;
  }

  const stopPointer = connectPointer(pixi.canvas, {
    hover: (point) => {
      const house = point ? houseAt(camera.toWorld(point)) : null;
      const next = house !== null && isLegal(house) ? house : null;
      pixi.canvas.style.cursor = next === null ? 'default' : 'pointer';
      if (next === hovered) return;
      hovered = next;
      paint();
    },
    press: (point) => {
      const house = houseAt(camera.toWorld(point));
      if (house === null || !isLegal(house)) return 'pan';
      held = { house, at: camera.toWorld(point) };
      return 'drag';
    },
    click: (point) => {
      held = null;
      const house = houseAt(camera.toWorld(point));
      if (house !== null) choose(house);
      else paint();
    },
    drag: (point) => {
      if (!held || !update) return;
      held.at = camera.toWorld(point);
      placeSeeds(update.view);
      pixi.redraw();
    },
    drop: () => {
      // The seeds are sown from where they were picked up, wherever they are let go.
      const house = held?.house ?? null;
      held = null;
      if (house !== null) choose(house);
      else paint();
    },
    cancel: () => {
      held = null;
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

  /** The arrow keys move along the houses, as they lie on the screen. */
  layer.element.addEventListener('keydown', (event) => {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
    const step = steps[event.key];
    if (step === undefined || focused === null || !update) return;
    const { near, far } = seats(update.view);
    const rows = [
      getHousesOf(update.view.players, near),
      [...getHousesOf(update.view.players, far)].reverse(),
    ];
    const row = rows.find((houses) => houses.includes(focused ?? -1)) ?? [];
    const next = row[row.indexOf(focused) + step];
    if (next === undefined) return;
    event.preventDefault();
    layer.element.querySelector<HTMLElement>(`[data-id="house-${String(next)}"]`)?.focus();
  });
  layer.element.addEventListener('focusin', (event) => {
    const id = event.target instanceof HTMLElement ? event.target.dataset.id : undefined;
    focused = id?.startsWith('house-') ? Number(id.slice(6)) : null;
    paint();
  });
  layer.element.addEventListener('focusout', () => {
    focused = null;
    paint();
  });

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
    for (const text of texts.children) {
      if (text instanceof Text) text.resolution = window.devicePixelRatio * scale;
    }
    describe();
    pixi.redraw();
  }

  /** Tells the access layer what is on the board: the far side first, as it is read. */
  function describe(): void {
    const current = update;
    if (!current) return;
    const { view } = current;
    const { near, far } = seats(view);
    const where = centers(view);
    const house = (id: number): AccessItem => {
      const center = where.get(id) ?? { x: 0, y: 0 };
      const owner = getHousesOf(view.players, near).includes(id) ? near : far;
      const number = (id % HOUSES_PER_PLAYER) + 1;
      const whose = owner === current.playerId ? 'Your house' : `House of ${nameOf(owner)},`;
      return {
        id: `house-${String(id)}`,
        label: `${whose} ${String(number)}, ${plural(places[id]?.length ?? 0, 'seed')}`,
        bounds: toScreen({ x: center.x - PIT / 2, y: center.y - PIT / 2, width: PIT, height: PIT }),
        isUsable: true,
        isDisabled: !isLegal(id),
      };
    };
    const store = (id: PlayerId, rect: Rectangle): AccessItem => ({
      id: `store-${id}`,
      label: `${id === current.playerId ? 'Your store' : `Store of ${nameOf(id)}`}: ${plural(
        places[storeOf(view, id)]?.length ?? 0,
        'seed',
      )}`,
      bounds: toScreen(rect),
    });
    layer.update([
      {
        id: 'status',
        label: status.text,
        bounds: toScreen({ x: 0, y: 0, width: shape.width, height: 48 }),
      },
      store(far, shape.farStore),
      ...[...getHousesOf(view.players, far)].reverse().map(house),
      ...getHousesOf(view.players, near).map(house),
      store(near, shape.nearStore),
    ]);
  }

  /** Draws the board, the marks of the houses and the texts, and puts the seeds in their places. */
  function paint(): void {
    const current = update;
    if (!current || isStopped) return;
    const { view } = current;
    const isTall = pixi.size.width < pixi.size.height * 0.9;
    shape = geometry(isTall);
    camera.update(
      {
        bounds: { x: 0, y: 0, width: shape.width, height: shape.height },
        insets: { top: 8, right: 8, bottom: 8, left: 8 },
        maxZoom: 1.6,
        resetKey: String(isTall),
      },
      pixi.size,
    );
    const where = centers(view);
    const { near, far } = seats(view);

    const { board } = shape;
    wood.clear();
    wood.roundRect(board.x, board.y, board.width, board.height, 28).fill(COLORS.wood);
    wood
      .roundRect(board.x + 6, board.y + 6, board.width - 12, board.height / 2 - 6, 24)
      .fill({ color: COLORS.woodLight, alpha: 0.35 });
    for (const rect of [shape.farStore, shape.nearStore]) {
      wood.roundRect(rect.x, rect.y, rect.width, rect.height, 30).fill(COLORS.pit);
    }
    for (const center of where.values()) wood.circle(center.x, center.y, RADIUS).fill(COLORS.pit);

    marks.clear();
    for (const [house, center] of where) {
      if (pending === house) {
        marks.circle(center.x, center.y, RADIUS + 4).stroke({ width: 4, color: COLORS.pending });
      } else if (isLegal(house)) {
        const isNear = hovered === house || focused === house;
        marks
          .circle(center.x, center.y, RADIUS + 4)
          .stroke({ width: isNear ? 5 : 2.5, color: COLORS.legal, alpha: isNear ? 1 : 0.75 });
      }
    }
    for (const [id, rect] of [
      [near, shape.nearStore],
      [far, shape.farStore],
    ] as const) {
      if (current.result?.winners.includes(id)) {
        marks
          .roundRect(rect.x - 4, rect.y - 4, rect.width + 8, rect.height + 8, 34)
          .stroke({ width: 4, color: COLORS.winner });
      }
    }

    status.text = isAnimating || pending !== null ? '' : describeTurn(current);
    status.position.set(shape.width / 2, 30);
    const label = (id: PlayerId) => {
      const turn = current.activePlayers.includes(id) ? '▶ ' : '';
      const you = id === current.playerId ? ' (you)' : '';
      return `${turn}${nameOf(id)}${you} · ${plural(places[storeOf(view, id)]?.length ?? 0, 'seed')}`;
    };
    farName.text = label(far);
    nearName.text = label(near);
    farName.position.set(shape.farName.x, shape.farName.y);
    nearName.position.set(shape.nearName.x, shape.nearName.y);
    counts.forEach((text, place) => {
      const count = places[place]?.length ?? 0;
      if (place >= HOUSES) {
        const rect = storeRect(view, place);
        text.text = String(count);
        text.position.set(rect.x + rect.width / 2, rect.y + 13);
        return;
      }
      const center = where.get(place) ?? { x: 0, y: 0 };
      text.text = count >= MANY ? String(count) : '';
      text.position.set(center.x, center.y + RADIUS + 1);
    });

    placeSeeds(view);
    place();
  }

  /** Moves seeds from where they lie to new places, all at once, in this time. */
  async function move(
    view: View,
    moves: readonly { seed: number; place: number; index: number }[],
    duration: number,
  ) {
    const from = moves.map(({ seed }) => ({ x: seeds[seed]?.x ?? 0, y: seeds[seed]?.y ?? 0 }));
    const to = moves.map(({ place, index }) => slotOf(view, place, index));
    await tween({
      duration,
      signal: abort.signal,
      onUpdate: (progress) => {
        moves.forEach(({ seed }, index) => {
          const start = from[index];
          const end = to[index];
          if (!start || !end) return;
          // The seed rises a little on its way, as if lifted by a hand.
          const lift = Math.sin(Math.PI * progress) * 14;
          seeds[seed]?.position.set(
            mix(start.x, end.x, progress),
            mix(start.y, end.y, progress) - lift,
          );
        });
        pixi.redraw();
      },
    });
  }

  /** Moves the seeds of the events: one seed at a time when sowing, and all at once when captured. */
  async function animate(view: View, events: readonly Event[], step: number): Promise<void> {
    for (const event of events) {
      if (stopped()) return;
      if (event.type === 'SEEDS_SOWN') {
        const hand = places[event.house]?.splice(0) ?? [];
        for (const house of event.path) {
          const seed = hand.shift();
          if (seed === undefined || stopped()) break;
          const list = places[house] ?? [];
          list.push(seed);
          paint();
          await move(view, [{ seed, place: house, index: list.length - 1 }], step);
          if (!stopped()) sound.land();
        }
        places[event.house]?.push(...hand);
      } else {
        const groups =
          event.type === 'SEEDS_CAPTURED'
            ? [{ store: storeOf(view, event.playerId), houses: event.houses }]
            : view.players.map((id) => ({
                store: storeOf(view, id),
                houses: getHousesOf(view.players, id),
              }));
        const moves = groups.flatMap(({ store, houses }) => {
          const list = places[store] ?? [];
          return houses.flatMap((house) =>
            (places[house]?.splice(0) ?? []).map((seed) => {
              list.push(seed);
              return { seed, place: store, index: list.length - 1 };
            }),
          );
        });
        sound.capture();
        await move(view, moves, step * 3);
        paint();
      }
    }
  }

  return {
    async receive(message) {
      if (message.type === 'refused') {
        pending = null;
        alert.textContent = message.refusal.message;
        paint();
        return null;
      }
      const previous = update?.view ?? null;
      update = message;
      pending = null;
      held = null;
      alert.textContent = '';
      const said = message.events.map((event) =>
        describeEvent(event, nameOf, message.view.players),
      );
      if (message.result) said.push(describeTurn(message));
      if (said.length > 0) announcer.textContent = said.join('. ');
      const step = STEP / Math.max(host.getAnimationSpeed(), 0.1);
      // After a jump, as in a replay, nothing moves: the board is simply as it is.
      if (previous && message.events.length > 0 && step >= 4 && !prefersReducedMotion()) {
        isAnimating = true;
        try {
          await animate(message.view, message.events, step);
        } finally {
          isAnimating = false;
        }
      } else if (previous && message.events.some(({ type }) => type === 'SEEDS_SOWN')) {
        sound.land();
      }
      if (stopped()) return null;
      reconcile(message.view);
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
      root.remove();
    },
  };
}
