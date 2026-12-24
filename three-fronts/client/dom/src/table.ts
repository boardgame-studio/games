import {
  addStyles,
  connectMoves,
  createAnnouncer,
  createImage,
  createPanel,
  describeTurn,
  h,
  KIT_STYLES,
} from '@boardgame-studio/renderer-kit-dom';
import {
  describeBattle,
  describeFront,
  describeWithdrawal,
  NO_MOTION,
  planMotion,
  shareOf,
  type Motion,
} from 'three-fronts-shared';
import {
  BATTLE_POINTS,
  describeCard,
  describeEvent,
  FRONT_NAMES,
  getCard,
  getWithdrawalPoints,
  WITHDRAWAL,
  isMe,
  type CardId,
  type Command,
  type Event,
  type Step,
  type View,
  type BattleRecord,
  type ViewCard,
} from 'three-fronts/rules';
import type { BrowserHost, HostMessage, RendererUpdate } from '@boardgame-studio/renderer-protocol';
import { play, snapshot } from './motion.js';
import { STYLES } from './styles.js';

type PlayerId = string;
type Update = RendererUpdate<View, Command, Event>;
type Of<Type extends Command['type']> = Extract<Command, { type: Type }>;

/** The panels stay open on a screen at least this wide. */
const WIDE_SCREEN = '(min-width: 1000px)';
/** How long cards take to come, go and flip, at the normal speed. */
const DURATION = 520;
/** How long the banner at the end of a battle stays, at the normal speed. */
const BANNER = 2400;
/** The log keeps this many lines. */
const LOG_SIZE = 60;

export interface Table {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

const plural = (count: number, word: string) => `${String(count)} ${word}${count === 1 ? '' : 's'}`;

/**
 * Things and places of `connectMoves`: `hand:<card>` is a card in the hand, `uid:<uid>` a card on
 * the table, and `front:<index>` a front.
 */
function parse(key: string): { kind: string; value: string } {
  const at = key.indexOf(':');
  return { kind: key.slice(0, at), value: key.slice(at + 1) };
}

/** The step that the player must take now, if any. */
function myStep({ view, actions }: Update): Step | null {
  const top = view.tasks.at(-1);
  return top?.kind === 'step' && top.step.player === view.me && actions.length > 0
    ? top.step
    : null;
}

/** Whether the player plays a card from the hand now. */
const isPlaying = ({ actions }: Update) =>
  actions.some(({ type }) => type === 'DEPLOY' || type === 'IMPROVISE');

/**
 * The table of one player: the status with the buttons of the moment, the other commander's hand,
 * the fronts with both stacks, the player's hand, and the panels of the scores and the log.
 */
export function createTable(host: BrowserHost, send: (command: Command) => void): Table {
  const status = h('p', { class: 'tf-status' });
  const alert = h('p', { class: 'tf-alert', role: 'alert' });
  const controls = h('div', { class: 'tf-controls', role: 'group', 'aria-label': 'Choices' });
  const info = h('p', { class: 'tf-info' });
  const head = h('div', { class: 'tf-head' }, status, alert, controls, info);
  const other = h('div', { class: 'tf-other' });
  const field = h('div', { class: 'tf-field' });
  const handCards = h('div', { class: 'tf-hand-cards' });
  const hand = h('div', { class: 'tf-hand', role: 'group', 'aria-label': 'Your hand' }, handCards);
  const scores = createPanel({ title: 'Scores', keepOpenWhen: WIDE_SCREEN });
  const log = createPanel({ title: 'Log' });
  const announcer = createAnnouncer();
  /** Who won a battle, over the table for a while. Screen readers hear it from the log. */
  const banner = h('div', { class: 'tf-banner', 'aria-hidden': 'true', hidden: '' });
  const root = h(
    'div',
    { class: 'tf', role: 'region', 'aria-label': host.label },
    head,
    other,
    field,
    hand,
    h('div', { class: 'tf-side' }, scores.element, log.element),
    announcer.element,
    banner,
  );
  addStyles(root, KIT_STYLES + STYLES);
  host.element.append(root);

  let update: Update | null = null;
  let isWaiting = false;
  /** Whether the picked card goes face down. */
  let faceDown = false;
  /** Whether the player is asked to confirm a withdrawal. */
  let isConfirming = false;
  const lines: string[] = [];
  const missing = new Set<string>();
  /** What moves now, read from the events of the last update. */
  let motion: Motion = NO_MOTION;
  /** The share of each front's strength that the viewer had, while the bars move from it. */
  let shares: readonly number[] = [];
  let bannerTimer = 0;

  const nameOf = (id: PlayerId) => update?.names[id] ?? id;
  const otherOf = ({ view }: Update) => view.players.find((id) => id !== view.me) ?? view.me;

  /** Finds an action of a type that passes a test. */
  function find<Type extends Command['type']>(
    type: Type,
    test: (action: Of<Type>) => boolean = () => true,
  ): Of<Type> | null {
    if (!update || isWaiting) return null;
    return (
      update.actions.find(
        (action): action is Of<Type> => action.type === type && test(action as Of<Type>),
      ) ?? null
    );
  }

  function sendOnce(command: Command | null): void {
    if (!command || isWaiting) return;
    isWaiting = true;
    isConfirming = false;
    alert.textContent = '';
    moves.pick(null);
    send(command);
    render();
  }

  const isForced = (card: string) => update?.view.forced[update.view.me] === card;

  /** The command of a thing that goes to a place, or `null`. */
  function commandFor(thing: string, place: string): Command | null {
    const from = parse(thing);
    const to = parse(place);
    const at = Number(to.value);
    if (from.kind === 'hand' && to.kind === 'front') {
      const type = faceDown || isForced(from.value) ? 'IMPROVISE' : 'DEPLOY';
      return find(type, (action) => action.card === from.value && action.front === at);
    }
    if (from.kind === 'hand' && to.kind === 'uid') {
      const test = (action: Of<'BARGAIN'> | Of<'WATCH'>) =>
        action.card === from.value && action.uid === at;
      return find('BARGAIN', test) ?? find('WATCH', test);
    }
    if (from.kind === 'uid' && to.kind === 'front') {
      return find('MOVE', (action) => action.uid === Number(from.value) && action.front === at);
    }
    return null;
  }

  /** What a tap on a card on the table does by itself. */
  function tableCommand(uid: number): Command | null {
    const test = (action: { readonly uid: number }) => action.uid === uid;
    return (
      find('FLIP', test) ??
      find('DESTROY', test) ??
      find('SALVAGE', test) ??
      find('MIMIC', test) ??
      find('RETURN', test)
    );
  }

  /** What a tap on a front does by itself. */
  function frontCommand(front: number): Command | null {
    const test = (action: { readonly front: number }) => action.front === front;
    return find('PLACE', test) ?? find('SUPPLY', test);
  }

  const moves = connectMoves(root, {
    canMove: (thing, place) => commandFor(thing, place) !== null,
    onMove: (thing, place) => {
      sendOnce(commandFor(thing, place));
    },
    onPick: (thing) => {
      const picked = thing === null ? null : parse(thing);
      if (picked?.kind === 'hand') {
        // A card that cannot go face up anywhere goes face down.
        faceDown =
          isForced(picked.value) ||
          find('DEPLOY', (action) => action.card === picked.value) === null;
        moves.refresh();
        showInfo(picked.value as CardId);
      }
      renderHead();
    },
  });

  function image(asset: string, alt: string): HTMLElement {
    return createImage(host.assets, asset, {
      alt,
      onMissing: (id) => {
        if (missing.has(id)) return;
        missing.add(id);
        host.reportNotice(`Three Fronts has no image "${id}".`);
      },
    });
  }

  /** Shows the name and the ability of a card under the status. */
  function showInfo(card: CardId | null): void {
    if (card === null) {
      info.textContent = '';
      return;
    }
    const { text } = getCard(card);
    info.textContent = `${describeCard(card)}${text ? `: ${text}` : ': no ability.'}`;
  }

  root.addEventListener('pointerover', (event) => {
    const element = event.target instanceof Element ? event.target.closest('[data-card]') : null;
    if (element instanceof HTMLElement) showInfo(element.dataset.card as CardId);
  });
  root.addEventListener('focusin', (event) => {
    const element = event.target instanceof Element ? event.target.closest('[data-card]') : null;
    if (element instanceof HTMLElement) showInfo(element.dataset.card as CardId);
  });

  function instruction(current: Update): string {
    const { view } = current;
    if (current.result || isWaiting) return current.result ? describeTurn(current) : '';
    const step = myStep(current);
    const rival = nameOf(otherOf(current));
    const picked = moves.picked === null ? null : parse(moves.picked);
    if (!step) {
      if (!isPlaying(current)) return describeTurn(current);
      const forced = view.forced[view.me];
      if (forced) return `You must play ${describeCard(forced)} face down. Drag it to any front.`;
      if (picked?.kind !== 'hand') return 'Your turn. Drag a card to a front, or withdraw.';
      return faceDown
        ? 'Choose any front for the card face down.'
        : 'Choose a lit front for the card face up.';
    }
    const near = (front: number) => FRONT_NAMES[view.fronts[front]?.front ?? 'sky'];
    switch (step.type) {
      case 'flip':
        return step.scope === 'any'
          ? 'Flip any uncovered card.'
          : step.scope === 'own'
            ? 'Flip one of your uncovered cards.'
            : `Flip an uncovered card next to ${near(step.front)}.`;
      case 'place':
        return `Play ${step.card ? describeCard(step.card) : 'the drawn card'} face down next to ${near(step.front)}: tap a lit front.`;
      case 'ferry':
        return picked?.kind === 'uid'
          ? 'Choose the front to move it to.'
          : 'Drag one of your cards to another front, or skip.';
      case 'recall':
        return 'Return one of your face-down cards to your hand, or skip.';
      case 'play':
        return 'Play a card.';
      case 'sacrifice':
        return 'Destroy another card of yours to destroy any uncovered card, or skip.';
      case 'destroy':
        return 'Destroy any uncovered card.';
      case 'courier':
        return 'Move your Courier onto the card you played?';
      case 'bargain':
        return 'Drag a card from your hand onto an uncovered card that is not stronger, or skip.';
      case 'exchange':
        return `You drew ${step.card ? describeCard(step.card) : 'a card'}. Give it to ${rival} and draw again, or keep it?`;
      case 'salvage':
        return 'Choose an uncovered card of yours: gain its strength as supplies, then flip it.';
      case 'levy':
        return 'Reveal a card from your hand for 2 supplies in its front, or skip.';
      case 'stockpile':
        return 'Choose a front for 2 supplies.';
      case 'mimic':
        return 'Choose a face-up card whose ability you use.';
      case 'disarm':
        return `Name a card. If ${rival} holds it, they must play it face down next.`;
      case 'show':
        return `${rival} watches you: reveal a card from your hand.`;
      case 'watch':
        return `Drag a card weaker than ${String(step.shown)} onto a face-up card to flip it, or skip.`;
    }
  }

  function button(text: string, onclick: () => void, tone = ''): HTMLButtonElement {
    return h('button', { class: `tf-button ${tone}`.trim(), type: 'button', onclick }, text);
  }

  function renderControls(current: Update): void {
    if (isWaiting || current.result) {
      controls.replaceChildren();
      return;
    }
    const withdraw = find('WITHDRAW');
    if (isConfirming && withdraw) {
      const role = current.view.first === current.view.me ? 'first' : 'second';
      const points = getWithdrawalPoints(current.view.mode, role, current.view.hand.length);
      controls.replaceChildren(
        h(
          'p',
          { class: 'tf-confirm' },
          `Withdraw from this battle? ${nameOf(otherOf(current))} gets ${plural(points, 'point')} now. If you fight on and lose, they get ${String(BATTLE_POINTS)}.`,
        ),
        button(
          'Withdraw',
          () => {
            sendOnce(withdraw);
          },
          'is-primary',
        ),
        button('Fight on', () => {
          isConfirming = false;
          renderHead();
        }),
      );
      return;
    }
    const children: HTMLElement[] = [];
    const picked = moves.picked === null ? null : parse(moves.picked);
    if (picked?.kind === 'hand' && isPlaying(current) && !isForced(picked.value)) {
      children.push(
        h(
          'button',
          {
            class: 'tf-button tf-face',
            type: 'button',
            'aria-pressed': String(faceDown),
            onclick: () => {
              faceDown = !faceDown;
              moves.refresh();
              renderHead();
            },
          },
          'Face down',
        ),
      );
    }
    const names = current.actions.flatMap((action) => (action.type === 'NAME' ? [action] : []));
    if (names.length > 0) {
      const fronts = [...new Set(names.map(({ card }) => getCard(card).front))];
      children.push(
        h(
          'div',
          { class: 'tf-names', role: 'group', 'aria-label': 'Name a card' },
          ...fronts.map((front) =>
            h(
              'div',
              { class: 'tf-name-row' },
              h('span', { class: 'tf-name-front' }, FRONT_NAMES[front]),
              ...names
                .filter(({ card }) => getCard(card).front === front)
                .map((command) =>
                  h(
                    'button',
                    {
                      class: 'tf-button tf-name',
                      type: 'button',
                      'aria-label': `Name ${describeCard(command.card)}`,
                      onclick: () => {
                        sendOnce(command);
                      },
                    },
                    String(getCard(command.card).strength),
                  ),
                ),
            ),
          ),
        ),
      );
    }
    const simple: readonly [Command['type'], string, string][] = [
      ['COURIER', 'Move Courier', 'is-primary'],
      ['GIVE', 'Give it', 'is-primary'],
      ['KEEP', 'Keep it', ''],
      ['SKIP', 'Skip', ''],
    ];
    for (const [type, text, tone] of simple) {
      const command = find(type);
      if (command) {
        children.push(
          button(
            text,
            () => {
              sendOnce(command);
            },
            tone,
          ),
        );
      }
    }
    if (withdraw) {
      children.push(
        button('Withdraw', () => {
          isConfirming = true;
          moves.pick(null);
          renderHead();
        }),
      );
    }
    controls.replaceChildren(...children);
  }

  function renderHead(): void {
    const current = update;
    if (!current) return;
    status.textContent = instruction(current);
    renderControls(current);
  }

  /** A card on the table, in a stack. */
  function tableCard(current: Update, item: ViewCard, front: number, owner: PlayerId): HTMLElement {
    const where = FRONT_NAMES[current.view.fronts[front]?.front ?? 'sky'];
    const known = item.card;
    const label = `${isMe(current.view, owner) ? 'Your' : `${nameOf(owner)}'s`} ${
      known === null ? 'face-down card' : describeCard(known)
    }${item.faceUp || known === null ? '' : ' (face down)'} in ${where}`;
    const command = tableCommand(item.uid);
    const isThing = find('MOVE', (action) => action.uid === item.uid) !== null;
    const isPlace =
      find('BARGAIN', (action) => action.uid === item.uid) !== null ||
      find('WATCH', (action) => action.uid === item.uid) !== null;
    const isActive = command !== null || isThing || isPlace;
    const printed = item.faceUp && known !== null ? getCard(known).strength : 2;
    const element = h(
      isActive ? 'button' : 'div',
      {
        class: `tf-card${item.faceUp ? '' : ' is-face-down'}${command ? ' is-usable' : ''}`,
        'data-uid': String(item.uid),
        'data-card': known,
        'data-thing': isThing ? `uid:${String(item.uid)}` : null,
        'data-place': isPlace ? `uid:${String(item.uid)}` : null,
        'aria-label': label,
        ...(isActive ? { type: 'button' } : { role: 'img' }),
        onclick: command
          ? () => {
              if (moves.picked === null) sendOnce(command);
            }
          : null,
      },
      item.faceUp && known !== null ? image(`cards/${known}`, '') : image('back', ''),
      !item.faceUp && known !== null
        ? h('span', { class: 'tf-note', 'aria-hidden': 'true' }, getCard(known).name)
        : null,
      item.strength === printed
        ? null
        : h('span', { class: 'tf-strength', 'aria-hidden': 'true' }, String(item.strength)),
    );
    return element;
  }

  function renderField(current: Update): void {
    const { view } = current;
    const rival = otherOf(current);
    field.style.setProperty('--fronts', String(view.fronts.length));
    field.replaceChildren(
      ...view.fronts.map((table, front) => {
        const strength = (id: PlayerId) => table.strength[id] ?? 0;
        const line = (id: PlayerId) => {
          const supplies = table.supplies[id] ?? 0;
          return h(
            'span',
            {
              class: `tf-side-strength ${id === view.me ? 'is-mine' : 'is-theirs'}${
                table.controller === id ? ' is-holding' : ''
              }`,
            },
            `${table.controller === id ? '★ ' : ''}${isMe(view, id) ? 'You' : nameOf(id)} ${String(strength(id))}`,
            supplies > 0
              ? h('span', { class: 'tf-supplies' }, image('supply', ''), `+${String(supplies)}`)
              : null,
          );
        };
        const command = frontCommand(front);
        const name = FRONT_NAMES[table.front];
        const stack = (owner: PlayerId) =>
          h(
            'div',
            { class: `tf-stack ${owner === view.me ? 'is-mine' : 'is-theirs'}` },
            ...(table.stacks[owner] ?? []).map((item) => tableCard(current, item, front, owner)),
          );
        const holds = table.controller === view.me ? 'mine' : 'theirs';
        const captured = motion.captured.get(front);
        const share = shares[front] ?? shareOf(table.strength, view.me);
        return h(
          'div',
          {
            class: 'tf-front',
            'data-place': `front:${String(front)}`,
            role: 'group',
            'aria-label': name,
          },
          stack(rival),
          h(
            'button',
            {
              class: `tf-tile is-held-${holds}${command ? ' is-usable' : ''}${
                captured === undefined
                  ? ''
                  : ` is-captured-${captured === view.me ? 'mine' : 'theirs'}`
              }`,
              type: 'button',
              'aria-label': describeFront(view, table, current.names),
              onclick: () => {
                if (command && moves.picked === null) sendOnce(command);
              },
            },
            line(rival),
            h('span', { class: 'tf-board' }, image(`fronts/${table.front}`, name)),
            line(view.me),
            // Theirs from the top and mine from the bottom, as a tug of war.
            h(
              'span',
              {
                class: 'tf-bar',
                'aria-hidden': 'true',
                'data-share': String(shareOf(table.strength, view.me)),
                style: `--share: ${String(share)}`,
              },
              h('span', { class: 'tf-bar-mine' }),
            ),
          ),
          stack(view.me),
        );
      }),
    );
  }

  function renderHands(current: Update): void {
    const { view } = current;
    /** A closed hand: who holds it, and the back of each card that was not revealed. */
    const closedHand = (owner: PlayerId) => {
      const count = view.handSizes[owner] ?? 0;
      const revealed = view.revealed[owner] ?? [];
      return [
        h(
          'span',
          { class: `tf-who${view.turn === owner && !current.result ? ' is-active' : ''}` },
          `${nameOf(owner)} (${view.first === owner ? '1st' : '2nd'}) · ${plural(count, 'card')}`,
        ),
        h(
          'span',
          { class: 'tf-backs' },
          ...Array.from({ length: count }, (_item, index) => {
            const id = revealed[index];
            return h(
              'span',
              {
                class: 'tf-small',
                role: 'img',
                'data-card': id ?? null,
                'aria-label': id
                  ? `${describeCard(id)}, revealed in the hand of ${nameOf(owner)}`
                  : `A card in the hand of ${nameOf(owner)}`,
              },
              id ? image(`cards/${id}`, '') : image('back', ''),
            );
          }),
        ),
      ];
    };
    other.replaceChildren(...closedHand(otherOf(current)));
    // Someone who watches sees the near hand closed too.
    hand.classList.toggle('is-closed', view.isWatching);
    hand.setAttribute(
      'aria-label',
      view.isWatching ? `The hand of ${nameOf(view.me)}` : 'Your hand',
    );
    hand.replaceChildren(...(view.isWatching ? closedHand(view.me) : [handCards]));

    handCards.replaceChildren(
      ...view.hand.map((id) => {
        const reveal = find('REVEAL', (action) => action.card === id);
        const isThing =
          reveal === null &&
          (['DEPLOY', 'IMPROVISE', 'BARGAIN', 'WATCH'] as const).some(
            (type) => find(type, (action) => action.card === id) !== null,
          );
        const isActive = reveal !== null || isThing;
        return h(
          'button',
          {
            class: `tf-card${isActive ? ' is-legal' : ''}${reveal ? ' is-usable' : ''}`,
            type: 'button',
            'data-card': id,
            'data-thing': isThing ? `hand:${id}` : null,
            'aria-label': reveal ? `Reveal ${describeCard(id)}` : describeCard(id),
            'aria-disabled': String(!isActive),
            onclick: reveal
              ? () => {
                  sendOnce(reveal);
                }
              : null,
          },
          image(`cards/${id}`, ''),
        );
      }),
    );
    handCards.style.setProperty('--count', String(Math.max(view.hand.length, 1)));
    hand.classList.toggle('is-active', !current.result && current.activePlayers.includes(view.me));
  }

  function renderScores(current: Update): void {
    const { view } = current;
    const rival = otherOf(current);
    const who = (id: PlayerId) => (isMe(view, id) ? 'You' : nameOf(id));
    const role = view.first === view.me ? 'first' : 'second';
    const now = getWithdrawalPoints(view.mode, role, view.handSizes[view.me] ?? 0);
    scores.show(
      h(
        'table',
        { class: 'tf-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Commander'), h('th', {}, 'Points'))),
        h(
          'tbody',
          {},
          ...[view.me, rival].map((id) =>
            h(
              'tr',
              { class: current.result?.winners.includes(id) ? 'is-winner' : '' },
              h('td', {}, `${who(id)} (${view.first === id ? '1st' : '2nd'})`),
              h('td', {}, String(view.scores[id] ?? 0)),
            ),
          ),
        ),
      ),
      h(
        'p',
        { class: 'tf-note-line' },
        `Battle ${String(view.battle)}. The first to ${String(view.target)} points wins. ${plural(view.deckSize, 'card')} left in the deck.`,
      ),
      view.history.length === 0
        ? null
        : h(
            'table',
            { class: 'tf-table', 'aria-label': 'Battles' },
            h(
              'thead',
              {},
              h(
                'tr',
                {},
                h('th', {}, 'Battle'),
                h('th', {}, 'Winner'),
                h('th', {}, 'How'),
                h('th', {}, 'Points'),
              ),
            ),
            h(
              'tbody',
              {},
              ...view.history.map((record) =>
                h(
                  'tr',
                  {},
                  h('td', {}, String(record.battle)),
                  h('td', {}, who(record.winner)),
                  h('td', {}, record.how === 'fronts' ? 'Fronts' : 'Withdrawal'),
                  h('td', {}, String(record.points)),
                ),
              ),
            ),
          ),
      h(
        'p',
        { class: 'tf-note-line' },
        `${describeWithdrawal(view, now, current.names)} The ${role === 'first' ? '1st' : '2nd'} player gives:`,
      ),
      h(
        'table',
        { class: 'tf-table', 'aria-label': 'Withdrawal' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Cards in hand'), h('th', {}, 'Points'))),
        h(
          'tbody',
          {},
          ...WITHDRAWAL[view.mode][role].map((entry, index, all) => {
            const above = all[index - 1];
            const range =
              above === undefined
                ? `${String(entry.cards)} or more`
                : entry.cards === above.cards - 1
                  ? String(entry.cards)
                  : `${String(entry.cards)}–${String(above.cards - 1)}`;
            return h(
              'tr',
              { class: entry.points === now ? 'is-now' : '' },
              h('td', {}, range),
              h('td', {}, String(entry.points)),
            );
          }),
        ),
      ),
    );
  }

  /** Shows who won a battle for a while, over the table. It does not hold up the game. */
  function showBanner(record: BattleRecord, speed: number, isMoving: boolean): void {
    const current = update;
    if (!current) return;
    const { title, detail, isMine } = describeBattle(record, current.view, current.names);
    banner.replaceChildren(
      h('strong', { class: 'tf-banner-title' }, title),
      h('span', { class: 'tf-banner-detail' }, detail),
    );
    banner.classList.toggle('is-mine', isMine);
    banner.classList.toggle('is-moving', isMoving);
    banner.hidden = false;
    window.clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => {
      banner.hidden = true;
    }, BANNER / speed);
  }

  function render(): void {
    const current = update;
    if (!current) return;
    renderHead();
    renderHands(current);
    renderField(current);
    renderScores(current);
    log.show(
      lines.length === 0
        ? h('p', { class: 'tf-note-line' }, 'Nothing has happened yet.')
        : h('ol', { class: 'tf-log' }, ...lines.map((line) => h('li', {}, line))),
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
      isConfirming = false;
      alert.textContent = '';
      moves.pick(null);
      const said = message.events.flatMap((event) => {
        const line = describeEvent(event, { playerId: message.playerId, names: message.names });
        return line === null ? [] : [line];
      });
      lines.push(...said);
      lines.splice(0, Math.max(lines.length - LOG_SIZE, 0));
      if (message.result) said.push(describeTurn(message));
      if (said.length > 0) announcer.announce(said.join('. '));
      const speed = Math.max(host.getAnimationSpeed(), 0.1);
      const duration = DURATION / speed;
      root.style.setProperty('--duration', `${String(duration)}ms`);
      // After a jump, as in a replay, or at a new battle, nothing moves.
      const isNewBattle = message.events.some(({ type }) => type === 'BATTLE_STARTED');
      const isReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const isLive = previous !== null && message.events.length > 0 && !isNewBattle && !isReduced;
      const before = isLive ? snapshot(root) : new Map();
      motion = planMotion(previous, message.view, message.events, new Set(before.keys()));
      shares =
        isLive && previous
          ? previous.fronts.map((table) => shareOf(table.strength, previous.me))
          : [];
      render();
      if (motion.battle && previous) showBanner(motion.battle, speed, !isReduced);
      if (isLive) {
        // The bars of strength grow from where they were.
        requestAnimationFrame(() => {
          for (const bar of field.querySelectorAll<HTMLElement>('.tf-bar')) {
            bar.style.setProperty('--share', bar.dataset.share ?? '0.5');
          }
        });
        await play(root, before, motion, duration);
      }
      motion = NO_MOTION;
      shares = [];
      render();
      return message.revision;
    },
    stop() {
      window.clearTimeout(bannerTimer);
      for (const animation of root.getAnimations({ subtree: true })) animation.cancel();
      moves.stop();
      scores.stop();
      log.stop();
      root.remove();
    },
  };
}
