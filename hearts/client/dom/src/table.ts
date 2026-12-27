import {
  addStyles,
  connectMoves,
  createAnnouncer,
  createPanel,
  describeTurn,
  h,
  KIT_STYLES,
  waitForTransitions,
} from '@boardgame-studio/renderer-kit-dom';
import type { PlayingCard } from '@boardgame-studio/plugin-playing-cards/core';
import {
  CARD_STYLES,
  createCard,
  createCardBack,
  getCardName,
} from '@boardgame-studio/plugin-playing-cards/dom';
import { PASS_SIZE, type Command, type Event, type PlayedCard, type View } from 'hearts/rules';
import type { BrowserHost, HostMessage, RendererUpdate } from '@boardgame-studio/renderer-protocol';
import { STYLES } from './styles.js';

type PlayerId = string;
type Update = RendererUpdate<View, Command, Event>;

/** The scores stay open on a screen at least this wide. */
const WIDE_SCREEN = '(min-width: 900px)';
/** How long a card takes to reach the table, and a trick to leave it, at the normal speed. */
const DURATION = 350;
/** The seats around the table, from the player who looks, in the order of play. */
const SEATS = ['bottom', 'left', 'top', 'right'] as const;
type Seat = (typeof SEATS)[number];

export interface Table {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

const plural = (count: number, word: string) => `${String(count)} ${word}${count === 1 ? '' : 's'}`;
const sameCards = (a: readonly PlayingCard[], b: ReadonlySet<PlayingCard>) =>
  a.length === b.size && a.every((card) => b.has(card));

/** What happened, in words, for the announcements. */
function describeEvent(event: Event, name: (id: PlayerId) => string): string | null {
  switch (event.type) {
    case 'PASS_CHOSEN':
      return `${name(event.playerId)} chose the cards to pass`;
    case 'CARDS_PASSED':
      return event.cards
        ? `${name(event.from)} passed ${event.cards.map(getCardName).join(', ')} to ${name(event.to)}`
        : null;
    case 'CARD_PLAYED':
      return `${name(event.playerId)} played the ${getCardName(event.card)}`;
    case 'TRICK_TAKEN':
      return `${name(event.playerId)} took the trick, with ${plural(event.points, 'point')}`;
    case 'ROUND_SCORED':
      return event.moonShooter
        ? `${name(event.moonShooter)} shot the moon`
        : `The round is over: ${Object.entries(event.points)
            .map(([id, points]) => `${name(id)} ${String(points)}`)
            .join(', ')}`;
    case 'ROUND_STARTED':
      return `Round ${String(event.round)} starts`;
  }
}

/** The table of one player: the status, the other players, the trick, the hand and the scores. */
export function createTable(
  host: BrowserHost,
  send: (command: Command) => void,
  /** Called when a full trick leaves the table. */
  onSweep: () => void,
): Table {
  const status = h('p', { class: 'ht-status' });
  const alert = h('p', { class: 'ht-alert', role: 'alert' });
  const passButton = h('button', {
    class: 'ht-pass',
    type: 'button',
    onclick: () => {
      pass();
    },
  });
  const head = h('div', { class: 'ht-head' }, status, alert, passButton);
  /** One element for each seat. */
  const bySeat = (make: (seat: Seat) => HTMLElement) =>
    ({
      bottom: make('bottom'),
      left: make('left'),
      top: make('top'),
      right: make('right'),
    }) satisfies Record<Seat, HTMLElement>;
  const seats = bySeat((seat) => h('div', { class: `ht-seat ht-${seat}` }));
  const slots = bySeat((seat) => h('div', { class: `ht-slot ht-slot-${seat}` }));
  const trick = h(
    'div',
    {
      class: 'ht-trick',
      'data-place': 'trick',
      role: 'group',
      'aria-label': 'Table',
      // A player who picked a card with the keys moves here, and plays it with Enter.
      tabindex: 0,
    },
    ...SEATS.map((seat) => slots[seat]),
  );
  const felt = h('div', { class: 'ht-felt' }, seats.top, seats.left, trick, seats.right);
  const hand = h('div', { class: 'ht-hand', role: 'group', 'aria-label': 'Your hand' });
  const scores = createPanel({ title: 'Scores', keepOpenWhen: WIDE_SCREEN });
  const announcer = createAnnouncer();
  const root = h(
    'div',
    { class: 'ht', role: 'region', 'aria-label': host.label },
    head,
    felt,
    hand,
    h('div', { class: 'ht-side' }, scores.element),
    announcer.element,
  );
  addStyles(root, KIT_STYLES + CARD_STYLES + STYLES);
  host.element.append(root);

  let update: Update | null = null;
  /** The cards that the player marked for the pass. */
  let marked = new Set<PlayingCard>();
  let isWaiting = false;
  let hasMissingBack = false;

  const nameOf = (id: PlayerId) => update?.names[id] ?? id;

  function sendOnce(command: Command): void {
    if (isWaiting) return;
    isWaiting = true;
    alert.textContent = '';
    send(command);
    render();
  }

  function play(card: string): void {
    const command = update?.actions.find(
      (action) => action.type === 'PLAY_CARD' && action.card === card,
    );
    if (command) sendOnce(command);
  }

  function pass(): void {
    const command = update?.actions.find(
      (action) => action.type === 'PASS_CARDS' && sameCards(action.cards, marked),
    );
    if (command) sendOnce(command);
  }

  function toggle(card: PlayingCard): void {
    if (isWaiting || update?.view.phase !== 'PASS' || !update.actions.length) return;
    const next = new Set(marked);
    if (next.has(card)) next.delete(card);
    else if (next.size < PASS_SIZE) next.add(card);
    marked = next;
    render();
  }

  const moves = connectMoves(root, {
    canMove: (thing, place) =>
      place === 'trick' &&
      !isWaiting &&
      (update?.actions.some((action) => action.type === 'PLAY_CARD' && action.card === thing) ??
        false),
    onMove: (thing) => {
      play(thing);
    },
  });

  hand.addEventListener('click', (event) => {
    const card = event.target instanceof Element ? event.target.closest('[data-card]') : null;
    if (card instanceof HTMLElement && update?.view.phase === 'PASS') {
      toggle(card.dataset.card as PlayingCard);
    }
  });
  hand.addEventListener('dblclick', (event) => {
    const card = event.target instanceof Element ? event.target.closest('[data-card]') : null;
    if (card instanceof HTMLElement && update?.view.phase === 'PLAY') {
      play(card.dataset.card ?? '');
    }
  });

  /** The players in the order of their seats, starting with the player who looks. */
  function seatsOf(view: View, playerId: PlayerId): readonly (readonly [Seat, PlayerId])[] {
    const start = Math.max(view.players.indexOf(playerId), 0);
    return SEATS.map(
      (seat, index) => [seat, view.players[(start + index) % view.players.length] ?? ''] as const,
    );
  }

  function describeStatus(current: Update): string {
    const { view } = current;
    if (current.result) return describeTurn(current);
    const isActive = view.activePlayers.includes(current.playerId);
    if (view.phase === 'PASS') {
      if (isActive && view.passing && !isWaiting) {
        const left = PASS_SIZE - marked.size;
        return left > 0
          ? `Choose ${plural(left, 'more card')} to pass to ${nameOf(view.passing.to)}.`
          : `Pass these cards to ${nameOf(view.passing.to)}.`;
      }
      const waiting = view.activePlayers.filter((id) => id !== current.playerId).map(nameOf);
      return waiting.length > 0 ? `Waiting for ${waiting.join(', ')} to pass.` : '';
    }
    if (isActive) return 'Your turn. Drag a card to the table, or tap it twice.';
    return describeTurn(current);
  }

  function back(): HTMLElement {
    return createCardBack(host.assets, {
      onMissing: (asset) => {
        if (hasMissingBack) return;
        hasMissingBack = true;
        host.reportNotice(`Hearts has no image "${asset}".`);
      },
    });
  }

  /** Draws the table. `shownTrick` replaces the trick while a finished trick leaves. */
  function render(shownTrick?: readonly PlayedCard[]): void {
    const current = update;
    if (!current) return;
    const { view } = current;
    status.textContent = describeStatus(current);

    const canPass =
      view.phase === 'PASS' && current.actions.length > 0 && !isWaiting && view.passing !== null;
    passButton.hidden = !canPass;
    passButton.disabled = marked.size !== PASS_SIZE;
    passButton.textContent = view.passing
      ? `Pass ${plural(PASS_SIZE, 'card')} to ${nameOf(view.passing.to)}`
      : 'Pass';

    const order = seatsOf(view, current.playerId);
    const cards = shownTrick ?? view.trick;
    for (const [seat, id] of order) {
      const played = cards.find((entry) => entry.playerId === id);
      slots[seat].replaceChildren(...(played ? [createCard(played.card)] : []));
      slots[seat].dataset.player = id;
      // The player who looks has their hand there. Someone who watches sees one more seat.
      if (id === current.playerId) continue;
      const count = view.hands[id]?.count ?? 0;
      seats[seat].classList.toggle('is-active', view.activePlayers.includes(id));
      seats[seat].replaceChildren(
        h('span', { class: 'ht-back' }, count > 0 ? back() : null),
        h('span', { class: 'ht-name' }, nameOf(id)),
        h(
          'span',
          { class: 'ht-count' },
          `${plural(count, 'card')} · ${plural(view.roundPoints[id] ?? 0, 'point')}`,
        ),
      );
    }

    const isWatching = !view.players.includes(current.playerId);
    const own = view.hands[current.playerId]?.cards ?? [];
    const legal = new Set(
      current.actions.flatMap((action) => (action.type === 'PLAY_CARD' ? [action.card] : [])),
    );
    const received = new Set(view.received?.cards ?? []);
    hand.setAttribute(
      'aria-label',
      isWatching ? `The hand of ${nameOf(order[0]?.[1] ?? '')}` : 'Your hand',
    );
    hand.replaceChildren(
      ...(isWatching ? [seats.bottom] : []),
      ...own.map((card) => {
        const canPlay = view.phase === 'PLAY' && legal.has(card) && !isWaiting;
        const element = createCard(card, {
          tag: 'button',
          attributes: {
            'data-thing': canPlay ? card : null,
            'aria-pressed': view.phase === 'PASS' ? String(marked.has(card)) : null,
            'aria-disabled':
              view.phase === 'PLAY' ? String(!canPlay) : String(!canPass && !marked.has(card)),
          },
        });
        element.classList.toggle('is-legal', canPlay);
        element.classList.toggle('is-marked', marked.has(card));
        element.classList.toggle('is-received', received.has(card) && own.length === 13);
        return element;
      }),
    );
    hand.style.setProperty('--count', String(Math.max(own.length, 1)));

    scores.show(
      h(
        'table',
        { class: 'ht-scores' },
        h(
          'thead',
          {},
          h('tr', {}, h('th', {}, 'Player'), h('th', {}, 'Round'), h('th', {}, 'Total')),
        ),
        h(
          'tbody',
          {},
          ...view.players.map((id) =>
            h(
              'tr',
              { class: current.result?.winners.includes(id) ? 'is-winner' : '' },
              h('td', {}, `${nameOf(id)}${id === current.playerId ? ' (you)' : ''}`),
              h('td', {}, String(view.roundPoints[id] ?? 0)),
              h('td', {}, String(view.scores[id] ?? 0)),
            ),
          ),
        ),
      ),
      h(
        'p',
        { class: 'ht-note' },
        `Round ${String(view.round)}. The match ends at ${String(view.target)} ${view.target === 1 ? 'point' : 'points'}, and the lowest score wins.`,
        view.heartsBroken ? ' Hearts are broken.' : '',
      ),
    );
    moves.refresh();
  }

  return {
    async receive(message) {
      if (message.type === 'refused') {
        isWaiting = false;
        alert.textContent = message.refusal.message;
        render();
        return null;
      }
      const previous = update?.view ?? null;
      update = message;
      isWaiting = false;
      alert.textContent = '';
      moves.pick(null);
      if (message.view.phase !== 'PASS' || !message.actions.length) marked = new Set();
      const said = message.events
        .map((event) => describeEvent(event, nameOf))
        .filter((text) => text !== null);
      if (message.result) said.push(describeTurn(message));
      if (said.length > 0) announcer.announce(said.join('. '));
      root.style.setProperty(
        '--duration',
        `${String(DURATION / Math.max(host.getAnimationSpeed(), 0.1))}ms`,
      );
      const taken = message.events.some((event) => event.type === 'TRICK_TAKEN');
      // After a jump, as in a replay, nothing moves: the table is simply as it is.
      if (previous && message.events.length > 0) {
        const before = new Set(previous.trick.map(({ card }) => card));
        if (taken && message.view.lastTrick) {
          // The full trick stays a moment, and then goes to the player who took it.
          render(message.view.lastTrick.cards);
          markNew(before);
          await waitForTransitions(root, 1500);
          const winner = seatsOf(message.view, message.playerId).find(
            ([, id]) => id === message.view.lastTrick?.winner,
          );
          trick.dataset.takenBy = winner?.[0] ?? '';
          onSweep();
          trick.classList.add('is-taken');
          await waitForTransitions(root, 1500);
          trick.classList.remove('is-taken');
        } else {
          render();
          markNew(before);
          await waitForTransitions(root, 1500);
        }
      }
      render();
      return message.revision;
    },
    stop() {
      moves.stop();
      scores.stop();
      root.remove();
    },
  };

  /** Lets the cards that were not on the table before come in. */
  function markNew(before: ReadonlySet<string>): void {
    for (const element of trick.querySelectorAll<HTMLElement>('[data-card]')) {
      if (!before.has(element.dataset.card ?? '')) element.classList.add('is-new');
    }
  }
}
