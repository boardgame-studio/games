import {
  addStyles,
  createAnnouncer,
  createImage,
  describeTurn,
  h,
  KIT_STYLES,
} from '@boardgame-studio/renderer-kit-dom';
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
import { getSeatColors } from './colors.js';
import { STYLES } from './styles.js';

type PlayerId = string;
type Update = RendererUpdate<View, Command, Event>;

/** How long a piece takes to move, at the normal speed. */
const DURATION = 400;
/** The board is a cross on a grid of 11 x 11 cells. */
const SIZE = 11;
const MIDDLE = 5;
const PLACES = ['1st', '2nd', '3rd', '4th'];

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

/** The key of the place that a piece of a seat is on. */
function placeKey(seat: number, steps: Steps, piece: number): string {
  if (steps === YARD) return `yard-${String(seat)}-${String(piece)}`;
  return isInGoal(steps)
    ? `goal-${String(seat)}-${String(steps - TRACK_LENGTH)}`
    : `field-${String(getField(seat, steps))}`;
}

/** The places that a piece passes and reaches with a roll, without the place where it stands. */
function pathKeys(seat: number, steps: Steps, roll: number, piece: number): string[] {
  if (steps === YARD) return [placeKey(seat, 0, piece)];
  return Array.from({ length: roll }, (_item, index) => placeKey(seat, steps + index + 1, piece));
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

/** The board of one player: the status, the players, the board with the die, and the pieces. */
export function createBoard(
  host: BrowserHost,
  send: (command: Command) => void,
  sound: Pick<GameSound, 'land' | 'capture'>,
): Board {
  const status = h('p', { class: 'nl-status' });
  const alert = h('p', { class: 'nl-alert', role: 'alert' });
  const players = h('ol', { class: 'nl-players', 'aria-label': 'Players' });
  const die = h('button', {
    class: 'nl-die',
    type: 'button',
    onclick: () => {
      const roll = update?.actions.find(({ type }) => type === 'ROLL');
      if (roll) sendOnce(roll);
    },
  });
  const grid = h('div', { class: 'nl-grid', role: 'group', 'aria-label': 'Board' });
  const announcer = createAnnouncer();
  const root = h(
    'div',
    { class: 'nl', role: 'region', 'aria-label': host.label },
    h('div', { class: 'nl-head' }, status, alert),
    h('div', { class: 'nl-main' }, h('div', { class: 'nl-board' }, grid), players),
    announcer.element,
  );
  addStyles(root, KIT_STYLES + STYLES);
  host.element.append(root);

  /** Every place of the board by its key. */
  const places = new Map<string, HTMLElement>();
  function addPlace(key: string, { row, column }: Cell, className: string): void {
    const place = h('div', {
      class: `nl-place ${className}`,
      'data-place': key,
      style: `grid-area: ${String(row + 1)} / ${String(column + 1)}`,
    });
    places.set(key, place);
    grid.append(place);
  }
  for (let field = 0; field < TRACK_LENGTH; field++) {
    const seat = field % QUARTER_LENGTH === 0 ? field / QUARTER_LENGTH : null;
    addPlace(
      `field-${String(field)}`,
      trackCell(field),
      seat === null ? 'nl-field' : `nl-field nl-start nl-seat-${String(seat)}`,
    );
  }
  for (let seat = 0; seat < SEATS; seat++) {
    for (let index = 0; index < PIECES; index++) {
      addPlace(
        `goal-${String(seat)}-${String(index)}`,
        goalCell(seat, index),
        `nl-goal nl-seat-${String(seat)}`,
      );
      addPlace(
        `yard-${String(seat)}-${String(index)}`,
        yardCell(seat, index),
        `nl-yard nl-seat-${String(seat)}`,
      );
    }
  }
  die.style.gridArea = `${String(MIDDLE + 1)} / ${String(MIDDLE + 1)}`;
  grid.append(die);

  let update: Update | null = null;
  let isWaiting = false;
  let hasMissingDie = false;

  const nameOf = (id: PlayerId) => update?.names[id] ?? id;

  function sendOnce(command: Command): void {
    if (isWaiting) return;
    isWaiting = true;
    alert.textContent = '';
    send(command);
    render();
  }

  function showPath(keys: readonly string[]): void {
    const target = keys.at(-1);
    for (const [key, place] of places) {
      place.classList.toggle('is-path', keys.includes(key));
      place.classList.toggle('is-target', key === target);
    }
  }

  function describeStatus(current: Update): string {
    const { view, playerId } = current;
    if (current.result || view.activePlayer !== playerId) return describeTurn(current);
    if (isWaiting) return '';
    if (view.roll === null) {
      // The last roll is the own one only within the same turn: after a six, or a failed try.
      if (view.lastRoll?.playerId !== playerId) return 'Your turn. Roll the die.';
      return view.rollsLeft > 1
        ? `Roll again. ${String(view.rollsLeft)} tries left.`
        : 'Roll again.';
    }
    return `You rolled a ${String(view.roll)}. Move a marked piece.`;
  }

  function dieImage(value: number): HTMLElement {
    return createImage(host.assets, `die-${String(value)}`, {
      alt: '',
      onMissing: (asset) => {
        if (hasMissingDie) return;
        hasMissingDie = true;
        host.reportNotice(`Ne ljuti se čoveče has no image "${asset}".`);
      },
    });
  }

  function render(): void {
    const current = update;
    if (!current) return;
    const { view, playerId } = current;
    status.textContent = describeStatus(current);
    const colors = getSeatColors(view.players, current.colors);
    colors.forEach(({ value }, seat) => {
      root.style.setProperty(`--seat-${String(seat)}`, value);
    });
    showPath([]);

    const canRoll = !isWaiting && current.actions.some(({ type }) => type === 'ROLL');
    const shown = view.roll ?? view.lastRoll?.value ?? null;
    die.replaceChildren(
      shown === null ? h('span', { class: 'nl-die-blank' }, '?') : dieImage(shown),
    );
    die.disabled = !canRoll;
    die.classList.toggle('is-ready', canRoll);
    die.setAttribute(
      'aria-label',
      canRoll
        ? 'Roll the die'
        : shown === null
          ? 'The die'
          : `The die shows ${String(shown)}${view.lastRoll ? `, rolled by ${nameOf(view.lastRoll.playerId)}` : ''}`,
    );

    const movable = new Set(
      isWaiting
        ? []
        : current.actions.flatMap((action) => (action.type === 'MOVE' ? [action.piece] : [])),
    );
    for (const place of places.values()) place.replaceChildren();
    for (const id of view.players) {
      const seat = getSeat(view.players, id);
      const owned = view.pieces[id] ?? [];
      owned.forEach((steps, piece) => {
        const canMove = id === playerId && movable.has(piece) && view.roll !== null;
        const roll = view.roll ?? 0;
        const path = canMove ? pathKeys(seat, steps, roll, piece) : [];
        const button = h('button', {
          class: `nl-piece nl-seat-${String(seat)}${canMove ? ' is-movable' : ''}`,
          type: 'button',
          'data-piece': `${id}:${String(piece)}`,
          'aria-disabled': String(!canMove),
          'aria-label': `${nameOf(id)}, piece ${String(piece + 1)}, ${describePlace(steps)}${canMove ? `. Moves ${String(roll)}` : ''}`,
          onclick: () => {
            if (canMove) sendOnce({ type: 'MOVE', piece });
          },
          onpointerenter: () => {
            showPath(path);
          },
          onpointerleave: () => {
            showPath([]);
          },
          onfocus: () => {
            showPath(path);
          },
          onblur: () => {
            showPath([]);
          },
        });
        places.get(placeKey(seat, steps, piece))?.append(button);
      });
    }

    players.replaceChildren(
      ...view.players.map((id) => {
        const seat = getSeat(view.players, id);
        const place = view.finished.indexOf(id);
        return h(
          'li',
          {
            class: `nl-player nl-seat-${String(seat)}${view.activePlayer === id ? ' is-active' : ''}`,
            'aria-current': view.activePlayer === id ? 'true' : null,
          },
          h('span', { class: 'nl-dot', 'aria-hidden': 'true' }),
          h('span', { class: 'nl-name' }, `${nameOf(id)}${id === playerId ? ' (you)' : ''}`),
          h(
            'span',
            { class: 'nl-info' },
            place >= 0
              ? `${PLACES[place] ?? ''} place`
              : `${colors[seat]?.name.toLowerCase() ?? ''} · ${String((view.pieces[id] ?? []).filter(isInGoal).length)} of ${String(PIECES)} home`,
          ),
        );
      }),
    );
  }

  /** The place of every piece on the screen, to move it from there after a change. */
  function measure(): Map<string, DOMRect> {
    return new Map(
      [...grid.querySelectorAll<HTMLElement>('[data-piece]')].map((piece) => [
        piece.dataset.piece ?? '',
        piece.getBoundingClientRect(),
      ]),
    );
  }

  return {
    async receive(message) {
      if (message.type === 'refused') {
        isWaiting = false;
        alert.textContent = message.refusal.message;
        render();
        return null;
      }
      const hasPrevious = update !== null;
      update = message;
      isWaiting = false;
      alert.textContent = '';
      const said = message.events.map((event) => describeEvent(event, nameOf));
      if (message.result) said.push(describeTurn(message));
      if (said.length > 0) announcer.announce(said.join('. '));
      const before = measure();
      render();
      // After a jump, as in a replay, nothing moves: the board is simply as it is.
      if (!hasPrevious || message.events.length === 0) return message.revision;
      const land = () => {
        if (!message.events.some(({ type }) => type === 'PIECE_MOVED')) return;
        const hasCapture = message.events.some(({ type }) => type === 'PIECE_CAPTURED');
        if (hasCapture) sound.capture();
        else sound.land();
      };
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        land();
        return message.revision;
      }
      const duration = DURATION / Math.max(host.getAnimationSpeed(), 0.1);
      // Only these animations matter: the marks of movable pieces pulse without end.
      const moving: Animation[] = [];
      if (message.events.some(({ type }) => type === 'DIE_ROLLED')) {
        moving.push(
          die.animate([{ transform: 'rotate(-90deg) scale(0.6)' }, { transform: 'none' }], {
            duration: duration / 2,
          }),
        );
      }
      // Each piece slides from its old place to the new one.
      for (const piece of grid.querySelectorAll<HTMLElement>('[data-piece]')) {
        const from = before.get(piece.dataset.piece ?? '');
        if (!from) continue;
        const to = piece.getBoundingClientRect();
        const dx = from.left - to.left;
        const dy = from.top - to.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        moving.push(
          piece.animate(
            [{ transform: `translate(${String(dx)}px, ${String(dy)}px)` }, { transform: 'none' }],
            { duration, easing: 'ease-in-out' },
          ),
        );
      }
      // A replaced element cancels its animation, which is an end too.
      await Promise.allSettled(moving.map((animation) => animation.finished));
      if (update === message) land();
      return message.revision;
    },
    stop() {
      root.remove();
    },
  };
}
