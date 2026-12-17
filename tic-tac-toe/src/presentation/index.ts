import { parallel, sequence, type WorldNode } from '@boardgame-studio/presentation-contract';
import {
  createSquareLayout,
  describeStatus,
  markWinner,
  type GamePresentationAdapter,
  type PresentationInput,
} from '@boardgame-studio/presentation-sdk';
import type { Command, MarkPlaced, View } from '../rules/index.js';

const layout = createSquareLayout({ rows: 3, columns: 3, cellSize: 100, gap: 8 });

const COLORS = {
  background: '#1f2933',
  cell: '#323f4b',
  legalCell: '#3e4c59',
  winningCell: '#54705a',
  text: '#f5f7fa',
  marks: ['#62b0e8', '#f7c948'],
} as const;
const MARKS = ['X', 'O'] as const;

const toPlace = (cell: number) => ({ row: Math.floor(cell / 3), column: cell % 3 });

function buildCell(
  { view, actions, names }: PresentationInput<View, Command, null>,
  cell: number,
): WorldNode {
  const { row, column } = toPlace(cell);
  const owner = view.board[cell];
  const content = owner
    ? `${MARKS[view.players.indexOf(owner)] ?? ''} of ${names[owner] ?? owner}`
    : 'empty';
  const isLegal = actions.some((action) => action.cell === cell);
  const fill = view.winningLine?.includes(cell)
    ? COLORS.winningCell
    : isLegal
      ? COLORS.legalCell
      : COLORS.cell;
  return {
    kind: 'shape',
    id: `cell-${cell}`,
    ...layout.toWorld({ row, column }),
    label: `Row ${row + 1}, column ${column + 1}, ${content}`,
    form: { type: 'rectangle', width: 100, height: 100, radius: 10 },
    fill,
    ...(isLegal ? { interaction: { activate: true } } : {}),
  };
}

function buildMark(cell: number, seat: number, isPending: boolean): WorldNode {
  const color = COLORS.marks[seat] ?? COLORS.text;
  const base = {
    id: `mark-${cell}`,
    ...layout.toWorld(toPlace(cell)),
    layer: 1,
    opacity: isPending ? 0.4 : 1,
  };
  if (seat === 1) {
    return {
      ...base,
      kind: 'shape',
      form: { type: 'circle', radius: 28 },
      stroke: { color, width: 12 },
    };
  }
  return {
    ...base,
    kind: 'group',
    children: [45, -45].map((rotation) => ({
      kind: 'shape',
      id: `mark-${cell}-line-${rotation}`,
      rotation,
      form: { type: 'rectangle', width: 80, height: 12, radius: 6 },
      fill: color,
    })),
  };
}

const adapter: GamePresentationAdapter<View, Command, MarkPlaced, null> = {
  initialInteraction: null,

  buildScene(input) {
    const { view, playerId, names, pendingCommand } = input;
    const owners =
      pendingCommand === null ? view.board : view.board.with(pendingCommand.cell, playerId);
    return {
      world: {
        background: COLORS.background,
        camera: { bounds: layout.bounds, insets: { top: 90, right: 16, bottom: 16, left: 16 } },
        children: [
          ...view.board.map((_owner, cell) => buildCell(input, cell)),
          ...owners.flatMap((owner, cell) =>
            owner === null
              ? []
              : [buildMark(cell, view.players.indexOf(owner), view.board[cell] === null)],
          ),
        ],
      },
      screen: {
        panels: [
          {
            kind: 'container',
            id: 'header',
            layout: 'column',
            anchor: 'top',
            margin: 12,
            gap: 8,
            children: [
              {
                kind: 'text',
                id: 'status',
                text: describeStatus(input),
                size: 24,
                weight: 'bold',
                color: COLORS.text,
              },
              {
                kind: 'container',
                id: 'players',
                layout: 'row',
                gap: 24,
                children: view.players.map((id, seat) => ({
                  kind: 'text',
                  id: `player-${seat}`,
                  text: `${MARKS[seat] ?? ''}  ${markWinner(names[id] ?? id, id, input.result)}`,
                  size: 16,
                  color: COLORS.marks[seat] ?? COLORS.text,
                  opacity: view.activePlayer === id || view.activePlayer === null ? 1 : 0.5,
                })),
              },
            ],
          },
        ],
      },
    };
  },

  mapIntent({ nodeId }, { actions }) {
    const command = actions.find(({ cell }) => nodeId === `cell-${cell}`);
    return command ? { command } : null;
  },

  mapEvents(events, { input: { view } }) {
    const marks = events.map(
      ({ cell }) => ({ kind: 'fade', nodeId: `mark-${cell}`, duration: 150 }) as const,
    );
    const line = (view.winningLine ?? []).map(
      (cell) => ({ kind: 'highlight', nodeId: `cell-${cell}`, duration: 600 }) as const,
    );
    return sequence(...marks, parallel(...line));
  },
};

export default adapter;
