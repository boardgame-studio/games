import { formatTable } from '@boardgame-studio/renderer-kit-terminal';
import {
  describeCard,
  FRONT_NAMES,
  getCard,
  getWithdrawalPoints,
  isMe,
  type CardId,
  type Command,
  type Step,
  type View,
  type ViewCard,
} from 'three-fronts/rules';

type PlayerId = string;
type Names = Readonly<Record<PlayerId, string>>;

const plural = (count: number, word: string) => `${String(count)} ${word}${count === 1 ? '' : 's'}`;

const otherOf = (view: View): PlayerId => view.players.find((id) => id !== view.me) ?? view.me;
const nameOf = (names: Names, id: PlayerId) => names[id] ?? id;
const frontName = (view: View, front: number) => FRONT_NAMES[view.fronts[front]?.front ?? 'sky'];

/** A card on the table as the viewer knows it. */
function describeItem(item: ViewCard): string {
  if (item.card === null) return `face down (${String(item.strength)})`;
  return item.faceUp
    ? describeCard(item.card)
    : `${describeCard(item.card)} face down (${String(item.strength)})`;
}

/** Says which card a uid names, with its owner and its front, such as "Boris's Squadron in Sky". */
function describeUid(view: View, names: Names, uid: number): string {
  for (const [front, table] of view.fronts.entries()) {
    for (const [owner, stack] of Object.entries(table.stacks)) {
      const item = stack.find((candidate) => candidate.uid === uid);
      if (!item) continue;
      const whose = isMe(view, owner) ? 'your' : `${nameOf(names, owner)}'s`;
      const card = item.card === null ? 'face-down card' : describeItem(item);
      return `${whose} ${card} in ${frontName(view, front)}`;
    }
  }
  return `card ${String(uid)}`;
}

/** A card with its ability, such as "Escort (Sea 4): …". */
function describeAbility(card: CardId): string {
  const { text } = getCard(card);
  return `${describeCard(card)}: ${text || 'no ability.'}`;
}

/** The table as lines of text: the scores, each front with both stacks, and the hand. */
export function drawTable(view: View, names: Names): string {
  const rival = otherOf(view);
  const near = nameOf(names, view.me);
  const lines = [
    `Battle ${String(view.battle)}. ${view.isWatching ? near : 'You'} ${String(view.scores[view.me] ?? 0)}, ${nameOf(names, rival)} ${String(view.scores[rival] ?? 0)}, to ${String(view.target)} points.`,
    '',
  ];
  const rows = view.fronts.map((table) => {
    const strength = (owner: PlayerId) => String(table.strength[owner] ?? 0);
    const supplies = (owner: PlayerId) => {
      const count = table.supplies[owner] ?? 0;
      if (count === 0) return '';
      return count === 1 ? ' +1 supply' : ` +${String(count)} supplies`;
    };
    return [
      FRONT_NAMES[table.front],
      `${view.isWatching ? near : 'you'} ${strength(view.me)}${supplies(view.me)}`,
      `${nameOf(names, rival)} ${strength(rival)}${supplies(rival)}`,
      isMe(view, table.controller) ? 'yours' : `${nameOf(names, table.controller)}'s`,
    ];
  });
  lines.push(...formatTable(rows));
  for (const table of view.fronts) {
    lines.push(
      `  ${FRONT_NAMES[table.front]}, ${view.isWatching ? `${near}'s` : 'yours'}: ${(table.stacks[view.me] ?? []).map(describeItem).join(', ') || '-'}`,
      `  ${FRONT_NAMES[table.front]}, ${nameOf(names, rival)}'s: ${(table.stacks[rival] ?? []).map(describeItem).join(', ') || '-'}`,
    );
  }
  const holds = (owner: PlayerId) => {
    const known = view.revealed[owner] ?? [];
    return `${nameOf(names, owner)} holds ${plural(view.handSizes[owner] ?? 0, 'card')}${known.length > 0 ? `, among them ${known.map(describeCard).join(', ')}` : ''}.`;
  };
  lines.push(
    '',
    ...(view.isWatching
      ? [holds(view.me)]
      : [
          view.hand.length === 0 ? 'Your hand is empty.' : 'Your hand:',
          ...view.hand.map((card) => `  ${describeAbility(card)}`),
        ]),
    holds(rival),
  );
  return lines.join('\n');
}

/** What the player must do in a step of an ability. */
export function describeStep(step: Step, view: View, names: Names): string {
  const rival = nameOf(names, otherOf(view));
  switch (step.type) {
    case 'flip':
      return step.scope === 'any'
        ? 'Flip any uncovered card.'
        : step.scope === 'own'
          ? 'Flip one of your uncovered cards.'
          : `Flip an uncovered card next to ${frontName(view, step.front)}.`;
    case 'place':
      return `Play ${step.card ? describeCard(step.card) : 'the drawn card'} face down next to ${frontName(view, step.front)}.`;
    case 'ferry':
      return 'Move one of your cards to another front, or skip.';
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
      return 'Put a card from your hand onto an uncovered card that is not stronger, or skip.';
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
      return `Put a card weaker than ${String(step.shown)} onto a face-up card to flip it, or skip.`;
  }
}

/** One move as an answer in the list, such as "Play Squadron (Sky 6) face up in Sky". */
export function describeCommand(command: Command, view: View, names: Names): string {
  const at = (front: number) => frontName(view, front);
  const uid = (id: number) => describeUid(view, names, id);
  switch (command.type) {
    case 'DEPLOY':
      return `Play ${describeCard(command.card)} face up in ${at(command.front)}`;
    case 'IMPROVISE':
      return `Play ${describeCard(command.card)} face down in ${at(command.front)}`;
    case 'WITHDRAW': {
      const role = view.first === view.me ? 'first' : 'second';
      const points = getWithdrawalPoints(view.mode, role, view.hand.length);
      return `Withdraw from this battle: ${nameOf(names, otherOf(view))} gets ${plural(points, 'point')}`;
    }
    case 'FLIP':
      return `Flip ${uid(command.uid)}`;
    case 'PLACE':
      return `Place it in ${at(command.front)}`;
    case 'MOVE':
      return `Move ${uid(command.uid)} to ${at(command.front)}`;
    case 'RETURN':
      return `Return ${uid(command.uid)} to your hand`;
    case 'DESTROY':
      return `Destroy ${uid(command.uid)}`;
    case 'COURIER':
      return 'Move your Courier onto the card you played';
    case 'BARGAIN':
      return `Put ${describeCard(command.card)} onto ${uid(command.uid)}`;
    case 'GIVE':
      return `Give it to ${nameOf(names, otherOf(view))}, and draw again`;
    case 'KEEP':
      return 'Keep it';
    case 'SALVAGE':
      return `Salvage ${uid(command.uid)}`;
    case 'REVEAL':
      return `Reveal ${describeCard(command.card)}`;
    case 'SUPPLY':
      return `Take 2 supplies in ${at(command.front)}`;
    case 'MIMIC':
      return `Use the ability of ${uid(command.uid)}`;
    case 'NAME':
      return `Name ${describeCard(command.card)}`;
    case 'WATCH':
      return `Put ${describeCard(command.card)} onto ${uid(command.uid)} to flip it`;
    case 'SKIP':
      return 'Skip';
  }
}
