import { LEVELS, TOKENS, type Event, type Token, type View } from 'gem-rivals/rules';

/**
 * The places of the page by their keys, from `data-at`: `space-<index>`, `deck-<level>`,
 * `card-<id>`, `royal-<id>`, `bag`, `tokens-<player>-<token>`, `buy-<player>`, `reserve-<player>`
 * and `panel-<player>`.
 */
export type Places = ReadonlyMap<string, DOMRect>;

/** Notes where each place of the page is. A place that is hidden, as in a closed panel, has none. */
export function measure(root: HTMLElement): Map<string, DOMRect> {
  const places = new Map<string, DOMRect>();
  for (const element of root.querySelectorAll<HTMLElement>('[data-at]')) {
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) places.set(element.dataset.at ?? '', rect);
  }
  return places;
}

interface Flight {
  readonly image: string;
  readonly from: DOMRect;
  readonly to: DOMRect;
  /** The element that shows the thing where it lands, hidden until it is there. */
  readonly target: HTMLElement | null;
  /** A card that comes face down from its deck turns over on its way. */
  readonly back: string | null;
}

/** The flights of the events: gems from the board, cards to the players, and the refills. */
function findFlights(
  root: HTMLElement,
  before: Places,
  after: Places,
  previous: View,
  view: View,
  events: readonly Event[],
): Flight[] {
  const flights: Flight[] = [];
  const element = (key: string) =>
    root.querySelector<HTMLElement>(`[data-at="${CSS.escape(key)}"]`);
  // A player's place, or their whole panel when it is closed.
  const at = (places: Places, key: string, player: string) =>
    places.get(key) ?? places.get(`panel-${player}`);
  const add = (image: string, from: DOMRect | undefined, to: DOMRect | undefined, target = '') => {
    if (from && to)
      flights.push({ image, from, to, target: target ? element(target) : null, back: null });
  };
  const token = (kind: Token) => `tokens/${kind}`;
  for (const event of events) {
    const player = event.playerId;
    const tokens = (kind: Token) => `tokens-${player}-${kind}`;
    switch (event.type) {
      case 'TOKENS_TAKEN':
        event.spaces.forEach((space, index) => {
          const kind = event.tokens[index];
          if (kind) {
            add(
              token(kind),
              before.get(`space-${String(space)}`),
              at(after, tokens(kind), player),
              tokens(kind),
            );
          }
        });
        break;
      case 'PRIVILEGE_USED':
        add(
          token(event.token),
          before.get(`space-${String(event.space)}`),
          at(after, tokens(event.token), player),
          tokens(event.token),
        );
        break;
      case 'CARD_RESERVED': {
        add(
          token('gold'),
          before.get(`space-${String(event.gold)}`),
          at(after, tokens('gold'), player),
        );
        const from = event.card
          ? before.get(`card-${event.card}`)
          : before.get(`deck-${String(event.level)}`);
        const image = event.card ? `cards/${event.card}` : `backs/${String(event.level)}`;
        const target = event.card ? `card-${event.card}` : '';
        add(image, from, after.get(target) ?? at(after, `reserve-${player}`, player), target);
        break;
      }
      case 'CARD_BOUGHT':
        add(
          `cards/${event.card}`,
          before.get(`card-${event.card}`),
          at(after, `buy-${player}`, player),
        );
        for (const kind of TOKENS) {
          for (let index = 0; index < (event.paid[kind] ?? 0); index++) {
            add(token(kind), at(before, tokens(kind), player), after.get('bag'));
          }
        }
        break;
      case 'TOKEN_STOLEN':
        add(
          token(event.token),
          at(before, `tokens-${event.from}-${event.token}`, event.from),
          at(after, tokens(event.token), player),
          tokens(event.token),
        );
        break;
      case 'TOKEN_RETURNED':
        add(token(event.token), at(before, tokens(event.token), player), after.get('bag'));
        break;
      case 'BOARD_REFILLED':
        for (const space of event.spaces) {
          const kind = view.board[space];
          if (kind)
            add(
              token(kind),
              before.get('bag'),
              after.get(`space-${String(space)}`),
              `space-${String(space)}`,
            );
        }
        break;
      case 'ROYAL_TAKEN':
        add(
          `royals/${event.royal}`,
          before.get(`royal-${event.royal}`),
          at(after, `buy-${player}`, player),
        );
        break;
      default:
        break;
    }
  }
  // A card that is new in the market comes face down from its deck and turns over.
  const old = new Set(LEVELS.flatMap((level) => previous.pyramid[level]));
  for (const level of LEVELS) {
    for (const id of view.pyramid[level]) {
      if (!id || old.has(id)) continue;
      const from = before.get(`deck-${String(level)}`);
      const to = after.get(`card-${id}`);
      if (from && to) {
        flights.push({
          image: `cards/${id}`,
          from,
          to,
          target: element(`card-${id}`),
          back: `backs/${String(level)}`,
        });
      }
    }
  }
  return flights;
}

/**
 * Plays the motion of an update on the page that shows it now. Things fly in arcs, one after
 * another, and what lands pops. Resolves when everything stands still.
 */
export async function play(
  root: HTMLElement,
  assets: Readonly<Record<string, string>>,
  before: Places,
  previous: View,
  view: View,
  events: readonly Event[],
  duration: number,
): Promise<void> {
  const after = measure(root);
  const flights = findFlights(root, before, after, previous, view, events);
  if (flights.length === 0) return;
  const layer = document.createElement('div');
  layer.className = 'gr-fx';
  layer.setAttribute('aria-hidden', 'true');
  root.append(layer);
  const hidden = new Set<HTMLElement>();
  for (const { target } of flights) {
    if (target && !hidden.has(target)) {
      target.style.visibility = 'hidden';
      hidden.add(target);
    }
  }
  const step = flights.length > 1 ? Math.min((duration * 0.6) / (flights.length - 1), 90) : 0;
  const animations = flights.map(async ({ image, from, to, target, back }, index) => {
    const node = document.createElement('div');
    node.className = 'gr-flying';
    node.style.cssText = `left: ${String(from.left)}px; top: ${String(from.top)}px; width: ${String(from.width)}px; height: ${String(from.height)}px`;
    const face = document.createElement('img');
    face.src = assets[image] ?? '';
    face.alt = '';
    node.append(face);
    if (back) {
      const cover = document.createElement('img');
      cover.src = assets[back] ?? '';
      cover.alt = '';
      cover.className = 'gr-flying-back';
      node.append(cover);
    }
    layer.append(node);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const scale = Math.min(to.width / from.width, to.height / from.height);
    const lift = Math.min(Math.hypot(dx, dy) * 0.25, 90);
    const frame = (part: number, extra = '') =>
      `translate(${String(dx * part)}px, ${String(dy * part - Math.sin(part * Math.PI) * lift)}px) scale(${String(
        (1 + (scale - 1) * part) * (1 + Math.sin(part * Math.PI) * 0.15),
      )})${extra}`;
    const timing = { duration, delay: index * step, easing: 'ease-in-out', fill: 'both' } as const;
    const flight = node.animate(
      [0, 0.25, 0.5, 0.75, 1].map((part) => ({
        transform: frame(
          part,
          back ? ` rotateY(${String(part < 0.5 ? part * 180 : (part - 1) * 180)}deg)` : '',
        ),
        offset: part,
      })),
      timing,
    );
    const cover = node.querySelector<HTMLElement>('.gr-flying-back');
    if (cover) {
      cover.animate(
        [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }],
        timing,
      );
    }
    await flight.finished;
    node.remove();
    if (target) {
      target.style.visibility = '';
      await target.animate([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], {
        duration: duration * 0.4,
        easing: 'ease-out',
      }).finished;
    }
  });
  try {
    await Promise.all(animations);
  } catch {
    // An animation that is cancelled, as when the table stops, ends the motion.
  } finally {
    for (const element of hidden) element.style.visibility = '';
    layer.remove();
  }
}
