import {
  addStyles,
  createAnnouncer,
  describeTurn,
  h,
  KIT_STYLES,
} from '@boardgame-studio/renderer-kit-dom';
import { getHousesOf, HOUSES_PER_PLAYER, type Command, type Event, type View } from 'oware/rules';
import type { GameSound } from 'oware-shared';
import type { BrowserHost, HostMessage, RendererUpdate } from '@boardgame-studio/renderer-protocol';
import { STYLES } from './styles.js';

type PlayerId = string;
type Update = RendererUpdate<View, Command, Event>;

/** How long one seed takes to move to the next house, at the normal speed. */
const STEP = 160;
/** The most seeds drawn as dots in a house. More show only as the number. */
const MAX_DOTS = 15;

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

/** The board of one player: the status, the two rows of houses, and the two stores. */
export function createBoard(
  host: BrowserHost,
  send: (command: Command) => void,
  sound: Pick<GameSound, 'land' | 'capture'>,
): Board {
  const status = h('p', { class: 'ow-status' });
  const alert = h('p', { class: 'ow-alert', role: 'alert' });
  const top = h('div', { class: 'ow-row ow-far', role: 'group' });
  const bottom = h('div', { class: 'ow-row ow-near', role: 'group' });
  const topStore = h('div', { class: 'ow-store ow-far' });
  const bottomStore = h('div', { class: 'ow-store ow-near' });
  const board = h('div', { class: 'ow-board' }, topStore, top, bottom, bottomStore);
  const announcer = createAnnouncer();
  const root = h(
    'div',
    { class: 'ow', role: 'region', 'aria-label': host.label },
    status,
    alert,
    board,
    announcer.element,
  );
  addStyles(root, KIT_STYLES + STYLES);
  host.element.append(root);

  const houses = Array.from({ length: 2 * HOUSES_PER_PLAYER }, (_, house) =>
    h('button', {
      class: 'ow-house',
      type: 'button',
      'data-house': house,
      onclick: () => {
        choose(house);
      },
    }),
  );

  let update: Update | null = null;
  let pending: number | null = null;
  let isStopped = false;
  /** A function, because the animation reads it again after each wait. */
  const stopped = () => isStopped;
  /** The timer of the animation, so that `stop` can end it. */
  let timer: ReturnType<typeof setTimeout> | undefined;

  const nameOf = (id: PlayerId) => update?.names[id] ?? id;

  function choose(house: number): void {
    if (!update || pending !== null) return;
    const command = update.actions.find((action) => action.house === house);
    if (!command) return;
    pending = house;
    show(update.view.houses, update.view.captured);
    send(command);
  }

  /** The player who looks sits at the bottom. A watcher sees the first player there. */
  function seats(view: View): { readonly near: PlayerId; readonly far: PlayerId } {
    const [first = '', second = ''] = view.players;
    const near = view.players.includes(update?.playerId ?? '')
      ? (update?.playerId ?? first)
      : first;
    return { near, far: near === first ? second : first };
  }

  /** Shows these seeds. During sowing they differ from the view. */
  function show(counts: readonly number[], captured: Readonly<Record<PlayerId, number>>): void {
    const current = update;
    if (!current) return;
    const { view } = current;
    const { near, far } = seats(view);
    // Counterclockwise: the near row from left to right, and the far row from right to left.
    const nearHouses = getHousesOf(view.players, near);
    const farHouses = [...getHousesOf(view.players, far)].reverse();
    bottom.replaceChildren(...nearHouses.map((house) => houses[house] ?? ''));
    top.replaceChildren(...farHouses.map((house) => houses[house] ?? ''));
    bottom.setAttribute(
      'aria-label',
      near === current.playerId ? 'Your houses' : `Houses of ${nameOf(near)}`,
    );
    top.setAttribute('aria-label', `Houses of ${nameOf(far)}`);

    for (const [house, element] of houses.entries()) {
      const count = counts[house] ?? 0;
      const owner = nearHouses.includes(house) ? near : far;
      const isLegal = pending === null && current.actions.some((action) => action.house === house);
      const number = (house % HOUSES_PER_PLAYER) + 1;
      const whose = owner === current.playerId ? 'Your house' : `House of ${nameOf(owner)},`;
      element.setAttribute('aria-label', `${whose} ${String(number)}, ${plural(count, 'seed')}`);
      element.setAttribute('aria-disabled', String(!isLegal));
      element.classList.toggle('is-legal', isLegal);
      element.classList.toggle('is-pending', pending === house);
      element.replaceChildren(
        h(
          'span',
          { class: 'ow-dots', 'aria-hidden': 'true' },
          ...Array.from({ length: Math.min(count, MAX_DOTS) }, () =>
            h('span', { class: 'ow-dot' }),
          ),
        ),
        h('span', { class: 'ow-count', 'aria-hidden': 'true' }, String(count)),
      );
    }

    for (const [element, id] of [
      [bottomStore, near],
      [topStore, far],
    ] as const) {
      const isActive = current.activePlayers.includes(id);
      element.classList.toggle('is-active', isActive);
      element.classList.toggle('is-winner', current.result?.winners.includes(id) ?? false);
      element.replaceChildren(
        h('span', { class: 'ow-name' }, `${nameOf(id)}${id === current.playerId ? ' (you)' : ''}`),
        h('span', { class: 'ow-captured' }, plural(captured[id] ?? 0, 'seed')),
      );
    }
    status.textContent = describeTurn(current);
  }

  const wait = (milliseconds: number) =>
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, milliseconds);
    });

  /** Moves the seeds of the events one at a time, from the houses before the change. */
  async function animate(before: View, events: readonly Event[]): Promise<void> {
    const step = STEP / Math.max(host.getAnimationSpeed(), 0.1);
    if (step < 4) return;
    const counts = [...before.houses];
    const captured = { ...before.captured };
    for (const event of events) {
      if (stopped()) return;
      if (event.type === 'SEEDS_SOWN') {
        counts[event.house] = 0;
        houses[event.house]?.classList.add('is-source');
        show(counts, captured);
        for (const house of event.path) {
          await wait(step);
          if (stopped()) return;
          counts[house] = (counts[house] ?? 0) + 1;
          flash(house, 'is-receiving');
          sound.land();
          show(counts, captured);
        }
        houses[event.house]?.classList.remove('is-source');
      } else if (event.type === 'SEEDS_CAPTURED') {
        await wait(step * 2);
        if (stopped()) return;
        sound.capture();
        for (const house of event.houses) {
          counts[house] = 0;
          flash(house, 'is-captured');
        }
        captured[event.playerId] = (captured[event.playerId] ?? 0) + event.count;
        show(counts, captured);
      }
    }
    await wait(step);
  }

  function flash(house: number, name: string): void {
    const element = houses[house];
    if (!element) return;
    element.classList.remove(name);
    // Reading the size starts the animation again.
    element.getBoundingClientRect();
    element.classList.add(name);
  }

  /** The arrow keys move along the houses, as they lie on the screen. */
  board.addEventListener('keydown', (event) => {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
    const step = steps[event.key];
    const row = [bottom, top].find((element) => element.contains(document.activeElement));
    if (step === undefined || !row) return;
    const buttons = [...row.querySelectorAll<HTMLButtonElement>('button')];
    const index = buttons.findIndex((button) => button === document.activeElement);
    const next = buttons[index + step];
    if (!next) return;
    event.preventDefault();
    next.focus();
  });

  return {
    async receive(message) {
      if (message.type === 'refused') {
        pending = null;
        alert.textContent = message.refusal.message;
        if (update) show(update.view.houses, update.view.captured);
        return null;
      }
      const previous = update?.view ?? null;
      update = message;
      pending = null;
      alert.textContent = '';
      root.style.setProperty(
        '--step',
        `${String(STEP / Math.max(host.getAnimationSpeed(), 0.1))}ms`,
      );
      const said = message.events.map((event) =>
        describeEvent(event, nameOf, message.view.players),
      );
      if (message.result) said.push(describeTurn(message));
      if (said.length > 0) announcer.announce(said.join('. '));
      // After a jump, as in a replay, nothing moves: the board is simply as it is.
      if (previous && message.events.length > 0) await animate(previous, message.events);
      if (stopped()) return null;
      show(message.view.houses, message.view.captured);
      return message.revision;
    },
    stop() {
      isStopped = true;
      clearTimeout(timer);
      root.remove();
    },
  };
}
