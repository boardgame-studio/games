import {
  getScreenSize,
  parallel,
  sequence,
  stagger,
  type Point,
  type PresentationEffect,
  type WorldNode,
} from '@boardgame-studio/presentation-contract';
import {
  createSquareLayout,
  describeStatus,
  type GamePresentationAdapter,
  type PresentationInput,
} from '@boardgame-studio/presentation-sdk';
import { HOUSES_PER_PLAYER, type Command, type Event, type View } from '../rules/index.js';

type Input = PresentationInput<View, Command, null>;

const HOUSE_SIZE = 100;
const houses = createSquareLayout({
  rows: 2,
  columns: HOUSES_PER_PLAYER,
  cellSize: HOUSE_SIZE,
  gap: 12,
});
const { width, height } = houses.bounds;
const STORE_WIDTH = 90;
const EDGE = 20;
/** Room for the numbers above and below the houses. */
const NUMBERS = 34;

const board = {
  x: -STORE_WIDTH - 2 * EDGE,
  y: -NUMBERS - EDGE,
  width: width + 2 * STORE_WIDTH + 4 * EDGE,
  height: height + 2 * (NUMBERS + EDGE),
};

const COLORS = {
  background: '#26322b',
  board: '#8a5a34',
  house: '#6b4226',
  legalHouse: '#4f2f1a',
  outline: '#f2c078',
  seed: '#dfe3d0',
  seedEdge: '#8f947f',
  text: '#fdf6e9',
} as const;

/** Each player sees their own houses at the bottom, from left to right. */
function getHousePosition({ view, playerId }: Input, house: number): Point {
  const start = view.players.indexOf(playerId) * HOUSES_PER_PLAYER;
  const count = view.houses.length;
  const step = (house - start + count) % count;
  return houses.toWorld(
    step < HOUSES_PER_PLAYER ? { row: 1, column: step } : { row: 0, column: count - 1 - step },
  );
}

/** Arranges seeds in a spiral, so that each seed keeps its place when others arrive. */
function getSeedOffset(index: number): Point {
  const angle = index * 2.4;
  const distance = Math.min(9.5 * Math.sqrt(index + 0.4), HOUSE_SIZE / 2 - 12);
  return {
    x: Math.round(Math.cos(angle) * distance),
    y: Math.round(Math.sin(angle) * distance),
  };
}

function buildHouse(input: Input, house: number): WorldNode[] {
  const { view, actions, names, playerId } = input;
  const { x, y } = getHousePosition(input, house);
  const owner = view.players[Math.floor(house / HOUSES_PER_PLAYER)] ?? '';
  const count = view.houses[house] ?? 0;
  const isLegal = actions.some((action) => action.house === house);
  const isPending = input.pendingCommand?.house === house;
  return [
    {
      kind: 'shape',
      id: `house-${house}`,
      x,
      y,
      label: `House ${(house % HOUSES_PER_PLAYER) + 1} of ${names[owner] ?? owner}, ${count} seeds`,
      form: { type: 'circle', radius: HOUSE_SIZE / 2 },
      fill: isLegal ? COLORS.legalHouse : COLORS.house,
      ...(isLegal
        ? { stroke: { color: COLORS.outline, width: 4 }, interaction: { activate: true } }
        : {}),
    },
    {
      kind: 'text',
      id: `count-${house}`,
      x,
      y: owner === playerId ? height + NUMBERS / 2 : -NUMBERS / 2,
      text: `${count}`,
      size: 22,
      weight: 'bold',
      color: COLORS.text,
    },
    ...Array.from({ length: count }, (_item, index): WorldNode => {
      const offset = getSeedOffset(index);
      return {
        kind: 'shape',
        id: `seed-${house}-${index}`,
        x: x + offset.x,
        y: y + offset.y,
        layer: 1,
        opacity: isPending ? 0.4 : 1,
        form: { type: 'circle', radius: 8 },
        fill: COLORS.seed,
        stroke: { color: COLORS.seedEdge, width: 1.5 },
      };
    }),
  ];
}

function buildStore({ view, playerId, names }: Input, owner: string): WorldNode {
  const isOwn = owner === playerId;
  const center = STORE_WIDTH / 2 + EDGE;
  return {
    kind: 'group',
    id: `store-${view.players.indexOf(owner)}`,
    x: isOwn ? width + center : -center,
    y: height / 2,
    label: `${names[owner] ?? owner} captured ${view.captured[owner] ?? 0} seeds`,
    children: [
      {
        kind: 'shape',
        id: `store-${view.players.indexOf(owner)}-box`,
        form: { type: 'rectangle', width: STORE_WIDTH, height, radius: STORE_WIDTH / 2 },
        fill: COLORS.house,
      },
      {
        kind: 'text',
        id: `store-${view.players.indexOf(owner)}-count`,
        text: `${view.captured[owner] ?? 0}`,
        size: 40,
        weight: 'bold',
        color: COLORS.text,
      },
    ],
  };
}

/** Shows how seeds travel, and only then how captured seeds leave the board. */
function animate(
  events: readonly Event[],
  previous: ReadonlySet<string>,
  next: ReadonlySet<string>,
  { players }: View,
): PresentationEffect {
  // The seeds of this house travel, so they never go to a store.
  const sown = events.find((event) => event.type === 'SEEDS_SOWN')?.house;
  return sequence(
    ...events.map((event): PresentationEffect => {
      switch (event.type) {
        case 'SEEDS_SOWN': {
          const arrived = new Map<number, number>();
          const moves = event.path.map((house): PresentationEffect => {
            // The new seeds of a house have the first IDs that were free before the move.
            let index = arrived.get(house) ?? 0;
            while (previous.has(`seed-${house}-${index}`)) index++;
            arrived.set(house, index + 1);
            const nodeId = `seed-${house}-${index}`;
            return next.has(nodeId)
              ? { kind: 'move', nodeId, from: `house-${event.house}`, duration: 250 }
              : { kind: 'highlight', nodeId: `house-${house}`, duration: 250 };
          });
          return stagger(120, moves);
        }
        case 'SEEDS_CAPTURED':
          return leave(event.houses, previous, next, () => players.indexOf(event.playerId));
        case 'SEEDS_COLLECTED':
          return leave(
            Array.from({ length: 2 * HOUSES_PER_PLAYER }, (_item, house) => house).filter(
              (house) => house !== sown,
            ),
            previous,
            next,
            (house) => Math.floor(house / HOUSES_PER_PLAYER),
          );
      }
    }),
  );
}

function leave(
  from: readonly number[],
  previous: ReadonlySet<string>,
  next: ReadonlySet<string>,
  getStore: (house: number) => number,
): PresentationEffect {
  const seeds = [...previous].filter((id) => id.startsWith('seed-') && !next.has(id));
  return parallel(
    ...from.flatMap((house) =>
      seeds
        .filter((id) => id.startsWith(`seed-${house}-`))
        .map((nodeId): PresentationEffect => ({
          kind: 'move',
          nodeId,
          to: `store-${getStore(house)}`,
          duration: 400,
        })),
    ),
  );
}

const adapter: GamePresentationAdapter<View, Command, Event, null> = {
  initialInteraction: null,

  buildScene(input) {
    const { view, screen } = input;
    const edge = getScreenSize(screen) === 'compact' ? 8 : 24;
    return {
      world: {
        background: COLORS.background,
        camera: { bounds: board, insets: { top: 60, right: edge, bottom: edge, left: edge } },
        children: [
          {
            kind: 'shape',
            id: 'board',
            x: board.x + board.width / 2,
            y: board.y + board.height / 2,
            form: { type: 'rectangle', width: board.width, height: board.height, radius: 60 },
            fill: COLORS.board,
          },
          ...view.players.map((owner) => buildStore(input, owner)),
          ...view.houses.flatMap((_count, house) => buildHouse(input, house)),
        ],
      },
      screen: {
        panels: [
          {
            kind: 'container',
            id: 'header',
            layout: 'row',
            anchor: 'top',
            margin: 16,
            children: [
              {
                kind: 'text',
                id: 'status',
                text: describeStatus(input),
                size: 24,
                weight: 'bold',
                color: COLORS.text,
              },
            ],
          },
        ],
      },
    };
  },

  mapIntent({ nodeId }, { actions }) {
    const command = actions.find(({ house }) => nodeId === `house-${house}`);
    return command ? { command } : null;
  },

  mapEvents(events, { previous, next, input }) {
    const getIds = (nodes: readonly { readonly id: string }[]) =>
      new Set(nodes.map(({ id }) => id));
    return animate(
      events,
      getIds(previous.world.children),
      getIds(next.world.children),
      input.view,
    );
  },
};

export default adapter;
