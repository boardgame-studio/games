import type { PlayerId } from '@boardgame-studio/game-sdk';
import {
  getScreenSize,
  parallel,
  sequence,
  type InteractionBinding,
  type PresentationEffect,
  type ScreenNode,
  type WorldNode,
} from '@boardgame-studio/presentation-contract';
import {
  describeStatus,
  markWinner,
  type GamePresentationAdapter,
  type PresentationInput,
} from '@boardgame-studio/presentation-sdk';
import {
  getField,
  getSeat,
  isInGoal,
  SEATS,
  TRACK_LENGTH,
  YARD,
  type Command,
  type Event,
  type Steps,
  type View,
} from '../rules/index.js';
import { board, CELL, center, goals, track, yards } from './layout.js';

type Input = PresentationInput<View, Command, null>;

const COLORS = {
  background: '#2f3e46',
  board: '#f4ecd8',
  field: '#ffffff',
  line: '#4a4238',
  text: '#f7f5ef',
  boardText: '#2b2620',
  marked: '#111111',
} as const;
/** The fields of a seat are light, so that its pieces stand out. */
const SEAT_COLORS = [
  { piece: '#c8322b', field: '#f3b3ae' },
  { piece: '#1f5fa8', field: '#aecbea' },
  { piece: '#d39a00', field: '#f7dc8f' },
  { piece: '#2c7a3f', field: '#aed9b6' },
] as const;
const PLACES = ['1st', '2nd', '3rd', '4th'];

const getColors = (seat: number) => SEAT_COLORS[seat] ?? SEAT_COLORS[0];
const pieceId = (seat: number, piece: number) => `piece-${seat}-${piece}`;

/** Returns the ID of the field that a piece is on. */
function getPlaceId(seat: number, steps: Steps, piece: number): string {
  if (steps === YARD) return `yard-${seat}-${piece}`;
  return isInGoal(steps)
    ? `goal-${seat}-${steps - TRACK_LENGTH}`
    : `field-${getField(seat, steps)}`;
}

function getPlace(seat: number, steps: Steps, piece: number) {
  if (steps === YARD) return yards[seat]?.places[piece];
  return isInGoal(steps) ? goals[seat]?.[steps - TRACK_LENGTH] : track[getField(seat, steps)];
}

function describePlace(steps: Steps): string {
  if (steps === YARD) return 'in the yard';
  if (isInGoal(steps)) return `on goal field ${steps - TRACK_LENGTH + 1}`;
  return `on field ${steps + 1} of ${TRACK_LENGTH}`;
}

function buildBoard(): WorldNode[] {
  const field = (id: string, place: { x: number; y: number } | undefined, fill: string) =>
    ({
      kind: 'shape',
      id,
      x: place?.x ?? 0,
      y: place?.y ?? 0,
      form: { type: 'circle', radius: CELL * 0.42 },
      fill,
      stroke: { color: COLORS.line, width: 2 },
    }) satisfies WorldNode;
  return [
    {
      kind: 'shape',
      id: 'board',
      x: board.width / 2,
      y: board.height / 2,
      form: { type: 'rectangle', width: board.width, height: board.height, radius: 24 },
      fill: COLORS.board,
    },
    ...track.map((place, index) => {
      const seat = index / (TRACK_LENGTH / SEATS);
      const fill = Number.isInteger(seat) ? getColors(seat).field : COLORS.field;
      return field(`field-${index}`, place, fill);
    }),
    ...goals.flatMap((places, seat) =>
      places.map((place, index) => field(`goal-${seat}-${index}`, place, getColors(seat).field)),
    ),
    ...yards.flatMap(({ places }, seat) =>
      places.map((place, index) => field(`yard-${seat}-${index}`, place, getColors(seat).field)),
    ),
  ];
}

function buildPlayer({ view, names, result }: Input, playerId: PlayerId): WorldNode {
  const seat = getSeat(view.players, playerId);
  const place = view.finished.indexOf(playerId);
  const isActive = view.activePlayer === playerId;
  return {
    kind: 'text',
    id: `name-${seat}`,
    ...(yards[seat]?.name ?? center),
    text: `${markWinner(names[playerId] ?? playerId, playerId, result)}${place === -1 || result?.winners.includes(playerId) ? '' : `, ${PLACES[place] ?? ''}`}`,
    size: 22,
    maxWidth: 3.8 * CELL,
    weight: isActive ? 'bold' : 'normal',
    color: COLORS.boardText,
    opacity: isActive ? 1 : 0.7,
  };
}

function buildPieces({ view, names, actions, pendingCommand }: Input, owner: PlayerId) {
  const seat = getSeat(view.players, owner);
  return (view.pieces[owner] ?? []).map((steps, piece): WorldNode => {
    const canMove =
      pendingCommand === null &&
      view.activePlayer === owner &&
      actions.some((action) => action.type === 'MOVE' && action.piece === piece);
    return {
      kind: 'shape',
      id: pieceId(seat, piece),
      ...(getPlace(seat, steps, piece) ?? center),
      layer: 1,
      label: `Piece ${piece + 1} of ${names[owner] ?? owner}, ${describePlace(steps)}`,
      form: { type: 'circle', radius: CELL * 0.31 },
      fill: getColors(seat).piece,
      stroke: canMove ? { color: COLORS.marked, width: 6 } : { color: '#ffffff', width: 3 },
      ...(canMove ? { interaction: { activate: true } } : {}),
    };
  });
}

/** The same choice is possible with the die on the board and with the button. */
function getRollBinding({ actions, pendingCommand }: Input): InteractionBinding | null {
  const canRoll = pendingCommand === null && actions.some(({ type }) => type === 'ROLL');
  return canRoll ? { activate: true } : null;
}

function buildDie(input: Input): WorldNode {
  const { lastRoll } = input.view;
  const binding = getRollBinding(input);
  return {
    kind: 'sprite',
    id: 'die',
    ...center,
    asset: `die-${lastRoll?.value ?? 6}`,
    width: CELL * 0.95,
    height: CELL * 0.95,
    label: lastRoll ? `The die shows ${lastRoll.value}` : 'The die',
    ...(binding ? { interaction: binding } : {}),
  };
}

function getInstruction(input: Input): string {
  const { view, playerId, names } = input;
  if (view.activePlayer !== playerId) return describeStatus(input);
  const name = names[playerId] ?? playerId;
  return view.roll === null ? `Roll the die, ${name}` : `Move a piece, ${name}`;
}

function describeLastRoll({ view: { lastRoll, roll, activePlayer, rollsLeft }, names }: Input) {
  if (!lastRoll) return 'A six brings a piece into the game';
  const text = `${names[lastRoll.playerId] ?? lastRoll.playerId} rolled a ${lastRoll.value}`;
  const canTryAgain = roll === null && activePlayer === lastRoll.playerId && rollsLeft < 3;
  return canTryAgain ? `${text} and can roll again` : text;
}

/** A phone on its side has little height, so the board is between the texts and the button. */
const isWide = ({ screen }: Input) =>
  getScreenSize(screen) === 'compact' && screen.width > screen.height;

function buildPanels(input: Input) {
  const binding = getRollBinding(input);
  // The board is a square, so the rest of the width is free.
  const room = isWide(input)
    ? { maxWidth: (input.screen.width - input.screen.height) / 2 - 24 }
    : { maxWidth: input.screen.width - 24 };
  const header: ScreenNode[] = [
    {
      kind: 'text',
      id: 'status',
      text: getInstruction(input),
      size: 24,
      weight: 'bold',
      color: COLORS.text,
      ...room,
    },
    {
      kind: 'text',
      id: 'last-roll',
      text: describeLastRoll(input),
      size: 17,
      color: COLORS.text,
      ...room,
    },
  ];
  return [
    {
      kind: 'container',
      id: 'header',
      layout: 'column',
      anchor: isWide(input) ? 'left' : 'top',
      margin: 12,
      gap: 8,
      children: header,
    },
    {
      kind: 'container',
      id: 'controls',
      layout: 'row',
      anchor: isWide(input) ? 'right' : 'bottom',
      margin: 16,
      children: [
        {
          kind: 'button',
          id: 'roll',
          text: 'Roll the die',
          tone: 'primary',
          interaction: binding ?? { activate: true, disabled: true },
        },
      ],
    },
  ] as const;
}

/** A piece goes from field to field, so that everybody can count with it. */
function walk({ view }: Input, event: Extract<Event, { type: 'PIECE_MOVED' }>) {
  const { playerId, piece, from, to } = event;
  const seat = getSeat(view.players, playerId);
  const nodeId = pieceId(seat, piece);
  if (from === YARD) return sequence({ kind: 'move', nodeId, duration: 400 });
  const steps = Array.from({ length: to - from }, (_item, index) => from + index);
  return sequence(
    ...steps.map((step): PresentationEffect => ({
      kind: 'move',
      nodeId,
      from: getPlaceId(seat, step, piece),
      to: getPlaceId(seat, step + 1, piece),
      duration: 160,
    })),
  );
}

function animate(input: Input, event: Event): PresentationEffect[] {
  switch (event.type) {
    case 'DIE_ROLLED':
      return [{ kind: 'highlight', nodeId: 'die', duration: 450 }];
    case 'PIECE_MOVED':
      return [walk(input, event)];
    case 'PIECE_CAPTURED': {
      const nodeId = pieceId(getSeat(input.view.players, event.playerId), event.piece);
      return [{ kind: 'move', nodeId, duration: 450 }];
    }
    case 'PLAYER_FINISHED': {
      const seat = getSeat(input.view.players, event.playerId);
      const own = input.view.pieces[event.playerId] ?? [];
      return [
        parallel(
          ...own.map((_steps, piece): PresentationEffect => ({
            kind: 'highlight',
            nodeId: pieceId(seat, piece),
            duration: 900,
          })),
        ),
      ];
    }
    case 'TURN_LOST':
      return [{ kind: 'wait', duration: 350 }];
  }
}

const adapter: GamePresentationAdapter<View, Command, Event, null> = {
  initialInteraction: null,

  buildScene(input) {
    const { players } = input.view;
    const insets = isWide(input)
      ? { top: 8, right: 8, bottom: 8, left: 8 }
      : { top: 84, right: 8, bottom: 84, left: 8 };
    return {
      world: {
        background: COLORS.background,
        camera: { bounds: board, insets },
        children: [
          ...buildBoard(),
          ...players.map((playerId) => buildPlayer(input, playerId)),
          buildDie(input),
          ...players.flatMap((playerId) => buildPieces(input, playerId)),
        ],
      },
      screen: { panels: buildPanels(input) },
    };
  },

  mapIntent({ nodeId }, { view, actions, playerId }) {
    const seat = getSeat(view.players, playerId);
    const command = actions.find((action) =>
      action.type === 'ROLL'
        ? nodeId === 'die' || nodeId === 'roll'
        : nodeId === pieceId(seat, action.piece),
    );
    return command ? { command } : null;
  },

  mapEvents(events, { input }) {
    return sequence(...events.flatMap((event) => animate(input, event)));
  },
};

export default adapter;
