import type { PlayerId } from '@boardgame-studio/game-sdk';
import type { PlayingCard } from '@boardgame-studio/playing-cards/rules';
import { fanOfBacks, getCardFace, getCardName } from '@boardgame-studio/playing-cards/presentation';
import {
  findNode,
  getScreenSize,
  parallel,
  sequence,
  stagger,
  type CardNode,
  type ContainerNode,
  type GamePresentationModel,
  type InteractionBinding,
  type PresentationEffect,
  type ScreenNode,
  type WorldNode,
} from '@boardgame-studio/presentation-contract';
import {
  createFreeformLayout,
  describeStatus,
  markWinner,
  type GamePresentationAdapter,
  type PresentationInput,
} from '@boardgame-studio/presentation-sdk';
import { PASS_SIZE, type Command, type Event, type View } from '../rules/index.js';
import { sortForHand } from './cards.js';

/** The cards that the player marked to pass. */
export type Marked = readonly PlayingCard[];
type Input = PresentationInput<View, Command, Marked>;

const COLORS = {
  background: '#1d4d3a',
  table: '#246148',
  text: '#f7f5ef',
  marked: '#f7c948',
} as const;

const TRICK_CARD = { width: 90, height: 126 };
/** The viewer sits at the bottom, and the next player to act sits on the left. */
const SEATS = ['bottom', 'left', 'top', 'right'] as const;
const trickLayout = createFreeformLayout(
  {
    bottom: { x: 0, y: 72, rotation: 0 },
    left: { x: -78, y: 0, rotation: -6 },
    top: { x: 0, y: -72, rotation: 4 },
    right: { x: 78, y: 0, rotation: 8 },
  },
  TRICK_CARD,
);
const playerLayout = createFreeformLayout(
  { left: { x: -220, y: -20 }, top: { x: 0, y: -262 }, right: { x: 220, y: -20 } },
  { width: 130, height: 130 },
);
const table = { x: -290, y: -320, width: 580, height: 465 };
const HAND_ROTATION = { left: 90, top: 180, right: -90 } as const;

/** Cards have the round in their ID, because each card comes back after the next deal. */
const cardId = (round: number, card: PlayingCard) => `card-${round}-${card}`;
const lastCardId = (card: PlayingCard) => `last-${card}`;

function getSeat({ view, playerId }: Input, other: PlayerId): (typeof SEATS)[number] {
  const { players } = view;
  const distance = players.indexOf(other) - players.indexOf(playerId) + players.length;
  return SEATS[distance % players.length] ?? 'bottom';
}

const countPoints = (count: number) => `${count} ${count === 1 ? 'point' : 'points'}`;

function buildPlayer(input: Input, id: PlayerId): WorldNode[] {
  const { view, names } = input;
  const seat = getSeat(input, id);
  if (seat === 'bottom') return [];
  const key = `player-${view.players.indexOf(id)}`;
  const count = view.hands[id]?.count ?? 0;
  const name = markWinner(names[id] ?? id, id, input.result);
  // A fan on the side is upright, so the text goes below it.
  const isSide = seat !== 'top';
  const top = isSide ? 100 : 58;
  const badge = isSide ? { x: 44, y: -88 } : { x: 98, y: -30 };
  const lines = [
    { key: 'name', text: name, y: top, size: 20, weight: 'bold' },
    {
      key: 'score',
      text: countPoints(view.scores[id] ?? 0),
      y: top + 24,
      size: 17,
      weight: 'normal',
    },
    {
      key: 'round',
      text: `+${view.roundPoints[id] ?? 0} now`,
      y: top + 46,
      size: 17,
      weight: 'normal',
    },
  ] as const;
  return [
    {
      kind: 'group',
      id: key,
      ...playerLayout.toWorld(seat),
      label: `${name}: ${count} cards, ${countPoints(view.scores[id] ?? 0)}, ${view.roundPoints[id] ?? 0} in this round`,
      opacity: view.activePlayers.includes(id) || input.result ? 1 : 0.65,
      children: [
        {
          kind: 'group',
          id: `${key}-cards`,
          // The cards face the middle of the table.
          rotation: HAND_ROTATION[seat],
          children: fanOfBacks(`${key}-back`, count, { width: 50, height: 70, spread: 9 }),
        },
        {
          kind: 'shape',
          id: `${key}-badge`,
          ...badge,
          form: { type: 'circle', radius: 16 },
          fill: COLORS.text,
        },
        {
          kind: 'text',
          id: `${key}-count`,
          ...badge,
          text: `${count}`,
          size: 17,
          weight: 'bold',
          color: '#1f2933',
        },
        ...lines.map(({ key: line, ...text }): WorldNode => ({
          kind: 'text',
          id: `${key}-${line}`,
          color: COLORS.text,
          ...text,
        })),
      ],
    },
  ];
}

/** Shows the running trick, or the last one until the next card is played. */
function buildTrick(input: Input): WorldNode[] {
  const { view, pendingCommand, playerId } = input;
  const { trick, lastTrick, round } = view;
  const isRunning = trick.length > 0 || pendingCommand?.type === 'PLAY_CARD';
  const played = isRunning ? trick : (lastTrick?.cards ?? []);
  const nodes = played.map(({ card, playerId: owner }): CardNode => ({
    kind: 'card',
    id: isRunning ? cardId(round, card) : lastCardId(card),
    label: `${getCardName(card)}, played by ${input.names[owner] ?? owner}`,
    ...trickLayout.toWorld(getSeat(input, owner)),
    ...TRICK_CARD,
    face: getCardFace(card),
    ...(!isRunning && lastTrick?.winner === owner
      ? { outline: { color: COLORS.marked, width: 4 } }
      : {}),
  }));
  if (pendingCommand?.type === 'PLAY_CARD') {
    nodes.push({
      kind: 'card',
      id: cardId(round, pendingCommand.card),
      ...trickLayout.toWorld(getSeat(input, playerId)),
      ...TRICK_CARD,
      face: getCardFace(pendingCommand.card),
      opacity: 0.6,
    });
  }
  return nodes;
}

function buildHandCard(input: Input, card: PlayingCard, size: { width: number; height: number }) {
  const { view, actions, interaction, pendingCommand, playerId } = input;
  const isActive = view.activePlayers.includes(playerId) && pendingCommand === null;
  const isPassing = view.phase === 'PASS' && isActive;
  const chosen = pendingCommand?.type === 'PASS_CARDS' ? pendingCommand.cards : view.passing?.cards;
  const isMarked = isPassing
    ? interaction.includes(card)
    : view.phase === 'PASS' && chosen?.includes(card) === true;
  const isLegal = actions.some((action) => action.type === 'PLAY_CARD' && action.card === card);
  let binding: InteractionBinding | null = null;
  if (isPassing) {
    const isFull = interaction.length === PASS_SIZE && !isMarked;
    binding = { select: { selected: isMarked }, ...(isFull ? { disabled: true } : {}) };
  } else if (isActive && view.phase === 'PLAY') {
    binding = { activate: true, ...(isLegal ? {} : { disabled: true }) };
  }
  const node: CardNode = {
    kind: 'card',
    id: cardId(view.round, card),
    label: getCardName(card),
    ...size,
    y: isMarked ? -14 : 0,
    face: getCardFace(card),
    opacity: binding?.disabled && view.phase === 'PLAY' ? 0.55 : 1,
    ...(isMarked ? { outline: { color: COLORS.marked, width: 4 } } : {}),
    ...(binding ? { interaction: binding } : {}),
  };
  return node;
}

function buildHand(input: Input): { readonly node: ContainerNode; readonly height: number } {
  const { view, playerId, pendingCommand, screen } = input;
  const played = pendingCommand?.type === 'PLAY_CARD' ? pendingCommand.card : null;
  const cards = sortForHand(view.hands[playerId]?.cards ?? []).filter((card) => card !== played);
  const isCompact = getScreenSize(screen) === 'compact';
  const size = isCompact ? { width: 56, height: 80 } : { width: 84, height: 118 };
  // Two rows on a small screen keep the visible part of each card wide enough for a finger.
  const perRow = isCompact && screen.height > screen.width ? 7 : cards.length;
  const rows = [cards.slice(0, perRow), cards.slice(perRow)].filter((row) => row.length > 0);
  return {
    height: rows.length * (size.height + 8),
    node: {
      kind: 'container',
      id: 'hand',
      layout: 'column',
      gap: 8,
      children: rows.map((row, index) => ({
        kind: 'container',
        id: `hand-${index}`,
        layout: 'row',
        gap: isCompact ? 2 : 6,
        overlap: true,
        children: row.map((card) => buildHandCard(input, card, size)),
      })),
    },
  };
}

function getInstruction(input: Input): string {
  const { view, playerId, names } = input;
  if (view.phase === 'PASS' && view.passing && view.activePlayers.includes(playerId)) {
    return `Choose three cards for ${names[view.passing.to] ?? view.passing.to}`;
  }
  return describeStatus(input);
}

function buildHeader(input: Input): ScreenNode[] {
  const { view, names } = input;
  const nodes: ScreenNode[] = [
    {
      kind: 'text',
      id: 'status',
      text: getInstruction(input),
      size: 22,
      weight: 'bold',
      color: COLORS.text,
    },
  ];
  const { lastRound } = view;
  if (lastRound && (view.phase === 'PASS' || input.result)) {
    const points = view.players
      .map((id) => `${names[id] ?? id} ${lastRound.points[id] ?? 0}`)
      .join(', ');
    const moon = lastRound.moonShooter;
    nodes.push({
      kind: 'text',
      id: 'last-round',
      text: `Last round: ${points}${moon ? `. ${names[moon] ?? moon} shot the moon!` : ''}`,
      size: 15,
      color: COLORS.text,
      maxWidth: Math.min(input.screen.width - 32, 600),
    });
  }
  return nodes;
}

function buildControls(input: Input): ScreenNode[] {
  const { view, playerId, interaction, pendingCommand } = input;
  const own: ScreenNode = {
    kind: 'text',
    id: 'own-score',
    text: `${countPoints(view.scores[playerId] ?? 0)}, +${view.roundPoints[playerId] ?? 0} now`,
    size: 17,
    color: COLORS.text,
  };
  const canPass =
    view.phase === 'PASS' && view.activePlayers.includes(playerId) && pendingCommand === null;
  if (!canPass) return [own];
  return [
    own,
    {
      kind: 'button',
      id: 'pass',
      text: `Pass ${interaction.length} of ${PASS_SIZE}`,
      tone: 'primary',
      interaction: {
        activate: true,
        ...(interaction.length === PASS_SIZE ? {} : { disabled: true }),
      },
    },
  ];
}

function animate(
  event: Event,
  previous: GamePresentationModel,
  next: GamePresentationModel,
  { view, playerId }: Input,
): PresentationEffect[] {
  const playerNode = (id: PlayerId) => `player-${view.players.indexOf(id)}`;
  switch (event.type) {
    case 'CARDS_PASSED': {
      const ids = (event.cards ?? []).map((card) => cardId(view.round, card));
      if (event.from === playerId) {
        const to = playerNode(event.to);
        return [
          stagger(
            80,
            ids.map((nodeId) => ({ kind: 'move', nodeId, to })),
          ),
        ];
      }
      if (event.to === playerId) {
        const from = playerNode(event.from);
        return [
          stagger(
            80,
            ids.map((nodeId) => ({ kind: 'move', nodeId, from })),
          ),
        ];
      }
      return [];
    }
    case 'CARD_PLAYED': {
      // The round can be over already, so the old ID is the one in the previous picture.
      const inHand = [view.round, view.round - 1]
        .map((round) => cardId(round, event.card))
        .find((id) => event.playerId === playerId && findNode(previous, id));
      const nodeId = [cardId(view.round, event.card), lastCardId(event.card)].find(
        (id) => id !== inHand && findNode(next, id),
      );
      if (nodeId === undefined) return inHand ? [{ kind: 'move', nodeId: inHand }] : [];
      return [{ kind: 'move', nodeId, from: inHand ?? playerNode(event.playerId) }];
    }
    case 'TRICK_TAKEN': {
      const winning = view.lastTrick?.cards.find((played) => played.playerId === event.playerId);
      return winning
        ? [{ kind: 'highlight', nodeId: lastCardId(winning.card), duration: 900 }]
        : [];
    }
    case 'ROUND_STARTED': {
      const own = sortForHand(view.hands[playerId]?.cards ?? []);
      return [
        stagger(
          40,
          own.map((card) => ({ kind: 'fade', nodeId: cardId(view.round, card) })),
        ),
      ];
    }
    case 'PASS_CHOSEN':
    case 'ROUND_SCORED':
      return [];
  }
}

const adapter: GamePresentationAdapter<View, Command, Event, Marked> = {
  initialInteraction: [],

  /** Other players choose at the same time, so the marks stay while the cards are in the hand. */
  updateInteraction({ view, playerId, interaction }) {
    if (view.phase !== 'PASS' || !view.activePlayers.includes(playerId)) return [];
    const hand = view.hands[playerId]?.cards ?? [];
    const isSameHand = interaction.every((card) => hand.includes(card));
    return isSameHand ? interaction : [];
  },

  buildScene(input) {
    const { view, playerId } = input;
    const hand = buildHand(input);
    return {
      world: {
        background: COLORS.background,
        camera: {
          bounds: table,
          insets: { top: 70, right: 8, bottom: hand.height + 76, left: 8 },
        },
        children: [
          {
            kind: 'shape',
            id: 'table',
            form: { type: 'circle', radius: 150 },
            fill: COLORS.table,
          },
          ...view.players.flatMap((id) => buildPlayer(input, id)),
          ...buildTrick(input),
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
            gap: 6,
            children: buildHeader(input),
          },
          {
            kind: 'container',
            id: 'own',
            label: `Your hand, ${input.names[playerId] ?? playerId}`,
            layout: 'column',
            anchor: 'bottom',
            margin: 8,
            gap: 18,
            children: [
              {
                kind: 'container',
                id: 'controls',
                layout: 'row',
                gap: 16,
                children: buildControls(input),
              },
              hand.node,
            ],
          },
        ],
      },
    };
  },

  mapIntent({ type, nodeId }, { view, actions, interaction, playerId }) {
    if (nodeId === 'pass') {
      return {
        command: { type: 'PASS_CARDS', cards: [...interaction].sort(byHandOrder(view, playerId)) },
      };
    }
    const card = view.hands[playerId]?.cards?.find((own) => nodeId === cardId(view.round, own));
    if (!card) return null;
    if (type === 'select') {
      if (interaction.includes(card)) {
        return { interaction: interaction.filter((marked) => marked !== card) };
      }
      return interaction.length < PASS_SIZE ? { interaction: [...interaction, card] } : null;
    }
    const command = actions.find((action) => action.type === 'PLAY_CARD' && action.card === card);
    return command ? { command } : null;
  },

  mapEvents(events, { previous, next, input }) {
    const effects = events.flatMap((event) => animate(event, previous, next, input));
    return events.some(({ type }) => type === 'CARDS_PASSED')
      ? parallel(...effects)
      : sequence(...effects);
  },
};

function byHandOrder(view: View, playerId: PlayerId) {
  const hand = view.hands[playerId]?.cards ?? [];
  return (a: PlayingCard, b: PlayingCard) => hand.indexOf(a) - hand.indexOf(b);
}

export default adapter;
