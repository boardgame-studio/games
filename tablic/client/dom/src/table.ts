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
import {
  getTeam,
  getValue,
  type Command,
  type Event,
  type TeamScore,
  type View,
} from 'tablic/rules';
import type { BrowserHost, HostMessage, RendererUpdate } from '@boardgame-studio/renderer-protocol';
import { STYLES } from './styles.js';

type PlayerId = string;
type Update = RendererUpdate<View, Command, Event>;

/** The scores stay open on a screen at least this wide. */
const WIDE_SCREEN = '(min-width: 900px)';
/** How long cards take to come and go, at the normal speed. */
const DURATION = 350;

export interface Table {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

const plural = (count: number, word: string) => `${String(count)} ${word}${count === 1 ? '' : 's'}`;
const listCards = (cards: readonly PlayingCard[]) => cards.map(getCardName).join(', ');
const byValue = (cards: readonly PlayingCard[]) =>
  [...cards].sort((a, b) => getValue(a) - getValue(b) || (a < b ? -1 : 1));

/** What happened, in words, for the announcements. */
function describeEvent(event: Event, name: (id: PlayerId) => string): string {
  switch (event.type) {
    case 'CARD_PLAYED':
      return `${name(event.playerId)} played the ${getCardName(event.card)}`;
    case 'CARDS_TAKEN':
      return `${name(event.playerId)} took ${listCards(event.cards)}`;
    case 'TABLA':
      return `Tabla for ${name(event.playerId)}!`;
    case 'HANDS_DEALT':
      return `New hands of ${plural(event.count, 'card')}`;
    case 'REST_TAKEN':
      return `${name(event.playerId)} gets the last ${plural(event.cards.length, 'card')} of the table`;
    case 'DEAL_SCORED':
      return 'The deal is over';
    case 'DEAL_STARTED':
      return `A new deal. ${name(event.dealer)} deals`;
  }
}

/** The points of a deal in words, such as "5 (2 for cards, 3 for the most cards)". */
function describeScore({ cardPoints, mostCards, tablas, total }: TeamScore): string {
  const parts = [`${String(cardPoints)} for cards`];
  if (mostCards > 0) parts.push(`${String(mostCards)} for the most cards`);
  if (tablas > 0) parts.push(`${String(tablas)} for tablas`);
  return `${String(total)} (${parts.join(', ')})`;
}

/**
 * The table of one player: the status, the other players, the open cards, the card in play with
 * the sets that it can take, the hand, and the scores.
 */
export function createTable(host: BrowserHost, send: (command: Command) => void): Table {
  const status = h('p', { class: 'tb-status' });
  const lastPlay = h('p', { class: 'tb-last' });
  const alert = h('p', { class: 'tb-alert', role: 'alert' });
  const choices = h('div', { class: 'tb-choices', role: 'group', 'aria-label': 'Sets to take' });
  const head = h('div', { class: 'tb-head' }, status, lastPlay, alert, choices);
  const others = h('div', { class: 'tb-others' });
  const play = h('div', { class: 'tb-play', 'aria-label': 'Card in play', role: 'group' });
  const open = h('div', {
    class: 'tb-open',
    'data-place': 'table',
    role: 'group',
    'aria-label': 'Table',
    // A player who picked a card with the keys moves here, and plays it with Enter.
    tabindex: 0,
  });
  const felt = h('div', { class: 'tb-felt' }, play, open);
  const hand = h('div', { class: 'tb-hand', role: 'group', 'aria-label': 'Your hand' });
  const scores = createPanel({ title: 'Scores', keepOpenWhen: WIDE_SCREEN });
  const announcer = createAnnouncer();
  const root = h(
    'div',
    { class: 'tb', role: 'region', 'aria-label': host.label },
    head,
    others,
    felt,
    hand,
    h('div', { class: 'tb-side' }, scores.element),
    announcer.element,
  );
  addStyles(root, KIT_STYLES + CARD_STYLES + STYLES);
  host.element.append(root);

  let update: Update | null = null;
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

  function playCard(card: string): void {
    const command = update?.actions.find(
      (action) => action.type === 'PLAY_CARD' && action.card === card,
    );
    if (command) sendOnce(command);
  }

  const moves = connectMoves(root, {
    canMove: (thing, place) =>
      place === 'table' &&
      !isWaiting &&
      (update?.actions.some((action) => action.type === 'PLAY_CARD' && action.card === thing) ??
        false),
    onMove: (thing) => {
      playCard(thing);
    },
  });

  hand.addEventListener('dblclick', (event) => {
    const card = event.target instanceof Element ? event.target.closest('[data-card]') : null;
    if (card instanceof HTMLElement) playCard(card.dataset.card ?? '');
  });

  /** Marks the cards of a set on the table while the player points at its button. */
  function hint(cards: readonly PlayingCard[]): void {
    for (const element of open.querySelectorAll<HTMLElement>('[data-card]')) {
      element.classList.toggle('is-hinted', cards.includes(element.dataset.card as PlayingCard));
    }
  }

  function back(): HTMLElement {
    return createCardBack(host.assets, {
      onMissing: (asset) => {
        if (hasMissingBack) return;
        hasMissingBack = true;
        host.reportNotice(`Tablić has no image "${asset}".`);
      },
    });
  }

  function describeStatus(current: Update): string {
    const { view, playerId } = current;
    if (current.result || view.activePlayer !== playerId) return describeTurn(current);
    if (isWaiting) return '';
    return view.play?.status === 'CHOOSING'
      ? `Take cards that add up to ${String(getValue(view.play.card))}.`
      : 'Your turn. Drag a card to the table, or tap it twice.';
  }

  function describePlay({ view }: Update): string {
    const { play } = view;
    if (!play) return '';
    const start = `${nameOf(play.playerId)} played the ${getCardName(play.card)}`;
    const cards = plural(play.taken.length, 'card');
    switch (play.status) {
      case 'CHOOSING':
        return play.taken.length === 0 ? `${start}.` : `${start} and took ${cards} so far.`;
      case 'LEFT':
        return `${start} and took nothing.`;
      case 'TAKEN':
        return `${start} and took ${cards}.`;
      case 'TABLA':
        return `${start} and took ${cards}. Tabla!`;
    }
  }

  function renderChoices(current: Update): void {
    const sets = isWaiting
      ? []
      : current.actions.flatMap((action) => (action.type === 'TAKE' ? [action] : []));
    const finish = isWaiting ? undefined : current.actions.find(({ type }) => type === 'FINISH');
    choices.replaceChildren(
      ...sets.map((command) =>
        h(
          'button',
          {
            class: 'tb-set',
            type: 'button',
            'aria-label': `Take ${listCards(command.cards)}`,
            onclick: () => {
              sendOnce(command);
            },
            onpointerenter: () => {
              hint(command.cards);
            },
            onpointerleave: () => {
              hint([]);
            },
            onfocus: () => {
              hint(command.cards);
            },
            onblur: () => {
              hint([]);
            },
          },
          h('span', { class: 'tb-set-word', 'aria-hidden': 'true' }, 'Take'),
          ...byValue(command.cards).map((card) => createCard(card)),
        ),
      ),
      ...(finish
        ? [
            h(
              'button',
              {
                class: 'tb-finish',
                type: 'button',
                onclick: () => {
                  sendOnce(finish);
                },
              },
              current.view.play?.taken.length ? 'Finish' : 'Take nothing',
            ),
          ]
        : []),
    );
  }

  function render(): void {
    const current = update;
    if (!current) return;
    const { view, playerId } = current;
    status.textContent = describeStatus(current);
    lastPlay.textContent = describePlay(current);
    renderChoices(current);

    // The others in the order of play after the player who looks.
    const start = Math.max(view.players.indexOf(playerId), 0);
    const order = view.players.map(
      (_, index) => view.players[(start + index) % view.players.length] ?? '',
    );
    const ownTeam = getTeam(view.players, playerId);
    const isWatching = !view.players.includes(playerId);
    const seat = (id: PlayerId) => {
      const count = view.hands[id]?.count ?? 0;
      const team = view.teams[getTeam(view.players, id)];
      const isPartner = !isWatching && getTeam(view.players, id) === ownTeam;
      return h(
        'div',
        {
          class: `tb-seat${view.activePlayer === id ? ' is-active' : ''}`,
          'data-player': id,
        },
        h('span', { class: 'tb-backs' }, ...Array.from({ length: count }, () => back())),
        h('span', { class: 'tb-name' }, `${nameOf(id)}${isPartner ? ' (partner)' : ''}`),
        h(
          'span',
          { class: 'tb-count' },
          `${plural(count, 'card')} · ${plural(team?.score ?? 0, 'point')}`,
        ),
      );
    };
    others.replaceChildren(...order.slice(1).map(seat));

    const inPlay = view.play?.status === 'CHOOSING' ? view.play : null;
    play.hidden = inPlay === null;
    play.replaceChildren(
      ...(inPlay
        ? [inPlay.card, ...inPlay.taken].map((card, index) => {
            const element = createCard(card);
            element.classList.toggle('is-played', index === 0);
            return element;
          })
        : []),
    );

    const usable = new Set(
      current.actions.flatMap((action) => (action.type === 'TAKE' ? action.cards : [])),
    );
    const left =
      view.play?.status === 'LEFT' && view.play.deal === view.deal ? view.play.card : null;
    open.replaceChildren(
      ...view.table.map((card) => {
        const element = createCard(card);
        element.classList.toggle('is-usable', usable.has(card));
        element.classList.toggle(
          'is-unusable',
          inPlay !== null && usable.size > 0 && !usable.has(card),
        );
        element.classList.toggle('is-left', card === left);
        return element;
      }),
    );
    open.dataset.empty = String(view.table.length === 0);

    const own = byValue(view.hands[playerId]?.cards ?? []);
    const legal = new Set(
      current.actions.flatMap((action) => (action.type === 'PLAY_CARD' ? [action.card] : [])),
    );
    hand.setAttribute(
      'aria-label',
      isWatching ? `The hand of ${nameOf(order[0] ?? '')}` : 'Your hand',
    );
    // Someone who watches sees one more seat where a player has their hand.
    hand.replaceChildren(
      ...(isWatching && order[0] !== undefined ? [seat(order[0])] : []),
      ...own.map((card) => {
        const canPlay = legal.has(card) && !isWaiting;
        const element = createCard(card, {
          tag: 'button',
          attributes: { 'data-thing': canPlay ? card : null, 'aria-disabled': String(!canPlay) },
        });
        element.classList.toggle('is-legal', canPlay);
        return element;
      }),
    );
    hand.style.setProperty('--count', String(Math.max(own.length, 1)));

    renderScores(current);
    moves.refresh();
  }

  function renderScores(current: Update): void {
    const { view, playerId } = current;
    const teamName = (players: readonly PlayerId[]) =>
      players.map((id) => `${nameOf(id)}${id === playerId ? ' (you)' : ''}`).join(' and ');
    scores.show(
      h(
        'table',
        { class: 'tb-scores' },
        h(
          'thead',
          {},
          h(
            'tr',
            {},
            h('th', {}, view.teams.length < view.players.length ? 'Team' : 'Player'),
            h('th', {}, 'Points'),
            h('th', {}, 'Taken'),
            h('th', {}, 'Tablas'),
          ),
        ),
        h(
          'tbody',
          {},
          ...view.teams.map((team) =>
            h(
              'tr',
              {
                class: team.players.some((id) => current.result?.winners.includes(id))
                  ? 'is-winner'
                  : '',
              },
              h('td', {}, teamName(team.players)),
              h('td', {}, String(team.score)),
              h('td', {}, String(team.cards)),
              h('td', {}, String(team.tablas)),
            ),
          ),
        ),
      ),
      ...(view.lastDeal
        ? [
            h('p', { class: 'tb-note' }, 'The last deal:'),
            h(
              'ul',
              { class: 'tb-deal' },
              ...view.teams.map((team, index) => {
                const score = view.lastDeal?.[index];
                return h(
                  'li',
                  {},
                  `${teamName(team.players)}: ${score ? describeScore(score) : '0'}`,
                );
              }),
            ),
          ]
        : []),
      h(
        'p',
        { class: 'tb-note' },
        `Deal ${String(view.deal)}. ${plural(view.deckCount, 'card')} left in the deck. The match ends after a deal with ${String(view.target)} points.`,
      ),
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
      const previous = update?.view ?? null;
      update = message;
      isWaiting = false;
      alert.textContent = '';
      moves.pick(null);
      const said = message.events.map((event) => describeEvent(event, nameOf));
      if (message.result) said.push(describeTurn(message));
      if (said.length > 0) announcer.announce(said.join('. '));
      root.style.setProperty(
        '--duration',
        `${String(DURATION / Math.max(host.getAnimationSpeed(), 0.1))}ms`,
      );
      // After a jump, as in a replay, nothing moves: the table is simply as it is.
      if (previous && message.events.length > 0) {
        const taken = new Set(
          message.events.flatMap((event) =>
            event.type === 'CARDS_TAKEN' || event.type === 'REST_TAKEN' ? event.cards : [],
          ),
        );
        // The taken cards leave the table first.
        let isLeaving = false;
        for (const element of open.querySelectorAll<HTMLElement>('[data-card]')) {
          if (!taken.has(element.dataset.card as PlayingCard)) continue;
          element.classList.add('is-taken');
          isLeaving = true;
        }
        if (isLeaving) await waitForTransitions(root, 1500);
        const before = new Set([...previous.table, ...(previous.play ? [previous.play.card] : [])]);
        render();
        for (const element of felt.querySelectorAll<HTMLElement>('[data-card]')) {
          if (!before.has(element.dataset.card as PlayingCard)) element.classList.add('is-new');
        }
        await waitForTransitions(root, 1500);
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
}
