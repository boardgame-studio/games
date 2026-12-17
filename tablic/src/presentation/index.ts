import type { PlayerId } from '@boardgame-studio/game-sdk';
import type { PlayingCard } from '@boardgame-studio/playing-cards/rules';
import {
  CARD_BACK,
  fanOfBacks,
  getCardFace,
  getCardName,
} from '@boardgame-studio/playing-cards/presentation';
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
  describeStatus,
  markWinner,
  type GamePresentationAdapter,
  type PresentationInput,
} from '@boardgame-studio/presentation-sdk';
import {
  getTeam,
  getValue,
  type Command,
  type Event,
  type TeamScore,
  type View,
} from '../rules/index.js';
import { fitCards, getLayout, type Spot } from './layout.js';

/** The cards on the table that the player wants to take together. */
export type Marked = readonly PlayingCard[];
type Input = PresentationInput<View, Command, Marked>;

const COLORS = {
  background: '#3b2f2a',
  table: '#54423a',
  text: '#f7f5ef',
  dark: '#1f2933',
  marked: '#f7c948',
  played: '#7fc4e8',
} as const;

/** Cards have the deal in their ID, because each card comes back after the next deal. */
const cardId = (deal: number, card: PlayingCard) => `card-${deal}-${card}`;
const playerNodeId = ({ view }: Input, id: PlayerId) => `player-${view.players.indexOf(id)}`;
const count = (amount: number, word: string) => `${amount} ${word}${amount === 1 ? '' : 's'}`;

/** A phone on its side has little height, so everything is next to each other. */
const isWide = ({ screen }: Input) =>
  getScreenSize(screen) === 'compact' && screen.width > screen.height;
const layoutOf = (input: Input) => getLayout(isWide(input), input.view.players.length);

/** 0 for the viewer, then the others in the order of play. */
const seatOf = ({ view: { players }, playerId }: Input, id: PlayerId) =>
  (players.indexOf(id) - players.indexOf(playerId) + players.length) % players.length;

/** The pile of a team lies at the member who sits first, so the own pile is at the viewer. */
function getPileSeat(input: Input, team: number): number {
  const members = input.view.teams[team]?.players ?? [];
  return Math.min(...members.map((id) => seatOf(input, id)));
}

const pileId = (team: number) => `pile-${team}`;
const SPOT_CARD = { width: 72, height: 100 };
/** The distance between the played card and each taken card. */
const SPOT_STEP = 26;

const teamOf = ({ players, teams }: View, id: PlayerId) => teams[getTeam(players, id)];

/** Returns the sets that the player can take now, if it is their turn to choose. */
function getSets({ actions, pendingCommand }: Input): (readonly PlayingCard[])[] {
  if (pendingCommand) return [];
  return actions.flatMap((action) => (action.type === 'TAKE' ? [action.cards] : []));
}

const isSubset = (cards: readonly PlayingCard[], set: readonly PlayingCard[]) =>
  cards.every((card) => set.includes(card));
const isSameSet = (cards: readonly PlayingCard[], set: readonly PlayingCard[]) =>
  cards.length === set.length && isSubset(cards, set);

/** The others sit around the table, with their hidden hands as fans of backs. */
function buildPlayers(input: Input): WorldNode[] {
  const { view, names, playerId, result } = input;
  const { seats } = layoutOf(input);
  return view.players.flatMap((id): WorldNode[] => {
    const places = seats[seatOf(input, id)];
    if (id === playerId || !places?.hand || !places.info) return [];
    const key = playerNodeId(input, id);
    const cards = view.hands[id]?.count ?? 0;
    const team = teamOf(view, id);
    const isPartner = getTeam(view.players, id) === getTeam(view.players, playerId);
    const name = markWinner(`${names[id] ?? id}${isPartner ? ' (partner)' : ''}`, id, result);
    const score = count(team?.score ?? 0, 'point');
    const opacity = view.activePlayer === id || result ? 1 : 0.65;
    const { rotation, scale, ...hand } = places.hand;
    return [
      {
        kind: 'group',
        id: key,
        ...hand,
        label: `${name}: ${count(cards, 'card')} in hand, ${score}`,
        opacity,
        children: [
          {
            kind: 'group',
            id: `${key}-cards`,
            // The cards face the middle of the table.
            rotation,
            ...(scale === undefined ? {} : { scale }),
            children: fanOfBacks(`${key}-back`, cards, {
              width: 56,
              height: 78,
              spread: 18,
              tilt: 4,
            }),
          },
        ],
      },
      {
        kind: 'group',
        id: `${key}-info`,
        ...places.info,
        opacity,
        children: [
          { line: 'name', text: name, y: -16, weight: 'bold' as const },
          { line: 'score', text: score, y: 16, weight: 'normal' as const },
        ].map(({ line, ...text }): WorldNode => ({
          kind: 'text',
          id: `${key}-${line}`,
          size: 17,
          maxWidth: 120,
          color: COLORS.text,
          ...text,
        })),
      },
    ];
  });
}

/** The open cards in the middle of the table. */
function buildTable(input: Input): WorldNode[] {
  const { view, interaction } = input;
  const { table, play, deal } = view;
  const { places, ...size } = fitCards(table.length, layoutOf(input).middle);
  // Only cards that can still be part of a set are useful.
  const open = getSets(input).filter((set) => isSubset(interaction, set));
  return table.map((card, index): CardNode => {
    const isMarked = interaction.includes(card);
    const isUsable = open.some((set) => set.includes(card));
    const isNew = play?.status === 'LEFT' && play.deal === deal && play.card === card;
    const color = isMarked ? COLORS.marked : isNew ? COLORS.played : null;
    return {
      kind: 'card',
      id: cardId(deal, card),
      label: getCardName(card),
      ...places[index],
      ...size,
      face: getCardFace(card),
      opacity: open.length > 0 && !isUsable ? 0.45 : 1,
      ...(color ? { outline: { color, width: 5 } } : {}),
      ...(isUsable ? { interaction: { select: { selected: isMarked } } } : {}),
    };
  });
}

/**
 * The card that a player plays lies in front of them, with the cards that it has taken so far. A
 * finished play leaves nothing: its cards go to the pile.
 */
function buildPlay(input: Input): WorldNode[] {
  const { pendingCommand, names, playerId } = input;
  const { play, deal } = input.view;
  const spotOf = (id: PlayerId) => layoutOf(input).seats[seatOf(input, id)]?.play;
  if (pendingCommand?.type === 'PLAY_CARD') {
    const spot = spotOf(playerId);
    if (!spot) return [];
    return [
      {
        kind: 'card',
        id: cardId(deal, pendingCommand.card),
        ...placeInSpot(spot, 0),
        ...SPOT_CARD,
        face: getCardFace(pendingCommand.card),
        opacity: 0.6,
      },
    ];
  }
  if (play?.status !== 'CHOOSING') return [];
  const spot = spotOf(play.playerId);
  if (!spot) return [];
  const name = names[play.playerId] ?? play.playerId;
  return [play.card, ...play.taken].map((card, index): CardNode => ({
    kind: 'card',
    id: cardId(play.deal, card),
    label: `${getCardName(card)}, ${index === 0 ? 'played' : 'taken'} by ${name}`,
    ...placeInSpot(spot, index),
    ...SPOT_CARD,
    face: getCardFace(card),
    ...(index === 0 ? { outline: { color: COLORS.played, width: 5 } } : {}),
  }));
}

/** The cards in a spot lie in a row away from the player's right hand. Cards on the side turn. */
function placeInSpot({ x, y, rotation }: Spot, index: number) {
  const angle = (rotation * Math.PI) / 180;
  return {
    x: x + Math.cos(angle) * SPOT_STEP * index,
    y: y + Math.sin(angle) * SPOT_STEP * index,
    // Players at the top and the bottom see the cards upright.
    rotation: Math.abs(rotation) === 90 ? rotation : 0,
  };
}

/** The cards that each team has taken, face down. */
function buildPiles(input: Input): WorldNode[] {
  const { view, names } = input;
  const { seats } = layoutOf(input);
  return view.teams.map(({ players, cards, tablas }, team): WorldNode => {
    const place = seats[getPileSeat(input, team)]?.pile ?? { x: 0, y: 0 };
    const who = players.map((id) => names[id] ?? id).join(' and ');
    const key = pileId(team);
    return {
      kind: 'group',
      id: key,
      ...place,
      label: `${who}: ${count(cards, 'card')} taken${tablas > 0 ? `, ${count(tablas, 'tabla')}` : ''}`,
      children: [
        ...[0, 1].map((layer): CardNode => ({
          kind: 'card',
          id: `${key}-back-${layer}`,
          ...(layer === 0 ? { rotation: -4 } : { x: 4, y: -4, rotation: 3 }),
          width: 52,
          height: 72,
          face: null,
          back: CARD_BACK,
          visible: cards > layer * 6,
        })),
        {
          kind: 'text',
          id: `${key}-count`,
          y: 50,
          text: `${cards} taken`,
          size: 14,
          color: COLORS.text,
        },
        {
          kind: 'text',
          id: `${key}-tablas`,
          y: -50,
          text: count(tablas, 'tabla'),
          size: 14,
          weight: 'bold',
          color: COLORS.marked,
          visible: tablas > 0,
        },
      ],
    };
  });
}

function buildHand(input: Input): { readonly node: ContainerNode; readonly height: number } {
  const { view, playerId, pendingCommand, screen, actions } = input;
  const played = pendingCommand?.type === 'PLAY_CARD' ? pendingCommand.card : null;
  const cards = sortByValue(view.hands[playerId]?.cards ?? []).filter((card) => card !== played);
  const isCompact = getScreenSize(screen) === 'compact';
  const size = isCompact ? { width: 56, height: 80 } : { width: 84, height: 118 };
  const canPlay = pendingCommand === null && actions.some(({ type }) => type === 'PLAY_CARD');
  return {
    height: size.height,
    node: {
      kind: 'container',
      id: 'hand',
      layout: 'row',
      gap: 6,
      height: size.height,
      overlap: true,
      children: cards.map((card): CardNode => ({
        kind: 'card',
        id: cardId(view.deal, card),
        label: getCardName(card),
        ...size,
        face: getCardFace(card),
        ...(canPlay ? { interaction: { activate: true } } : {}),
      })),
    },
  };
}

function sortByValue(cards: readonly PlayingCard[]): PlayingCard[] {
  return [...cards].sort((a, b) => getValue(a) - getValue(b) || (a < b ? -1 : 1));
}

function getInstruction(input: Input): string {
  const { view, playerId, names } = input;
  const { play } = view;
  if (view.activePlayer !== playerId) return describeStatus(input);
  return play?.status === 'CHOOSING'
    ? `Take cards that add up to ${getValue(play.card)}`
    : `Play a card, ${names[playerId] ?? playerId}`;
}

function describePlay({ view: { play }, names }: Input): string | null {
  if (!play) return null;
  const start = `${names[play.playerId] ?? play.playerId} played the ${getCardName(play.card)}`;
  const cards = count(play.taken.length, 'card');
  switch (play.status) {
    case 'CHOOSING':
      return play.taken.length === 0 ? null : `${start} and took ${cards} so far`;
    case 'LEFT':
      return `${start} and took nothing`;
    case 'TAKEN':
      return `${start} and took ${cards}`;
    case 'TABLA':
      return `${start} and took ${cards}. Tabla!`;
  }
}

/** The points of the last deal, until the first card of the next one. */
function describeLastDeal({ view, names }: Input): string | null {
  const { lastDeal, play, deal, activePlayer, teams } = view;
  if (!lastDeal || (play?.deal === deal && activePlayer !== null)) return null;
  const describe = ({ cardPoints, mostCards, tablas, total }: TeamScore) => {
    const parts = [`${cardPoints} for cards`];
    if (mostCards > 0) parts.push(`${mostCards} for the most cards`);
    if (tablas > 0) parts.push(`${tablas} for tablas`);
    return `${total} (${parts.join(', ')})`;
  };
  const list = teams.map(({ players }, index) => {
    const score = lastDeal[index];
    return `${players.map((id) => names[id] ?? id).join(' and ')}: ${score ? describe(score) : ''}`;
  });
  return `Last deal: ${list.join(' · ')}`;
}

function buildHeader(input: Input): ScreenNode[] {
  const maxWidth = Math.min(input.screen.width - 32, 640);
  const lastDeal = describeLastDeal(input);
  // A small screen has no room for both.
  const isCompact = getScreenSize(input.screen) === 'compact';
  const lastPlay = isCompact && lastDeal !== null ? null : describePlay(input);
  const lines = [
    { id: 'last-play', text: lastPlay, size: 17 },
    { id: 'last-deal', text: lastDeal, size: 15 },
  ];
  return [
    {
      kind: 'text',
      id: 'status',
      text: getInstruction(input),
      size: 22,
      weight: 'bold',
      color: COLORS.text,
    },
    ...lines.flatMap(({ id, text, size }): ScreenNode[] =>
      text === null ? [] : [{ kind: 'text', id, text, size, color: COLORS.text, maxWidth }],
    ),
  ];
}

function buildControls(input: Input): ScreenNode[] {
  const { view, playerId, interaction, pendingCommand } = input;
  const { play } = view;
  const team = teamOf(view, playerId);
  const tablas = team && team.tablas > 0 ? `, ${count(team.tablas, 'tabla')}` : '';
  const own: ScreenNode = {
    kind: 'text',
    id: 'own-score',
    text: `${count(team?.score ?? 0, 'point')}, ${team?.cards ?? 0} taken${tablas}`,
    size: 17,
    color: COLORS.text,
  };
  const isChoosing =
    play?.status === 'CHOOSING' && view.activePlayer === playerId && pendingCommand === null;
  if (!isChoosing) return [own];
  const canTake = getSets(input).some((set) => isSameSet(interaction, set));
  const take: InteractionBinding = { activate: true, ...(canTake ? {} : { disabled: true }) };
  return [
    own,
    { kind: 'button', id: 'take', text: 'Take', tone: 'primary', interaction: take },
    {
      kind: 'button',
      id: 'finish',
      text: play.taken.length === 0 ? 'Take nothing' : 'Finish',
      interaction: { activate: true },
    },
  ];
}

/** Returns the team that has taken a card that is gone, or `null`. */
function findTaker(input: Input, events: readonly Event[], nodeId: string): number | null {
  const found = /^card-(\d+)-(\w+)$/.exec(nodeId);
  if (!found) return null;
  const [, deal = '', card = ''] = found;
  const { view } = input;
  const rest = events.find(
    (event) => event.type === 'REST_TAKEN' && event.cards.includes(card as PlayingCard),
  );
  const { play } = view;
  const isOfPlay =
    play?.deal === Number(deal) && (play.card === card || play.taken.includes(card as PlayingCard));
  const taker = rest?.type === 'REST_TAKEN' ? rest.playerId : isOfPlay ? play.playerId : null;
  return taker === null ? null : getTeam(view.players, taker);
}

/**
 * Moves every card to its new place. Taken cards go to the pile of the team, and other cards appear
 * and disappear.
 */
function animate(
  events: readonly Event[],
  previous: GamePresentationModel,
  next: GamePresentationModel,
  input: Input,
): PresentationEffect {
  const { view, playerId } = input;
  const played = events.find((event) => event.type === 'CARD_PLAYED');
  const isCard = (node: WorldNode) => node.kind === 'card';
  const before = previous.world.children.filter(isCard);
  const after = next.world.children.filter(isCard);
  const isPlayed = (id: string) => played !== undefined && id.endsWith(`-${played.card}`);

  const settle = after.flatMap(({ id }): PresentationEffect[] => {
    if (findNode(previous, id)) return [{ kind: 'move', nodeId: id }];
    if (!isPlayed(id) || !played) return [{ kind: 'fade', nodeId: id }];
    // The own hand shows the card before the move, so only the cards of the others come here.
    return [{ kind: 'move', nodeId: id, from: playerNodeId(input, played.playerId) }];
  });
  const taken: PresentationEffect[] = [];
  const leave: PresentationEffect[] = [];
  for (const { id } of before) {
    if (findNode(next, id)) continue;
    const team = findTaker(input, events, id);
    if (team === null) leave.push({ kind: 'fade', nodeId: id });
    else taken.push({ kind: 'move', nodeId: id, to: pileId(team) });
  }
  const dealt = sortByValue(view.hands[playerId]?.cards ?? [])
    .map((card) => cardId(view.deal, card))
    .filter((id) => !findNode(previous, id));
  const tabla = events.find((event) => event.type === 'TABLA');
  return sequence(
    parallel(...settle, ...leave),
    // The cards stay a moment in front of the player, and then go to the pile together.
    ...(taken.length > 0 ? [{ kind: 'wait', duration: 250 } as const, parallel(...taken)] : []),
    ...(tabla
      ? [
          {
            kind: 'highlight',
            nodeId: pileId(getTeam(view.players, tabla.playerId)),
            duration: 900,
          } satisfies PresentationEffect,
        ]
      : []),
    stagger(
      60,
      dealt.map((nodeId) => ({ kind: 'fade', nodeId })),
    ),
  );
}

/** The marks need no `updateInteraction`, because every command of the player ends them. */
const adapter: GamePresentationAdapter<View, Command, Event, Marked> = {
  initialInteraction: [],

  buildScene(input) {
    const hand = buildHand(input);
    const { world, table } = layoutOf(input);
    const top = isWide(input) ? 62 : getScreenSize(input.screen) === 'compact' ? 112 : 88;
    return {
      world: {
        background: COLORS.background,
        camera: {
          bounds: world,
          insets: { top, right: 8, bottom: hand.height + 70, left: 8 },
        },
        children: [
          {
            kind: 'shape',
            id: 'table',
            x: table.x + table.width / 2,
            y: table.y + table.height / 2,
            form: {
              type: 'rectangle',
              width: table.width,
              height: table.height,
              radius: 18,
            },
            fill: COLORS.table,
          },
          ...buildPiles(input),
          ...buildPlayers(input),
          ...buildTable(input),
          ...buildPlay(input),
        ],
      },
      screen: {
        panels: [
          {
            kind: 'container',
            id: 'header',
            layout: 'column',
            anchor: 'top',
            margin: 10,
            gap: 6,
            children: buildHeader(input),
          },
          {
            kind: 'container',
            id: 'own',
            label: `Your hand, ${input.names[input.playerId] ?? input.playerId}`,
            layout: 'column',
            anchor: 'bottom',
            margin: 8,
            gap: 10,
            children: [
              {
                kind: 'container',
                id: 'controls',
                layout: 'row',
                gap: 12,
                height: 44,
                children: buildControls(input),
              },
              hand.node,
            ],
          },
        ],
      },
    };
  },

  mapIntent({ nodeId }, { view, actions, interaction }) {
    const command = actions.find((action) => {
      switch (action.type) {
        case 'PLAY_CARD':
          return nodeId === cardId(view.deal, action.card);
        case 'TAKE':
          return nodeId === 'take' && isSameSet(interaction, action.cards);
        case 'FINISH':
          return nodeId === 'finish';
      }
    });
    if (command) return { command };
    const card = view.table.find((open) => nodeId === cardId(view.deal, open));
    if (!card) return null;
    return {
      interaction: interaction.includes(card)
        ? interaction.filter((marked) => marked !== card)
        : [...interaction, card],
    };
  },

  mapEvents(events, { previous, next, input }) {
    return animate(events, previous, next, input);
  },
};

export default adapter;
