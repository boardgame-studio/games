import {
  addStyles,
  createAnnouncer,
  h,
  KIT_STYLES,
  waitForTransitions,
} from '@boardgame-studio/renderer-kit-dom';
import type { Command, MarkPlaced, View } from 'tic-tac-toe/rules';
import type { BrowserHost, HostMessage, RendererUpdate } from '@boardgame-studio/renderer-protocol';
import { STYLES } from './styles.js';

type PlayerId = string;
type Update = RendererUpdate<View, Command, MarkPlaced>;

/** The first player uses X, and the second uses O. */
const MARKS = ['X', 'O'] as const;
/** How long a new mark takes to appear, at the normal speed. */
const DURATION = 250;
const SIZE = 3;

export interface Board {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, MarkPlaced>) => Promise<number | null>;
  readonly stop: () => void;
}

const markOf = (view: View, playerId: PlayerId) => MARKS[view.players.indexOf(playerId)] ?? '?';
const placeOf = (cell: number) =>
  `row ${String(Math.floor(cell / SIZE) + 1)}, column ${String((cell % SIZE) + 1)}`;

/** The status line above the board: whose turn it is, or how the match ended. */
export function describeStatus(update: Update): string {
  const name = (id: PlayerId) => update.names[id] ?? id;
  if (update.result) {
    const [winner] = update.result.winners;
    if (winner === undefined) return 'A draw.';
    return winner === update.playerId ? 'You win!' : `${name(winner)} wins.`;
  }
  const [active] = update.activePlayers;
  if (active === undefined) return '';
  if (active === update.playerId) return `Your turn. You play ${markOf(update.view, active)}.`;
  return `${name(active)} plays ${markOf(update.view, active)}.`;
}

/** The board of one player: the status, the nine cells and the two players. */
export function createBoard(host: BrowserHost, send: (command: Command) => void): Board {
  const status = h('p', { class: 'ttt-status', 'aria-live': 'off' });
  const alert = h('p', { class: 'ttt-alert', role: 'alert' });
  const cells = Array.from({ length: SIZE * SIZE }, (_, cell) =>
    h('button', {
      class: 'ttt-cell',
      type: 'button',
      'data-cell': cell,
      onclick: () => {
        choose(cell);
      },
    }),
  );
  const grid = h('div', { class: 'ttt-grid', role: 'group', 'aria-label': 'Board' }, ...cells);
  const players = h('ul', { class: 'ttt-players', 'aria-label': 'Players' });
  const announcer = createAnnouncer();
  const root = h(
    'div',
    { class: 'ttt', role: 'region', 'aria-label': host.label },
    status,
    alert,
    grid,
    players,
    announcer.element,
  );
  addStyles(root, KIT_STYLES + STYLES);
  host.element.append(root);

  let update: Update | null = null;
  /** The cell that the player chose, until the core answers. */
  let pending: number | null = null;

  function choose(cell: number): void {
    if (!update || pending !== null) return;
    const command = update.actions.find((action) => action.cell === cell);
    if (!command) return;
    pending = cell;
    render();
    send(command);
  }

  /** The arrow keys move the focus between the cells, as in a grid. */
  grid.addEventListener('keydown', (event) => {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -SIZE,
      ArrowDown: SIZE,
    };
    const step = steps[event.key];
    const from = cells.findIndex((cell) => cell === document.activeElement);
    if (step === undefined || from < 0) return;
    const row = Math.floor(from / SIZE);
    const to = from + step;
    const stays = Math.abs(step) === SIZE || Math.floor(to / SIZE) === row;
    if (to < 0 || to >= cells.length || !stays) return;
    event.preventDefault();
    cells[to]?.focus();
  });

  function render(): void {
    const current = update;
    if (!current) return;
    const { view } = current;
    status.textContent = describeStatus(current);
    const ownMark = markOf(view, current.playerId);
    cells.forEach((element, cell) => {
      const owner = view.board[cell] ?? null;
      const isLegal = pending === null && current.actions.some((action) => action.cell === cell);
      const shown = owner !== null ? markOf(view, owner) : pending === cell ? ownMark : '';
      element.textContent = shown;
      element.dataset.mark = shown;
      element.classList.toggle('is-legal', isLegal);
      element.classList.toggle('is-pending', owner === null && pending === cell);
      element.classList.toggle('is-winning', view.winningLine?.includes(cell) ?? false);
      element.dataset.preview = isLegal ? ownMark : '';
      // A cell that cannot be chosen stays in the tab order, so the keys can still move across it.
      element.setAttribute('aria-disabled', String(!isLegal));
      const content =
        owner !== null ? `${markOf(view, owner)} of ${current.names[owner] ?? owner}` : 'empty';
      element.setAttribute('aria-label', `${placeOf(cell)}, ${content}`);
    });
    players.replaceChildren(
      ...view.players.map((id) =>
        h(
          'li',
          {
            class: [
              'ttt-player',
              current.activePlayers.includes(id) && 'is-active',
              current.result?.winners.includes(id) && 'is-winner',
            ]
              .filter(Boolean)
              .join(' '),
            'data-mark': markOf(view, id),
          },
          `${markOf(view, id)} ${current.names[id] ?? id}${id === current.playerId ? ' (you)' : ''}`,
        ),
      ),
    );
  }

  return {
    async receive(message) {
      if (message.type === 'refused') {
        pending = null;
        alert.textContent = message.refusal.message;
        render();
        return null;
      }
      const previous = update?.view ?? null;
      update = message;
      pending = null;
      alert.textContent = '';
      for (const element of cells) element.classList.remove('is-new');
      // After a jump, as in a replay, nothing appears: the board is simply as it is.
      if (previous && message.events.length > 0) {
        message.view.board.forEach((owner, cell) => {
          if (owner !== null && previous.board[cell] === null) cells[cell]?.classList.add('is-new');
        });
      }
      const said = message.events.map(
        ({ playerId, cell }) =>
          `${message.names[playerId] ?? playerId} placed ${markOf(message.view, playerId)} in ${placeOf(cell)}`,
      );
      if (message.result) said.push(describeStatus(message));
      if (said.length > 0) announcer.announce(said.join('. '));
      root.style.setProperty(
        '--duration',
        `${String(DURATION / Math.max(host.getAnimationSpeed(), 0.1))}ms`,
      );
      render();
      await waitForTransitions(root, 1000);
      return message.revision;
    },
    stop() {
      root.remove();
    },
  };
}
