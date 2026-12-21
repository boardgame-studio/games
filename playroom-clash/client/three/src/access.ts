/*
 * A copy of the access layer of the Pixi kit, which a 3D client cannot import without Pixi. Three
 * Fronts has the same copy; the layer should move to a kit of its own (boardgame-studio/core#56).
 */
/** A box on the screen, in CSS pixels. */
export interface Rectangle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** One thing on the canvas that a player can read or use. */
export interface AccessItem {
  /** Names the thing for the renderer. The focus follows it from update to update. */
  readonly id: string;
  /** What a screen reader says, such as "Empty field, row 1, column 2". */
  readonly label: string;
  /** Where it is on the screen, in CSS pixels from the corner of the canvas. */
  readonly bounds: Rectangle;
  /** A thing that can be used is a button. The default is `false`: it is only read. */
  readonly isUsable?: boolean;
  /** For a button that is chosen, such as a picked card. */
  readonly isPressed?: boolean;
  /**
   * A button that cannot be used now, such as a taken field. It stays in the order of the keys, so
   * that the keys can move across it, but using it does nothing.
   */
  readonly isDisabled?: boolean;
}

export interface AccessLayerOptions {
  /** Names the game for screen readers. */
  readonly label: string;
  /** A button was used, with a click, Enter or Space. */
  readonly onActivate: (id: string) => void;
}

export interface AccessLayer {
  /** Put it in the same positioned element as the canvas, above it. */
  readonly element: HTMLElement;
  /** Shows these things, in the order of reading. A focused thing keeps the focus. */
  readonly update: (items: readonly AccessItem[]) => void;
  readonly stop: () => void;
}

/**
 * Invisible elements of the page above the canvas, one for each thing that a player can read or
 * use. The browser and screen readers know only elements, not the content of a canvas, so these
 * give them something to read and to focus. The pointer passes through them to the canvas.
 */
export function createAccessLayer({ label, onActivate }: AccessLayerOptions): AccessLayer {
  const element = document.createElement('div');
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', label);
  // With `hidden` instead of `clip`, the browser would scroll to a focused element off the screen.
  element.style.cssText =
    'position: absolute; inset: 0; overflow: clip; pointer-events: none; outline: none';
  const elements = new Map<string, HTMLElement>();

  const handleClick = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target.closest('button') : null;
    if (!target || target.getAttribute('aria-disabled') === 'true') return;
    const id = target.dataset.id;
    if (id !== undefined) onActivate(id);
  };
  element.addEventListener('click', handleClick);

  const create = (isUsable: boolean) => {
    const item = document.createElement(isUsable ? 'button' : 'div');
    if (item instanceof HTMLButtonElement) item.type = 'button';
    else item.setAttribute('role', 'img');
    item.style.cssText =
      'position: absolute; margin: 0; padding: 0; border: 0; background: none; opacity: 0;' +
      'pointer-events: none; font-size: 1px';
    return item;
  };

  return {
    element,
    update(items) {
      const focused =
        document.activeElement instanceof HTMLElement && element.contains(document.activeElement)
          ? document.activeElement.dataset.id
          : undefined;
      const seen = new Set(items.map(({ id }) => id));
      // The things that are gone leave first, so that the others need not move.
      for (const [id, node] of elements) {
        if (seen.has(id)) continue;
        node.remove();
        elements.delete(id);
      }
      let position = element.firstChild;
      for (const item of items) {
        const isUsable = item.isUsable ?? false;
        let node = elements.get(item.id);
        if (node && (node.tagName === 'BUTTON') !== isUsable) {
          // The next place must stay in the layer, so it moves on before the old element leaves.
          if (node === position) position = position.nextSibling;
          node.remove();
          node = undefined;
        }
        node ??= create(isUsable);
        elements.set(item.id, node);
        node.dataset.id = item.id;
        node.setAttribute('aria-label', item.label);
        if (isUsable) {
          if (item.isPressed === undefined) node.removeAttribute('aria-pressed');
          else node.setAttribute('aria-pressed', String(item.isPressed));
          node.setAttribute('aria-disabled', String(item.isDisabled ?? false));
        }
        const { x, y, width, height } = item.bounds;
        node.style.left = `${String(x)}px`;
        node.style.top = `${String(y)}px`;
        node.style.width = `${String(width)}px`;
        node.style.height = `${String(height)}px`;
        // Moving an element takes its focus away, so elements in the right place stay.
        if (node === position) position = position.nextSibling;
        else element.insertBefore(node, position);
      }
      // A focused thing that is gone leaves the focus on the group, not on the page.
      if (focused !== undefined && !seen.has(focused)) {
        element.tabIndex = -1;
        element.focus({ preventScroll: true });
      }
    },
    stop() {
      element.removeEventListener('click', handleClick);
      element.remove();
    },
  };
}
