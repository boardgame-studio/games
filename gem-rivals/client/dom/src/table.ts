import {
  addStyles,
  connectMoves,
  createAnnouncer,
  createImage,
  createPanel,
  h,
  KIT_STYLES,
  toNodes,
  type Child,
  type Panel,
} from '@boardgame-studio/renderer-kit-dom';
import {
  COLORS,
  getCard,
  GOALS,
  LEVELS,
  MAX_RESERVED,
  MAX_TOKENS,
  TOKENS,
  type CardId,
  type Command,
  type Event,
  type Level,
  type View,
} from 'gem-rivals/rules';
import type { BrowserHost, HostMessage, RendererUpdate } from '@boardgame-studio/renderer-protocol';
import { measure, play as playMotion } from './motion.js';
import { STYLES } from './styles.js';
import {
  actionsOf as sharedActionsOf,
  canChoose,
  count,
  describeCard,
  describeEvent,
  describeRoyal,
  describeWin,
  findPrivilege,
  findTake,
  nameCard,
  TOKEN_NAMES,
  toggleGem,
} from 'gem-rivals-shared';

type PlayerId = string;
type Update = RendererUpdate<View, Command, Event>;

/** The player's own panel stays open on a screen at least this wide. */
const WIDE_SCREEN = '(min-width: 900px)';
/** How long things appear, at the normal speed. */
const DURATION = 560;
/** The shortest motion worth playing, in milliseconds: about two frames. */
const MIN_MOTION = 34;

const actionsOf = <Type extends Command['type']>(update: Update, type: Type) =>
  sharedActionsOf(update.actions, type);

/** A card or a deck that the player can buy or reserve. */
type Thing =
  { readonly kind: 'card'; readonly id: CardId } | { readonly kind: 'deck'; readonly level: Level };

function readThing(thing: string): Thing {
  const [kind = '', value = ''] = thing.split(':');
  return kind === 'deck'
    ? { kind: 'deck', level: Number(value) as Level }
    : { kind: 'card', id: value as CardId };
}

const classes = (...names: readonly (string | false)[]) => names.filter(Boolean).join(' ');

export interface Table {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

/** The whole table of one player: the header with the actions, the board, the market and the players. */
export function createTable(host: BrowserHost, send: (command: Command) => void): Table {
  const head = h('div', { class: 'gr-head' });
  const table = h('div', { class: 'gr-table' });
  const side = h('div', { class: 'gr-side' });
  const announcer = createAnnouncer();
  /** Who won, over the table for a while at the end. Screen readers hear it from the log. */
  const banner = h('div', { class: 'gr-banner', 'aria-hidden': 'true', hidden: true });
  let bannerTimer = 0;
  const root = h(
    'div',
    { class: 'gr', role: 'region', 'aria-label': host.label },
    head,
    table,
    side,
    announcer.element,
    banner,
  );
  addStyles(root, KIT_STYLES + STYLES);
  host.element.append(root);

  const panels = new Map<PlayerId, Panel>();
  const missing = new Set<string>();
  let update: Update | null = null;
  let alert: string | null = null;
  /** Gems and pearls that the player marked on the board. */
  let spaces: readonly number[] = [];
  /** The gold that the player marked for a reservation. */
  let gold: number | null = null;
  /** A joker that waits for its color. */
  let joker: CardId | null = null;

  const nameOf = (id: PlayerId) => update?.names[id] ?? id;

  const image = (id: string, alt: string) =>
    createImage(host.assets, id, {
      alt,
      onMissing: (asset) => {
        if (missing.has(asset)) return;
        missing.add(asset);
        host.reportNotice(`Gem Rivals has no image "${asset}".`);
      },
    });

  const canMove = (thing: string, place: string): boolean => {
    if (!update) return false;
    const target = readThing(thing);
    if (target.kind === 'deck') {
      return (
        place === 'reserve' &&
        actionsOf(update, 'RESERVE_FROM_DECK').some(({ level }) => level === target.level)
      );
    }
    if (place === 'reserve')
      return actionsOf(update, 'RESERVE').some(({ card }) => card === target.id);
    const purchases = actionsOf(update, 'BUY').filter(({ card }) => card === target.id);
    if (place === 'buy') return purchases.length > 0;
    return purchases.some(({ color }) => `buy:${color ?? ''}` === place);
  };

  const findReserve = (target: Thing): Command | undefined => {
    if (!update) return undefined;
    const options: Command[] =
      target.kind === 'card'
        ? actionsOf(update, 'RESERVE').filter(({ card }) => card === target.id)
        : actionsOf(update, 'RESERVE_FROM_DECK').filter(({ level }) => level === target.level);
    return options.find((option) => 'gold' in option && option.gold === gold) ?? options[0];
  };

  const play = (command: Command | undefined) => {
    if (!command) return;
    spaces = [];
    gold = null;
    joker = null;
    alert = null;
    send(command);
    render();
  };

  const moves = connectMoves(root, {
    canMove,
    onPick: () => {
      joker = null;
      render();
    },
    onMove: (thing, place) => {
      if (!update) return;
      const target = readThing(thing);
      if (place === 'reserve') {
        play(findReserve(target));
        return;
      }
      if (target.kind !== 'card') return;
      const purchases = actionsOf(update, 'BUY').filter(({ card }) => card === target.id);
      if (place === 'buy' && purchases.length > 1) {
        joker = target.id;
        render();
        return;
      }
      play(purchases.find(({ color }) => place === 'buy' || `buy:${color ?? ''}` === place));
    },
  });

  const chooseSpace = (space: number) => {
    if (!update) return;
    const takeToken = actionsOf(update, 'TAKE_TOKEN').find((action) => action.space === space);
    if (takeToken) {
      play(takeToken);
      return;
    }
    ({ spaces, gold } = toggleGem(update.view.board, { spaces, gold }, space));
    render();
  };

  /** The spaces that the player can mark, unmark or take now. */
  const findOffered = ({ actions, view }: Update): Set<number> =>
    new Set([
      ...sharedActionsOf(actions, 'TAKE_TOKEN').map((action) => action.space),
      ...view.board.flatMap((_token, space) =>
        canChoose(actions, view.board, { spaces, gold }, space) ? [space] : [],
      ),
    ]);

  const describeStatus = (current: Update): string => {
    const { view, playerId } = current;
    if (view.winner) {
      const reason = view.winner.reason === 'color' ? 'one color' : view.winner.reason;
      return `${nameOf(view.winner.playerId)} wins with ${reason}`;
    }
    if (current.result) return 'The match is over';
    if (view.activePlayer === null) return 'Waiting';
    if (view.activePlayer !== playerId || current.actions.length === 0) {
      return `${nameOf(view.activePlayer)} is playing`;
    }
    const { step } = view;
    switch (step?.type) {
      case 'TAKE_TOKEN':
        return `Take a ${step.color} gem from the board`;
      case 'STEAL':
        return `Take a gem or a pearl from ${nameOf(view.players.find((id) => id !== playerId) ?? '')}`;
      case 'CHOOSE_ROYAL':
        return 'Choose a royal card';
      case 'DISCARD': {
        const extra = (view.seats[playerId]?.tokenCount ?? 0) - MAX_TOKENS;
        return `Return ${count(extra, 'token')} to the bag`;
      }
      case undefined:
        break;
    }
    if (actionsOf(current, 'PASS').length > 0) return 'You can do nothing this turn';
    return view.extraTurn
      ? 'Another turn: take gems, or buy or reserve a card'
      : 'Take gems, or buy or reserve a card';
  };

  const describeLast = ({ view }: Update): string | null => {
    const last = view.lastAction;
    if (!last) return null;
    const name = nameOf(last.playerId);
    switch (last.type) {
      case 'TAKE':
        return `${name} took ${last.tokens.map((token) => TOKEN_NAMES[token]).join(', ')}`;
      case 'RESERVE':
        return last.card
          ? `${name} reserved a ${nameCard(getCard(last.card)).toLowerCase()}`
          : `${name} reserved a card of level ${String(last.level)}`;
      case 'BUY':
        return `${name} bought a ${nameCard(getCard(last.card)).toLowerCase()}`;
      case 'PASS':
        return `${name} passed`;
    }
  };

  const button = (
    key: string,
    text: string,
    onClick: (() => void) | null,
    { primary = false, place }: { readonly primary?: boolean; readonly place?: string } = {},
  ) =>
    h(
      'button',
      {
        type: 'button',
        class: primary ? 'primary' : undefined,
        'data-key': key,
        'data-place': place,
        disabled: onClick === null && place === undefined,
        onclick: onClick ?? undefined,
      },
      text,
    );

  /** A button that is a place for the picked card or deck. */
  const placeButton = (place: string, text: string, primary = false) => {
    const picked = moves.picked;
    const element = button(`place-${place}`, text, null, { primary, place });
    element.disabled = picked === null || !canMove(picked, place);
    return element;
  };

  const buildActions = (current: Update): Child[] => {
    const { view } = current;
    if (view.winner || current.result || current.actions.length === 0) return [];
    switch (view.step?.type) {
      case 'STEAL':
        return actionsOf(current, 'STEAL').map((action) =>
          button(`steal-${action.token}`, `Take a ${TOKEN_NAMES[action.token]}`, () => {
            play(action);
          }),
        );
      case 'DISCARD':
        return actionsOf(current, 'DISCARD').map((action) =>
          button(`discard-${action.token}`, `Return a ${TOKEN_NAMES[action.token]}`, () => {
            play(action);
          }),
        );
      case 'TAKE_TOKEN':
      case 'CHOOSE_ROYAL':
        return [];
      case undefined:
        break;
    }
    const children: Child[] = [];
    if (spaces.length > 0) {
      const take = findTake(current.actions, spaces);
      const privilege = findPrivilege(current.actions, spaces);
      children.push(
        h('span', { class: 'gr-counter', role: 'status' }, `${String(spaces.length)} of 3 chosen`),
        button(
          'take',
          `Take ${count(spaces.length, 'token')}`,
          take
            ? () => {
                play(take);
              }
            : null,
          { primary: true },
        ),
      );
      if (privilege) {
        children.push(
          button('privilege', 'Use a privilege', () => {
            play(privilege);
          }),
        );
      }
      children.push(
        button('clear', 'Clear', () => {
          spaces = [];
          render();
        }),
      );
    }
    const picked = moves.picked === null ? null : readThing(moves.picked);
    if (joker !== null) {
      const card = joker;
      for (const action of actionsOf(current, 'BUY').filter((buy) => buy.card === card)) {
        children.push(
          button(
            `buy-${action.color ?? ''}`,
            `Buy as ${action.color ?? ''}`,
            () => {
              play(action);
            },
            { primary: true },
          ),
        );
      }
    } else if (picked) {
      if (picked.kind === 'card') children.push(placeButton('buy', 'Buy', true));
      children.push(placeButton('reserve', gold === null ? 'Reserve' : 'Reserve with this gold'));
    } else if (gold !== null) {
      children.push(h('span', {}, 'Now pick a card or a deck to reserve'));
    }
    if (picked || joker !== null) {
      children.push(
        button('cancel', 'Cancel', () => {
          joker = null;
          moves.pick(null);
        }),
      );
    }
    const refill = actionsOf(current, 'REFILL')[0];
    if (refill) {
      children.push(
        button('refill', 'Refill the board', () => {
          play(refill);
        }),
      );
    }
    const pass = actionsOf(current, 'PASS')[0];
    if (pass) {
      children.push(
        button(
          'pass',
          'Pass',
          () => {
            play(pass);
          },
          { primary: true },
        ),
      );
    }
    return children;
  };

  const buildBoard = (current: Update) => {
    const { view } = current;
    const offered = findOffered(current);
    return h(
      'div',
      { class: 'gr-board', role: 'group', 'aria-label': 'Board' },
      ...view.board.map((token, space) => {
        const where = `row ${String(Math.floor(space / 5) + 1)}, column ${String((space % 5) + 1)}`;
        const isOffered = offered.has(space);
        return h(
          'button',
          {
            type: 'button',
            class: classes('gr-space', isOffered && 'is-offered'),
            'data-key': `space-${String(space)}`,
            'data-at': `space-${String(space)}`,
            'aria-label': `${token ? TOKEN_NAMES[token] : 'Empty'}, ${where}`,
            'aria-pressed': String(spaces.includes(space) || gold === space),
            disabled: !isOffered,
            onclick: () => {
              chooseSpace(space);
            },
          },
          token ? image(`tokens/${token}`, '') : null,
        );
      }),
      h(
        'div',
        { class: 'gr-board-info' },
        h('span', { 'data-at': 'bag' }, `Bag: ${String(view.bagCount)}`),
        h('span', {}, `Privileges on the table: ${String(view.privileges)}`),
      ),
    );
  };

  const buildCard = (current: Update, id: CardId, small = false) => {
    const label = describeCard(id);
    const canAct =
      actionsOf(current, 'BUY').some(({ card }) => card === id) ||
      actionsOf(current, 'RESERVE').some(({ card }) => card === id);
    const attributes = {
      class: classes('gr-card', small && 'is-small'),
      title: label,
      'aria-label': label,
      'data-key': `card-${id}`,
      'data-at': `card-${id}`,
    };
    return canAct
      ? h(
          'button',
          { ...attributes, type: 'button', 'data-thing': `card:${id}` },
          image(`cards/${id}`, ''),
        )
      : h('div', { ...attributes, role: 'img' }, image(`cards/${id}`, ''));
  };

  const buildBack = (level: Level, text: string, small = false) =>
    h(
      'div',
      { class: classes('gr-card', small && 'is-small'), role: 'img', 'aria-label': text },
      image(`backs/${String(level)}`, ''),
    );

  const buildMarket = (current: Update) => {
    const { view } = current;
    const rows = [...LEVELS].reverse().map((level) => {
      const deckCount = view.deckCounts[level];
      const canReserve = actionsOf(current, 'RESERVE_FROM_DECK').some(
        (action) => action.level === level,
      );
      const deckLabel = `Deck of level ${String(level)}, ${count(deckCount, 'card')}`;
      const deck = canReserve
        ? h(
            'button',
            {
              type: 'button',
              class: 'gr-card',
              'aria-label': deckLabel,
              'data-key': `deck-${String(level)}`,
              'data-at': `deck-${String(level)}`,
              'data-thing': `deck:${String(level)}`,
            },
            image(`backs/${String(level)}`, ''),
            h('span', { class: 'gr-deck-count', 'aria-hidden': 'true' }, deckCount),
          )
        : deckCount > 0
          ? h(
              'div',
              {
                class: 'gr-card',
                role: 'img',
                'aria-label': deckLabel,
                'data-at': `deck-${String(level)}`,
              },
              image(`backs/${String(level)}`, ''),
              h('span', { class: 'gr-deck-count', 'aria-hidden': 'true' }, deckCount),
            )
          : h('div', {
              class: 'gr-card',
              role: 'img',
              'aria-label': deckLabel,
              'data-at': `deck-${String(level)}`,
            });
      return h(
        'div',
        { class: 'gr-row', role: 'group', 'aria-label': `Cards of level ${String(level)}` },
        deck,
        ...view.pyramid[level].map((id) =>
          id ? buildCard(current, id) : h('div', { class: 'gr-card', 'aria-hidden': 'true' }),
        ),
      );
    });
    return h('div', { class: 'gr-market' }, ...rows);
  };

  /** The royal cards, next to the board, where they are always in sight. */
  const buildRoyals = (current: Update) => {
    const { view } = current;
    const royals = h(
      'div',
      { class: 'gr-royals', role: 'group', 'aria-label': 'Royal cards' },
      ...view.royals.map((id) => {
        const choose = actionsOf(current, 'CHOOSE_ROYAL').find((action) => action.royal === id);
        const attributes = {
          class: 'gr-card is-small',
          'aria-label': describeRoyal(id),
          title: describeRoyal(id),
          'data-at': `royal-${id}`,
        };
        return choose
          ? h(
              'button',
              {
                ...attributes,
                type: 'button',
                'data-key': `royal-${id}`,
                onclick: () => {
                  play(choose);
                },
              },
              image(`royals/${id}`, ''),
            )
          : h('div', { ...attributes, role: 'img' }, image(`royals/${id}`, ''));
      }),
    );
    return h(
      'div',
      { class: 'gr-royal-side' },
      h('p', { class: 'gr-zone-label', 'aria-hidden': 'true' }, 'Royal cards'),
      royals,
    );
  };

  const showPanel = (current: Update, id: PlayerId) => {
    const { view, playerId } = current;
    const seat = view.seats[id];
    if (!seat) return;
    const isOwn = id === playerId;
    let panel = panels.get(id);
    if (!panel) {
      panel = createPanel({
        title: nameOf(id),
        isOpen: isOwn,
        ...(isOwn ? { keepOpenWhen: WIDE_SCREEN } : {}),
      });
      panel.element.classList.add('gr-panel');
      panel.element.dataset.at = `panel-${id}`;
      panels.set(id, panel);
      side.append(panel.element);
    }
    const summary = panel.element.querySelector('summary');
    if (summary)
      summary.textContent = `${nameOf(id)}${isOwn ? ' (you)' : ''}: ${count(seat.points, 'point')}`;
    panel.element.classList.toggle('is-active', view.activePlayer === id);
    const best = Math.max(...COLORS.map((color) => seat.colorPoints[color]));
    const owned = COLORS.filter((color) => seat.bonuses[color] > 0).map(
      (color) => `${String(seat.bonuses[color])} ${color}`,
    );
    panel.show(
      h(
        'div',
        { class: 'gr-goals' },
        h('span', {}, `Points ${String(seat.points)}/${String(GOALS.points)}`),
        h('span', {}, `Crowns ${String(seat.crowns)}/${String(GOALS.crowns)}`),
        h('span', {}, `One color ${String(best)}/${String(GOALS.color)}`),
        h('span', {}, `Privileges ${String(seat.privileges)}`),
      ),
      h(
        'div',
        {
          class: 'gr-tokens',
          role: 'list',
          'aria-label': `Tokens, ${String(seat.tokenCount)} of ${String(MAX_TOKENS)}`,
        },
        ...TOKENS.map((token) => {
          const bonus = token === 'pearl' || token === 'gold' ? 0 : seat.bonuses[token];
          const label = `${count(seat.tokens[token], TOKEN_NAMES[token])}${bonus > 0 ? `, bonus ${String(bonus)}` : ''}`;
          return h(
            'div',
            {
              class: 'gr-token',
              role: 'listitem',
              'aria-label': label,
              title: label,
              'data-at': `tokens-${id}-${token}`,
            },
            image(`tokens/${token}`, ''),
            h('span', { 'aria-hidden': 'true' }, seat.tokens[token]),
            bonus > 0
              ? h('span', { class: 'gr-bonus', 'aria-hidden': 'true' }, `+${String(bonus)}`)
              : null,
          );
        }),
      ),
      h(
        'p',
        { class: 'gr-zone-label' },
        isOwn ? 'Bonuses (drop a card here to buy it)' : 'Bonuses',
      ),
      h(
        'div',
        {
          class: 'gr-zone',
          'data-at': `buy-${id}`,
          'aria-label': `Bonuses: ${owned.length > 0 ? owned.join(', ') : 'no cards yet'}${
            seat.royals.length > 0 ? `; ${count(seat.royals.length, 'royal card')}` : ''
          }`,
          role: 'group',
          ...(isOwn ? { 'data-place': 'buy' } : {}),
        },
        // Each colour of the cards bought, as a little stack of cards with its count.
        ...COLORS.filter((color) => seat.bonuses[color] > 0).map((color) =>
          h(
            'span',
            { class: `gr-chip is-${color}`, 'aria-hidden': 'true' },
            String(seat.bonuses[color]),
          ),
        ),
        owned.length === 0
          ? h('span', { class: 'gr-none', 'aria-hidden': 'true' }, 'No cards yet')
          : null,
        seat.royals.length > 0
          ? h(
              'span',
              { class: 'gr-royal-count', 'aria-hidden': 'true' },
              `♛ ${String(seat.royals.length)}`,
            )
          : null,
      ),
      h(
        'p',
        { class: 'gr-zone-label' },
        `Reserved ${String(seat.reserved.length)}/${String(MAX_RESERVED)}${isOwn ? ' (drop a card or a deck here to reserve it)' : ''}`,
      ),
      h(
        'div',
        {
          class: 'gr-zone',
          'data-at': `reserve-${id}`,
          ...(isOwn ? { 'data-place': 'reserve' } : {}),
        },
        ...seat.reserved.map((reserved) =>
          reserved.id === null
            ? buildBack(reserved.level, `A reserved card of level ${String(reserved.level)}`, true)
            : buildCard(current, reserved.id, true),
        ),
      ),
    );
  };

  /** Shows who won for a while, over the table. It does not hold up the game. */
  function showBanner(current: Update, speed: number, isMoving: boolean): void {
    const winner = current.view.winner;
    if (!winner) return;
    const { title, detail, isMine } = describeWin(
      winner,
      current.playerId,
      nameOf(winner.playerId),
    );
    banner.replaceChildren(h('strong', { class: 'gr-banner-title' }, title), h('span', {}, detail));
    banner.classList.toggle('is-mine', isMine);
    banner.classList.toggle('is-moving', isMoving);
    banner.hidden = false;
    window.clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => {
      banner.hidden = true;
    }, 3200 / speed);
  }

  function render(): void {
    const current = update;
    if (!current) return;
    const active = document.activeElement;
    const key =
      active instanceof HTMLElement && root.contains(active) ? active.dataset.key : undefined;
    const last = describeLast(current);
    head.replaceChildren(
      ...toNodes([
        h('p', { class: 'gr-status' }, describeStatus(current)),
        last ? h('p', { class: 'gr-last' }, last) : null,
        alert ? h('p', { class: 'gr-alert', role: 'alert' }, alert) : null,
        h(
          'div',
          { class: 'gr-actions', role: 'group', 'aria-label': 'Actions' },
          ...buildActions(current),
        ),
      ]),
    );
    table.replaceChildren(buildBoard(current), buildRoyals(current), buildMarket(current));
    const players = [...current.view.players].sort(
      (a, b) => Number(b === current.playerId) - Number(a === current.playerId),
    );
    for (const id of players) showPanel(current, id);
    moves.refresh();
    if (key !== undefined) {
      root
        .querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
        ?.focus({ preventScroll: true });
    }
  }

  return {
    async receive(message) {
      if (message.type === 'refused') {
        alert = message.refusal.message;
        spaces = [];
        gold = null;
        joker = null;
        moves.pick(null);
        render();
        return null;
      }
      const previous = update?.view ?? null;
      update = message;
      spaces = [];
      gold = null;
      joker = null;
      alert = null;
      const said = message.events
        .map((event) => describeEvent(event, nameOf))
        .filter((text) => text !== null);
      if (said.length > 0) announcer.announce(said.join('. '));
      const speed = Math.max(host.getAnimationSpeed(), 0.1);
      const duration = DURATION / speed;
      root.style.setProperty('--duration', `${String(duration)}ms`);
      moves.pick(null);
      // After a jump, as in a replay, nothing moves: the table is simply as it is.
      const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // Motion shorter than a couple of frames cannot be seen, and only holds up the game.
      const isLive =
        previous !== null && message.events.length > 0 && !isReduced && duration >= MIN_MOTION;
      const before = isLive ? measure(root) : new Map<string, DOMRect>();
      render();
      if (message.events.some(({ type }) => type === 'GAME_WON')) {
        showBanner(message, speed, !isReduced);
      }
      if (isLive && previous) {
        await playMotion(
          root,
          host.assets,
          before,
          previous,
          message.view,
          message.events,
          duration,
        );
      }
      return message.revision;
    },
    stop() {
      window.clearTimeout(bannerTimer);
      for (const animation of root.getAnimations({ subtree: true })) animation.cancel();
      moves.stop();
      for (const panel of panels.values()) panel.stop();
      root.remove();
    },
  };
}
