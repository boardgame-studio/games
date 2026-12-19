import { describeTurn } from '@boardgame-studio/renderer-kit-pixi';
import {
  describeCard,
  FRONT_NAMES,
  type CardId,
  type Command,
  type Event,
  type Step,
  type View,
} from 'three-fronts/rules';
import type { RendererUpdate } from '@boardgame-studio/renderer-protocol';

export type Update = RendererUpdate<View, Command, Event>;
type Of<Type extends Command['type']> = Extract<Command, { type: Type }>;

/** What the player has chosen on the table before a command. */
export interface Choice {
  /** A card in the hand, or a card on the table to move with Ferry. */
  readonly picked:
    | { readonly kind: 'hand'; readonly card: CardId }
    | { readonly kind: 'uid'; readonly uid: number }
    | null;
  /** Whether the picked card from the hand goes face down. */
  readonly faceDown: boolean;
  /** Whether the player is asked to confirm a withdrawal. */
  readonly isConfirming: boolean;
}

export const NOTHING: Choice = { picked: null, faceDown: false, isConfirming: false };

/** Finds an action of a type that passes a test. */
export function find<Type extends Command['type']>(
  actions: readonly Command[],
  type: Type,
  test: (action: Of<Type>) => boolean = () => true,
): Of<Type> | null {
  return (
    actions.find(
      (action): action is Of<Type> => action.type === type && test(action as Of<Type>),
    ) ?? null
  );
}

/** The step that the player must take now, if any. */
export function myStep({ view, actions }: Update): Step | null {
  const top = view.tasks.at(-1);
  return top?.kind === 'step' && top.step.player === view.me && actions.length > 0
    ? top.step
    : null;
}

/** Whether the player plays a card from the hand now. */
export const isPlaying = ({ actions }: Update) =>
  actions.some(({ type }) => type === 'DEPLOY' || type === 'IMPROVISE');

export const isForced = ({ view }: Update, card: CardId) => view.forced[view.me] === card;

/** How a card in the hand can be used now. */
export function handUse(update: Update, card: CardId): 'reveal' | 'pick' | null {
  const { actions } = update;
  if (find(actions, 'REVEAL', (action) => action.card === card)) return 'reveal';
  const picks = (['DEPLOY', 'IMPROVISE', 'BARGAIN', 'WATCH'] as const).some(
    (type) => find(actions, type, (action) => action.card === card) !== null,
  );
  return picks ? 'pick' : null;
}

/** Whether a card in the hand can go face up anywhere. If not, it goes face down. */
export const canGoFaceUp = ({ actions }: Update, card: CardId) =>
  find(actions, 'DEPLOY', (action) => action.card === card) !== null;

/** What a tap on a card on the table does: a command, a pick for a move, or nothing. */
export function tableUse(update: Update, choice: Choice, uid: number): Command | 'pick' | null {
  const { actions } = update;
  const { picked } = choice;
  if (picked?.kind === 'hand') {
    const test = (action: Of<'BARGAIN'> | Of<'WATCH'>) =>
      action.card === picked.card && action.uid === uid;
    const onto = find(actions, 'BARGAIN', test) ?? find(actions, 'WATCH', test);
    if (onto) return onto;
  }
  const test = (action: { readonly uid: number }) => action.uid === uid;
  const direct =
    find(actions, 'FLIP', test) ??
    find(actions, 'DESTROY', test) ??
    find(actions, 'SALVAGE', test) ??
    find(actions, 'MIMIC', test) ??
    find(actions, 'RETURN', test);
  if (direct) return direct;
  return find(actions, 'MOVE', test) ? 'pick' : null;
}

/** Whether a card on the table is a place where the picked card from the hand can go. */
export function isTableTarget(update: Update, choice: Choice, uid: number): boolean {
  const { picked } = choice;
  if (picked?.kind !== 'hand') return false;
  const test = (action: Of<'BARGAIN'> | Of<'WATCH'>) =>
    action.card === picked.card && action.uid === uid;
  return (
    find(update.actions, 'BARGAIN', test) !== null || find(update.actions, 'WATCH', test) !== null
  );
}

/** What a tap on a front does now, or `null`. */
export function frontCommand(update: Update, choice: Choice, front: number): Command | null {
  const { actions } = update;
  const { picked } = choice;
  if (picked?.kind === 'hand') {
    const type = choice.faceDown || isForced(update, picked.card) ? 'IMPROVISE' : 'DEPLOY';
    return find(actions, type, (action) => action.card === picked.card && action.front === front);
  }
  if (picked?.kind === 'uid') {
    return find(actions, 'MOVE', (action) => action.uid === picked.uid && action.front === front);
  }
  const test = (action: { readonly front: number }) => action.front === front;
  return find(actions, 'PLACE', test) ?? find(actions, 'SUPPLY', test);
}

/** What the player should do now, in words. */
export function describeChoice(update: Update, choice: Choice, rival: string): string {
  const { view } = update;
  if (update.result) return describeTurn(update);
  const step = myStep(update);
  const { picked } = choice;
  if (!step) {
    if (!isPlaying(update)) return describeTurn(update);
    const forced = view.forced[view.me];
    if (forced) return `You must play ${describeCard(forced)} face down. Tap it, then a front.`;
    if (choice.isConfirming) return 'Withdraw from this battle?';
    if (picked?.kind !== 'hand') return 'Your turn. Tap a card, then a front, or withdraw.';
    return choice.faceDown
      ? 'Tap any front for the card face down.'
      : 'Tap a lit front for the card face up.';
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
      return `Play ${step.card ? describeCard(step.card) : 'the drawn card'} face down next to ${near(step.front)}.`;
    case 'ferry':
      return picked?.kind === 'uid'
        ? 'Tap the front to move it to.'
        : 'Tap one of your cards to move it, or skip.';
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
      return 'Tap a card in your hand, then an uncovered card that is not stronger, or skip.';
    case 'exchange':
      return `You drew ${step.card ? describeCard(step.card) : 'a card'}. Give it to ${rival} and draw again, or keep it?`;
    case 'salvage':
      return 'Tap an uncovered card of yours: gain its strength as supplies, then flip it.';
    case 'levy':
      return 'Reveal a card from your hand for 2 supplies in its front, or skip.';
    case 'stockpile':
      return 'Tap a front for 2 supplies.';
    case 'mimic':
      return 'Tap a face-up card whose ability you use.';
    case 'disarm':
      return `Name a card. If ${rival} holds it, they must play it face down next.`;
    case 'show':
      return `${rival} watches you: reveal a card from your hand.`;
    case 'watch':
      return `Tap a card weaker than ${String(step.shown)}, then a face-up card to flip it, or skip.`;
  }
}
