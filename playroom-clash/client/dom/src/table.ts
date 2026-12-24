import {
  addStyles,
  connectMoves,
  createAnnouncer,
  createImage,
  createPanel,
  h,
  KIT_STYLES,
  waitForTransitions,
} from '@boardgame-studio/renderer-kit-dom';
import {
  describeEvent,
  isHeadquarters,
  kindLabel,
  isMe,
  otherPlayer,
  SPECIALS,
  specialOf,
  TROOPS,
  type Command,
  type Event,
  type Kind,
  type Troop,
  type View,
} from 'playroom-clash/rules';
import {
  BACK_ASSET,
  baseCommand,
  buttonsOf,
  canPlace,
  describeBase,
  describeBox,
  describeCounts,
  describeDiscard,
  describeHiddenRack,
  describeKind,
  describeSpecial,
  describeTroop,
  discardOf,
  instruction,
  isBaseUsable,
  layoutBoard,
  outlineOf,
  SEAT_COLORS,
  SEAT_TINTS,
  specialAsset,
  TERRAIN_LOOKS,
  toyAsset,
  type Update,
} from 'playroom-clash-shared';
import type { BrowserHost, HostMessage } from '@boardgame-studio/renderer-protocol';
import { STYLES } from './styles.js';

type PlayerId = string;

/** The panels stay open on a screen at least this wide. */
const WIDE_SCREEN = '(min-width: 1000px)';
/** How long troops take to land and leave, at the normal speed. */
const DURATION = 300;
const LOG_SIZE = 80;
const SVG = 'http://www.w3.org/2000/svg';

export interface Table {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

/** Things and places of `connectMoves`: `rack:<kind>` is a troop of the rack, `base:<id>` a base. */
function parse(key: string): { kind: string; value: string } {
  const at = key.indexOf(':');
  return { kind: key.slice(0, at), value: key.slice(at + 1) };
}

const pct = (value: number, of: number) => `${String((value / of) * 100)}%`;

/**
 * The table of one player: the status with the buttons of the moment, the enemy's rack, the board,
 * the player's rack, and the panels of the medals, the troops and the log.
 */
export function createTable(host: BrowserHost, send: (command: Command) => void): Table {
  const status = h('p', { class: 'pc-status' });
  const alert = h('p', { class: 'pc-alert', role: 'alert' });
  const controls = h('div', { class: 'pc-controls', role: 'group', 'aria-label': 'Choices' });
  const info = h('p', { class: 'pc-info', 'aria-live': 'off' });
  const head = h('div', { class: 'pc-head' }, status, alert, controls, info);
  const enemy = h('div', { class: 'pc-side-row pc-enemy' });
  const board = h('div', { class: 'pc-board', role: 'group', 'aria-label': 'The board' });
  const boardArea = h('div', { class: 'pc-board-area' }, board);
  const rack = h('div', { class: 'pc-rack', role: 'group', 'aria-label': 'Your rack' });
  const mine = h('div', { class: 'pc-side-row pc-rack-row' });
  const medals = createPanel({ title: 'Medals', keepOpenWhen: WIDE_SCREEN });
  const guide = createPanel({ title: 'Troops and bases' });
  const log = createPanel({ title: 'Log', keepOpenWhen: WIDE_SCREEN });
  const announcer = createAnnouncer();
  const root = h(
    'div',
    { class: 'pc', role: 'region', 'aria-label': host.label },
    head,
    enemy,
    boardArea,
    mine,
    h('div', { class: 'pc-side' }, medals.element, guide.element, log.element),
    announcer.element,
  );
  addStyles(root, KIT_STYLES + STYLES);
  host.element.append(root);

  let update: Update | null = null;
  let isWaiting = false;
  const lines: string[] = [];
  const missing = new Set<string>();

  const nameOf = (id: PlayerId) => update?.names[id] ?? id;
  const seatColor = (view: View, id: PlayerId) =>
    SEAT_COLORS[view.players.indexOf(id) === 1 ? 1 : 0];
  const seatTint = (view: View, id: PlayerId) => SEAT_TINTS[view.players.indexOf(id) === 1 ? 1 : 0];
  const pickedKind = (): Kind | null => {
    const picked = moves.picked === null ? null : parse(moves.picked);
    return picked?.kind === 'rack' ? (Number(picked.value) as Kind) : null;
  };

  function sendOnce(command: Command | null): void {
    if (!command || isWaiting) return;
    isWaiting = true;
    alert.textContent = '';
    moves.pick(null);
    send(command);
    render();
  }

  function commandFor(thing: string, place: string): Command | null {
    if (!update || isWaiting) return null;
    const from = parse(thing);
    const to = parse(place);
    if (from.kind !== 'rack' || to.kind !== 'base') return null;
    return baseCommand(update, Number(from.value) as Kind, to.value);
  }

  const moves = connectMoves(root, {
    canMove: (thing, place) => commandFor(thing, place) !== null,
    onMove: (thing, place) => {
      sendOnce(commandFor(thing, place));
    },
    onPick: (thing) => {
      const picked = thing === null ? null : parse(thing);
      if (picked?.kind === 'rack') {
        const kind = Number(picked.value) as Kind;
        info.textContent = `${describeKind(kind)}: ${TROOPS[kind]?.rule ?? ''}`;
      }
      renderHead();
      renderBoard();
    },
  });

  function image(asset: string, alt = ''): HTMLElement {
    return createImage(host.assets, asset, {
      alt,
      onMissing: (id) => {
        if (missing.has(id)) return;
        missing.add(id);
        host.reportNotice(`Playroom Clash has no image "${id}".`);
      },
    });
  }

  function token(view: View, troop: Troop, extra = ''): HTMLElement {
    return h(
      'span',
      {
        class: `pc-token ${extra}`.trim(),
        style: `--seat: ${seatColor(view, troop.owner)}`,
        'aria-hidden': 'true',
      },
      image(toyAsset(troop.kind)),
      h('span', { class: 'pc-strength' }, kindLabel(troop.kind)),
    );
  }

  // Pointing at a base or a troop tells what it is: the stack of a base can be read this way.
  const explain = (event: globalThis.Event) => {
    const element =
      event.target instanceof Element ? event.target.closest<HTMLElement>('[data-info]') : null;
    if (element) info.textContent = element.dataset.info ?? '';
  };
  root.addEventListener('pointerover', explain);
  root.addEventListener('focusin', explain);

  function renderHead(): void {
    const current = update;
    if (!current) return;
    status.textContent = instruction(current, pickedKind(), isWaiting);
    controls.replaceChildren(
      ...(isWaiting || current.result
        ? []
        : buttonsOf(current).map((button) =>
            h(
              'button',
              {
                class: `pc-button${button.isPrimary ? ' is-primary' : ''}`,
                type: 'button',
                'data-id': button.id,
                onclick: () => {
                  sendOnce(button.command);
                },
              },
              button.label,
            ),
          )),
    );
  }

  /** A face-down troop, in the colour of its owner. */
  const back = (view: View, owner: PlayerId) =>
    h('span', { class: 'pc-back', style: `--seat: ${seatColor(view, owner)}` }, image(BACK_ASSET));

  /** The discard of a player, face up, and their troops in the box, face down. */
  function piles(current: Update, owner: PlayerId): HTMLElement {
    const { view } = current;
    const discard = discardOf(view, owner);
    const boxed = view.removedSizes[owner] ?? 0;
    return h(
      'div',
      { class: 'pc-piles' },
      h(
        'span',
        {
          class: 'pc-pile',
          role: 'img',
          'aria-label': describeDiscard(view, owner, current.names),
          'data-info': describeDiscard(view, owner, current.names),
        },
        'Discard',
        ...(discard.length === 0 ? [' —'] : discard.map((troop) => token(view, troop))),
      ),
      h(
        'span',
        {
          class: 'pc-pile pc-box',
          role: 'img',
          'aria-label': describeBox(view, owner, current.names),
          'data-info': describeBox(view, owner, current.names),
        },
        'Box',
        ...Array.from({ length: boxed }, () => back(view, owner)),
      ),
    );
  }

  function renderSides(current: Update): void {
    const { view } = current;
    const rival = otherPlayer(view, view.me);
    const isActive = (id: PlayerId) => !current.result && current.activePlayers.includes(id);
    const count = view.rackSizes[rival] ?? 0;
    enemy.replaceChildren(
      h('span', { class: `pc-who${isActive(rival) ? ' is-active' : ''}` }, nameOf(rival)),
      h(
        'span',
        {
          class: 'pc-backs',
          role: 'img',
          'aria-label': describeHiddenRack(view, rival, current.names),
          'data-info': describeHiddenRack(view, rival, current.names),
        },
        ...Array.from({ length: count }, () => back(view, rival)),
      ),
      h('span', { class: 'pc-counts' }, describeCounts(view, rival)),
      piles(current, rival),
    );
    const picked = pickedKind();
    const closed = view.isWatching ? (view.rackSizes[view.me] ?? 0) : 0;
    rack.setAttribute(
      'aria-label',
      view.isWatching ? describeHiddenRack(view, view.me, current.names) : 'Your rack',
    );
    rack.replaceChildren(
      ...Array.from({ length: closed }, () => back(view, view.me)),
      ...view.rack.map((kind, index) => {
        const legal = !isWaiting && canPlace(current, kind);
        return h(
          'button',
          {
            class: `pc-toy${legal ? ' is-legal' : ''}`,
            type: 'button',
            style: `--seat: ${seatColor(view, view.me)}`,
            'data-thing': legal ? `rack:${String(kind)}` : null,
            'data-index': String(index),
            'data-info': `${describeKind(kind)}: ${TROOPS[kind]?.rule ?? ''}`,
            'aria-label': describeKind(kind),
            'aria-disabled': String(!legal),
            'aria-pressed': legal ? String(picked === kind) : null,
          },
          image(toyAsset(kind)),
          h('span', { class: 'pc-strength', 'aria-hidden': 'true' }, kindLabel(kind)),
        );
      }),
    );
    mine.replaceChildren(
      h(
        'span',
        { class: `pc-who${isActive(view.me) ? ' is-active' : ''}` },
        view.isWatching ? nameOf(view.me) : 'You',
      ),
      rack,
      h('span', { class: 'pc-counts' }, describeCounts(view, view.me)),
      piles(current, view.me),
    );
  }

  function renderBoard(): void {
    const current = update;
    if (!current) return;
    const { view } = current;
    const layout = layoutBoard(view, view.me);
    const look = TERRAIN_LOOKS[view.terrain];
    const height = layout.height + 1;
    root.style.setProperty('--floor', look.floor);
    board.style.setProperty('--w', String(layout.width));
    board.style.setProperty('--h', String(height));
    const top = (y: number) => pct(y + 0.5, height);
    const left = (x: number) => pct(x, layout.width);

    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'pc-lines');
    svg.setAttribute('viewBox', `0 -0.5 ${String(layout.width)} ${String(height)}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const add = (tag: string, attributes: Record<string, string>, text?: string) => {
      const element = document.createElementNS(SVG, tag);
      for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
      if (text !== undefined) element.textContent = text;
      svg.append(element);
      return element;
    };
    // The ground follows the outline of the bases, softened at its corners by a stroke.
    add('polygon', {
      points: outlineOf(layout)
        .map(({ x, y }) => `${String(x)},${String(y)}`)
        .join(' '),
      fill: look.ground,
      stroke: look.ground,
      'stroke-width': '0.3',
      'stroke-linejoin': 'round',
    });
    for (const region of layout.regions) {
      const owner = view.claimed[region.id];
      const points = region.border.map((place) => {
        const { x, y } = layout.at(place);
        return `${String(x)},${String(y)}`;
      });
      add('polygon', {
        class: 'pc-region',
        points: points.join(' '),
        fill: owner ? seatTint(view, owner) : 'rgb(255 255 255 / 0.16)',
      });
    }
    for (const [a, b] of layout.links) {
      const from = layout.at(a);
      const to = layout.at(b);
      add('line', {
        x1: String(from.x),
        y1: String(from.y),
        x2: String(to.x),
        y2: String(to.y),
        stroke: look.path,
        'stroke-width': '0.14',
        'stroke-linecap': 'round',
      });
    }
    for (const region of layout.regions) {
      const { x, y } = layout.regionCenter(region);
      const owner = view.claimed[region.id];
      add('circle', {
        class: 'pc-medal-ring',
        cx: String(x),
        cy: String(y),
        r: '0.2',
        fill: owner ? seatColor(view, owner) : '#f7c948',
      });
      add('text', { class: 'pc-medal', x: String(x), y: String(y) }, String(region.medals));
    }

    const picked = pickedKind();
    const bases = layout.places.map((place) => {
      const { x, y } = layout.at(place);
      const stack = view.board[place] ?? [];
      const troop = stack.at(-1);
      const hq = isHeadquarters(place);
      const command = !isWaiting && picked === null ? baseCommand(current, null, place) : null;
      const isPlace =
        !isWaiting &&
        current.actions.some((action) => action.type === 'PLACE' && action.base === place);
      const special = specialOf(view, place);
      const owner = hq ? view.players[place === 'hq-1' ? 0 : 1] : undefined;
      const label = describeBase(view, place, current.names);
      const rule = describeSpecial(view, place);
      return h(
        'button',
        {
          class: `pc-base${hq ? ' is-hq' : ''}${command && isBaseUsable(current, null, place) ? ' is-usable' : ''}`,
          type: 'button',
          style: `left: ${left(x)}; top: ${top(y)}; --base-color: ${owner ? seatTint(view, owner) : look.base}`,
          'data-base': place,
          'data-place': isPlace ? `base:${place}` : null,
          'data-info': rule ? `${label}. ${rule}` : label,
          'aria-label': rule ? `${label}. ${rule}` : label,
          onclick: () => {
            // A tap with a picked troop is a move of `connectMoves`; without one, the base acts alone.
            if (moves.picked === null && command) sendOnce(command);
          },
        },
        hq ? h('span', { class: 'pc-hq-label', 'aria-hidden': 'true' }, 'HQ') : null,
        troop ? token(view, troop) : null,
        stack.length > 1
          ? h('span', { class: 'pc-depth', 'aria-hidden': 'true' }, `×${String(stack.length)}`)
          : null,
        special
          ? h(
              'span',
              { class: 'pc-special', title: SPECIALS[special].name },
              image(specialAsset(special)),
            )
          : null,
      );
    });
    board.replaceChildren(svg, ...bases);
    moves.refresh();
  }

  function renderPanels(current: Update): void {
    const { view } = current;
    const rival = otherPlayer(view, view.me);
    const who = (id: PlayerId) => (isMe(view, id) ? 'You' : nameOf(id));
    medals.show(
      h(
        'table',
        { class: 'pc-table' },
        h(
          'thead',
          {},
          h(
            'tr',
            {},
            h('th', {}, 'Player'),
            h('th', {}, 'Medals'),
            h('th', {}, 'Rack'),
            h('th', {}, 'Reserve'),
          ),
        ),
        h(
          'tbody',
          {},
          ...[view.me, rival].map((id) =>
            h(
              'tr',
              { class: current.result?.winners.includes(id) ? 'is-winner' : '' },
              h('td', {}, `${who(id)} (${view.players.indexOf(id) === 0 ? '1st' : '2nd'})`),
              h('td', {}, String(view.medals[id] ?? 0)),
              h('td', {}, String(view.rackSizes[id] ?? 0)),
              h('td', {}, String(view.reserveSizes[id] ?? 0)),
            ),
          ),
        ),
      ),
      h(
        'p',
        { class: 'pc-note' },
        `${String(view.goal)} medals win, and so does a troop on the enemy headquarters. Surround a region to win its medals.`,
      ),
    );
    guide.show(
      h(
        'ul',
        { class: 'pc-guide' },
        ...TROOPS.map((troop) =>
          h(
            'li',
            {},
            image(toyAsset(troop.kind)),
            h('span', {}, h('strong', {}, describeKind(troop.kind)), ` ${troop.rule}`),
          ),
        ),
        ...(view.specials
          ? (Object.keys(SPECIALS) as (keyof typeof SPECIALS)[]).map((id) =>
              h(
                'li',
                {},
                image(specialAsset(id)),
                h('span', {}, h('strong', {}, SPECIALS[id].name), ` ${SPECIALS[id].rule}`),
              ),
            )
          : []),
      ),
    );
    log.show(
      lines.length === 0
        ? h('p', { class: 'pc-note' }, 'Nothing has happened yet.')
        : h('ol', { class: 'pc-log' }, ...lines.map((line) => h('li', {}, line))),
    );
  }

  function render(): void {
    const current = update;
    if (!current) return;
    renderHead();
    renderSides(current);
    renderBoard();
    renderPanels(current);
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
      const said = message.events.flatMap(
        (event) => describeEvent(event, { playerId: message.playerId, names: message.names }) ?? [],
      );
      lines.push(...said);
      lines.splice(0, Math.max(lines.length - LOG_SIZE, 0));
      if (message.result) said.push(instruction(message, null, false));
      if (said.length > 0) announcer.announce(said.join(' '));
      root.style.setProperty(
        '--duration',
        `${String(DURATION / Math.max(host.getAnimationSpeed(), 0.1))}ms`,
      );
      // After a jump, as in a replay, nothing moves.
      if (previous && message.events.length > 0) {
        const knocked = new Set(
          message.events.flatMap((event) => (event.type === 'KNOCKED' ? [event.base] : [])),
        );
        let isLeaving = false;
        for (const element of board.querySelectorAll<HTMLElement>('[data-base]')) {
          if (!knocked.has(element.dataset.base ?? '')) continue;
          element.querySelector('.pc-token')?.classList.add('is-leaving');
          isLeaving = true;
        }
        if (isLeaving) await waitForTransitions(root, 1500);
        render();
        const placed = new Set(
          message.events.flatMap((event) => (event.type === 'PLACED' ? [event.base] : [])),
        );
        for (const element of board.querySelectorAll<HTMLElement>('[data-base]')) {
          if (placed.has(element.dataset.base ?? ''))
            element.querySelector('.pc-token')?.classList.add('is-new');
        }
        await waitForTransitions(root, 1500);
      }
      render();
      return message.revision;
    },
    stop() {
      moves.stop();
      medals.stop();
      guide.stop();
      log.stop();
      root.remove();
    },
  };
}
