import { describeTurn } from '@boardgame-studio/renderer-protocol';
import {
  getTroop,
  isHeadquarters,
  isMe,
  kindLabel,
  otherPlayer,
  SPECIALS,
  specialOf,
  TERRAINS,
  type Command,
  type Event,
  type Kind,
  type Step,
  type Troop,
  type View,
} from 'playroom-clash/rules';
import type { RendererUpdate } from '@boardgame-studio/renderer-protocol';

export type Update = RendererUpdate<View, Command, Event>;
type PlayerId = string;
type Of<Type extends Command['type']> = Extract<Command, { type: Type }>;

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

/** The bases where a troop of the rack may go now. */
export const targetsOf = ({ actions }: Update, troop: Kind): string[] =>
  actions.flatMap((action) =>
    action.type === 'PLACE' && action.troop === troop ? [action.base] : [],
  );

/** Whether a troop of the rack can be placed now. */
export const canPlace = (update: Update, troop: Kind): boolean =>
  targetsOf(update, troop).length > 0;

/**
 * What a tap on a base does: knock the troop on it off, or place the picked troop there. Without a
 * picked troop, a base that only one kind of troop can reach takes that troop.
 */
export function baseCommand(update: Update, picked: Kind | null, base: string): Command | null {
  const { actions } = update;
  const knock = find(actions, 'KNOCK', (action) => action.base === base);
  if (knock) return knock;
  if (picked !== null)
    return find(actions, 'PLACE', (action) => action.troop === picked && action.base === base);
  const kinds = new Set(
    actions.flatMap((action) =>
      action.type === 'PLACE' && action.base === base ? [action.troop] : [],
    ),
  );
  if (kinds.size !== 1) return null;
  const [only] = kinds;
  return find(actions, 'PLACE', (action) => action.troop === only && action.base === base);
}

/** Whether a tap on a base does something now. */
export function isBaseUsable(update: Update, picked: Kind | null, base: string): boolean {
  if (picked !== null) return targetsOf(update, picked).includes(base);
  return find(update.actions, 'KNOCK', (action) => action.base === base) !== null;
}

export interface Button {
  readonly id: string;
  readonly label: string;
  readonly command: Command;
  readonly isPrimary: boolean;
}

/** The buttons of the moment: draw, place no more, or take a troop back from the discard. */
export function buttonsOf({ actions }: Update): Button[] {
  const buttons: Button[] = [];
  const draw = find(actions, 'DRAW');
  if (draw) buttons.push({ id: 'draw', label: 'Draw 2', command: draw, isPrimary: false });
  for (const action of actions) {
    if (action.type !== 'SALVAGE') continue;
    buttons.push({
      id: `salvage-${String(action.troop)}`,
      label: `Take back ${describeKind(action.troop)}`,
      command: action,
      isPrimary: true,
    });
  }
  const skip = find(actions, 'SKIP');
  if (skip) buttons.push({ id: 'skip', label: 'Place no more', command: skip, isPrimary: false });
  return buttons;
}

/** "Tin Knight (3)". */
export const describeKind = (kind: Kind) => `${getTroop(kind).name} (${kindLabel(kind)})`;

/** "Your Tin Knight (3)" or "Ana's Tin Knight (3)". */
export function describeTroop(troop: Troop, view: View, names: Readonly<Record<PlayerId, string>>) {
  const owner = isMe(view, troop.owner) ? 'Your' : `${names[troop.owner] ?? troop.owner}'s`;
  return `${owner} ${describeKind(troop.kind)}`;
}

/** The name of a place for people. */
export function describePlace(
  view: View,
  place: string,
  names: Readonly<Record<PlayerId, string>>,
): string {
  if (!isHeadquarters(place)) return `Base ${place}`;
  const owner = view.players[place === 'hq-1' ? 0 : 1] ?? '';
  if (view.isWatching) return `${names[owner] ?? owner}'s headquarters`;
  return owner === view.me ? 'Your headquarters' : 'Enemy headquarters';
}

/**
 * A base with all it holds, for a label or a tooltip: "Base c3, toy chest: your Tin Knight (3), on
 * top of Ana's Bouncy Ball (1)".
 */
export function describeBase(
  view: View,
  place: string,
  names: Readonly<Record<PlayerId, string>>,
): string {
  const special = specialOf(view, place);
  const title = `${describePlace(view, place, names)}${special ? `, ${SPECIALS[special].name.toLowerCase()}` : ''}`;
  const stack = view.board[place] ?? [];
  if (isHeadquarters(place)) return title;
  if (stack.length === 0) return `${title}: empty`;
  const [top, ...under] = [...stack].reverse();
  const below = under.map((troop) => describeTroop(troop, view, names)).join(', ');
  return `${title}: ${describeTroop(top!, view, names).replace(/^Your/, 'your')}${below ? `, on top of ${below.replace(/Your/g, 'your')}` : ''}`;
}

/** The rule of a special base, for a tooltip. */
export function describeSpecial(view: View, place: string): string | null {
  const special = specialOf(view, place);
  return special ? `${SPECIALS[special].name}: ${SPECIALS[special].rule}` : null;
}

/** What the player should do now, or whose turn it is. */
export function instruction(update: Update, picked: Kind | null, isWaiting: boolean): string {
  if (update.result) return describeTurn(update);
  if (isWaiting) return '';
  const step = myStep(update);
  if (step) {
    switch (step.type) {
      case 'place-again':
        return picked === null
          ? 'Your wind-up mouse lets you place one more troop. Pick one, or place no more.'
          : `Choose a lit base for the ${describeKind(picked)}.`;
      case 'knock':
        return 'Your tin knight knocks a neighbouring enemy troop off: tap one of the lit bases.';
      case 'salvage':
        return 'Lost and found: choose one of your troops to take back from the discard.';
    }
  }
  if (update.actions.length === 0) return describeTurn(update);
  if (picked !== null) return `Choose a lit base for the ${describeKind(picked)}.`;
  const canDraw = find(update.actions, 'DRAW') !== null;
  return canDraw
    ? 'Your turn: drag a troop from your rack to a base, or draw 2.'
    : 'Your turn: drag a troop from your rack to a base.';
}

/** The score line of one player: medals, and the troops on the rack, in reserve and in the box. */
export function describeCounts(view: View, id: PlayerId): string {
  const rack = view.rackSizes[id] ?? 0;
  return `${String(view.medals[id] ?? 0)} of ${String(view.goal)} medals · ${String(rack)} on the rack · ${String(view.reserveSizes[id] ?? 0)} in reserve`;
}

/** Who holds each base, and the claimed regions, as text for screen readers. */
export function describeMedals(view: View, names: Readonly<Record<PlayerId, string>>): string {
  const other = otherPlayer(view, view.me);
  const name = (id: PlayerId) => (isMe(view, id) ? 'You' : (names[id] ?? id));
  return `${name(view.me)} ${String(view.medals[view.me] ?? 0)}, ${name(other)} ${String(view.medals[other] ?? 0)} medals. ${String(view.goal)} win.`;
}

/** The regions that are still open, with their medals. */
export function openRegions(view: View) {
  return TERRAINS[view.terrain].regions.filter((region) => view.claimed[region.id] === undefined);
}

/** The troops of one player in the discard, oldest first. */
export const discardOf = (view: View, owner: PlayerId): readonly Troop[] =>
  view.discard.filter((troop) => troop.owner === owner);

/** "Boris's discard: Toy Tank (7), Bouncy Ball (1)", or that it is empty. */
export function describeDiscard(
  view: View,
  owner: PlayerId,
  names: Readonly<Record<PlayerId, string>>,
) {
  const whose = isMe(view, owner) ? 'Your' : `${names[owner] ?? owner}'s`;
  const troops = discardOf(view, owner);
  return troops.length === 0
    ? `${whose} discard is empty`
    : `${whose} discard: ${troops.map((troop) => describeKind(troop.kind)).join(', ')}`;
}

/** "Boris's rack: 4 hidden troops". */
export function describeHiddenRack(
  view: View,
  owner: PlayerId,
  names: Readonly<Record<PlayerId, string>>,
) {
  const count = view.rackSizes[owner] ?? 0;
  return `${names[owner] ?? owner}'s rack: ${String(count)} hidden troop${count === 1 ? '' : 's'}`;
}

/** "In the box: 4 troops of Boris, unseen". */
export function describeBox(
  view: View,
  owner: PlayerId,
  names: Readonly<Record<PlayerId, string>>,
) {
  const count = view.removedSizes[owner] ?? 0;
  const whose = isMe(view, owner) ? 'your' : `${names[owner] ?? owner}'s`;
  return `In the box: ${String(count)} of ${whose} troops, unseen`;
}
