import type { Motion } from 'three-fronts-shared';

/** A card of the page before an update: where it was, and a copy of how it looked. */
export interface Snapshot {
  readonly rect: DOMRect;
  readonly copy: HTMLElement;
}

/**
 * The key of a card of the page, the same as the shared layout's: `card-<uid>` on the table,
 * `hand-<card>` in the hand, `hand-<index>` in the closed one of someone who watches, and
 * `other-<index>` in the other commander's hand.
 */
function keysOf(root: HTMLElement): Map<string, HTMLElement> {
  const keys = new Map<string, HTMLElement>();
  for (const element of root.querySelectorAll<HTMLElement>('.tf-field [data-uid]')) {
    keys.set(`card-${element.dataset.uid ?? ''}`, element);
  }
  for (const element of root.querySelectorAll<HTMLElement>('.tf-hand-cards [data-card]')) {
    keys.set(`hand-${element.dataset.card ?? ''}`, element);
  }
  for (const [area, prefix] of [
    ['.tf-other', 'other'],
    ['.tf-hand', 'hand'],
  ] as const) {
    root
      .querySelectorAll<HTMLElement>(`${area} .tf-backs > .tf-small`)
      .forEach((element, index) => {
        keys.set(`${prefix}-${String(index)}`, element);
      });
  }
  return keys;
}

/** Notes where each card is, and how it looks, before the page changes. */
export function snapshot(root: HTMLElement): Map<string, Snapshot> {
  return new Map(
    [...keysOf(root)].map(([key, element]) => [
      key,
      { rect: element.getBoundingClientRect(), copy: element.cloneNode(true) as HTMLElement },
    ]),
  );
}

/** A copy of a card that lies over the page where the card was, for a card that is gone. */
function ghost(layer: HTMLElement, { rect, copy }: Snapshot): HTMLElement {
  copy.removeAttribute('id');
  copy.setAttribute('aria-hidden', 'true');
  copy.classList.add('tf-ghost');
  copy.style.cssText = `position: fixed; left: ${String(rect.left)}px; top: ${String(rect.top)}px; width: ${String(rect.width)}px; height: ${String(rect.height)}px; margin: 0; transform-origin: center`;
  layer.append(copy);
  return copy;
}

const moved = (from: DOMRect, to: DOMRect) =>
  Math.abs(from.left - to.left) > 1 ||
  Math.abs(from.top - to.top) > 1 ||
  Math.abs(from.width - to.width) > 1;

/**
 * Plays the motion of an update on the page that shows it now: cards travel from where they were,
 * turn over, and leave. Resolves when everything stands still.
 */
export async function play(
  root: HTMLElement,
  before: ReadonlyMap<string, Snapshot>,
  motion: Motion,
  duration: number,
): Promise<void> {
  const layer = document.createElement('div');
  layer.className = 'tf-fx';
  layer.setAttribute('aria-hidden', 'true');
  root.append(layer);
  const animations: Animation[] = [];
  const after = keysOf(root);
  const origins = new Set(motion.origins.values());
  const lift = '0 14px 26px rgb(0 0 0 / 45%)';
  for (const [key, element] of after) {
    const to = element.getBoundingClientRect();
    const own = before.get(key);
    if (motion.flips.has(key) && own) {
      // The old face turns away, and the new one turns toward the viewer.
      const old = ghost(layer, own);
      element.style.zIndex = '3';
      animations.push(
        old.animate(
          [{ transform: 'none' }, { transform: 'translateY(-10px) scale(1.06) rotateY(90deg)' }],
          { duration: duration / 2, easing: 'ease-in', fill: 'forwards' },
        ),
        element.animate(
          [
            { transform: 'translateY(-10px) scale(1.06) rotateY(-90deg)', boxShadow: lift },
            { transform: 'none' },
          ],
          { duration: duration / 2, delay: duration / 2, easing: 'ease-out', fill: 'backwards' },
        ),
      );
      continue;
    }
    const origin = motion.origins.get(key);
    const from = own?.rect ?? (origin ? before.get(origin)?.rect : undefined);
    if (from && moved(from, to)) {
      // The card travels from where it was, lifted over the table on its way.
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      const scale = from.width / to.width;
      element.style.zIndex = '3';
      animations.push(
        element.animate(
          [
            {
              transformOrigin: 'top left',
              transform: `translate(${String(dx)}px, ${String(dy)}px) scale(${String(scale)})`,
            },
            {
              transformOrigin: 'top left',
              transform: `translate(${String(dx * 0.4)}px, ${String(dy * 0.4 - 18)}px) scale(${String(scale * 0.6 + 0.46)})`,
              boxShadow: lift,
              offset: 0.6,
            },
            // The end is the card's own place and look, as its style says.
          ],
          { duration, easing: 'ease-in-out' },
        ),
      );
    } else if (!own && !origin && key.startsWith('card-')) {
      animations.push(
        element.animate([{ opacity: 0, transform: 'translateY(24px)' }, { opacity: 1 }], {
          duration,
          easing: 'ease-out',
        }),
      );
    }
  }
  // Cards that are gone leave as their motion says: they burn, go back to the hand, or fade.
  for (const [key, snap] of before) {
    if (after.has(key) || origins.has(key)) continue;
    const exit = motion.exits.get(key) ?? 'away';
    const copy = ghost(layer, snap);
    if (exit === 'destroyed') {
      animations.push(
        copy.animate(
          [
            { transform: 'none', filter: 'none', opacity: 1 },
            { transform: 'translateX(-6px) rotate(-3deg)', offset: 0.15 },
            {
              transform: 'translateX(6px) rotate(3deg)',
              filter: 'sepia(1) saturate(4) hue-rotate(-30deg)',
              offset: 0.3,
            },
            { transform: 'translateX(-4px) rotate(-2deg)', offset: 0.45 },
            {
              transform: 'translateY(-14px) scale(1.12)',
              filter: 'sepia(1) saturate(6) hue-rotate(-40deg) brightness(1.4)',
              opacity: 0,
            },
          ],
          { duration: duration * 1.2, easing: 'ease-in', fill: 'forwards' },
        ),
      );
      continue;
    }
    const target = exit === 'to-hand' ? targetOf(key, motion, after) : null;
    const to = target?.getBoundingClientRect();
    animations.push(
      copy.animate(
        to
          ? [
              { transform: 'none', opacity: 1 },
              {
                transform: `translate(${String(to.left - snap.rect.left)}px, ${String(to.top - snap.rect.top)}px)`,
                opacity: 0.2,
              },
            ]
          : [{ opacity: 1 }, { opacity: 0, transform: 'scale(0.85)' }],
        { duration, easing: 'ease-in-out', fill: 'forwards' },
      ),
    );
  }
  try {
    await Promise.all(animations.map(async (animation) => animation.finished));
  } catch {
    // An animation that is cancelled, as when the table stops, ends the motion.
  } finally {
    layer.remove();
    for (const element of after.values()) element.style.zIndex = '';
  }
}

/** The card of the page that a card going back to the hand becomes. */
function targetOf(key: string, motion: Motion, after: ReadonlyMap<string, HTMLElement>) {
  for (const [next, origin] of motion.origins) if (origin === key) return after.get(next) ?? null;
  return null;
}
