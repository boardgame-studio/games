import type { DescribeEvent, PlayerId } from '@boardgame-studio/game-sdk';
import { FRONT_NAMES, getCard, type CardId } from './cards.js';
import type { Event } from './events.js';

/** The name of a card with its front and strength, such as "Squadron (Sky 6)". */
export function describeCard(id: CardId): string {
  const card = getCard(id);
  return `${card.name} (${FRONT_NAMES[card.front]} ${card.strength})`;
}

const describe = describeCard;

/** One sentence for the log of moves. It sees only the reader's own version of the event. */
export const describeEvent: DescribeEvent<Event> = (event, { names }) => {
  const who = (id: PlayerId) => names[id] ?? id;
  const card = (id: CardId | null, hidden = 'a face-down card') =>
    id === null ? hidden : describe(id);
  switch (event.type) {
    case 'BATTLE_STARTED':
      return `Battle ${event.battle} starts on ${event.fronts.map((front) => FRONT_NAMES[front]).join(', ')}. ${who(event.first)} is 1st.`;
    case 'PLAYED':
      return event.faceUp
        ? `${who(event.player)} played ${card(event.card)} face up in ${FRONT_NAMES[event.at]}`
        : `${who(event.player)} played ${card(event.card, 'a card')} face down in ${FRONT_NAMES[event.at]}`;
    case 'FLIPPED':
      return `${event.faceUp ? 'Flipped face up' : 'Flipped face down'}: ${card(event.card)} of ${who(event.owner)}`;
    case 'DESTROYED':
      return `Destroyed: ${card(event.card)} of ${who(event.owner)}`;
    case 'MOVED':
      return `A card of ${who(event.owner)} moved to ${FRONT_NAMES[event.at]}`;
    case 'RETURNED':
      return `${who(event.player)} took ${card(event.card)} back into the hand`;
    case 'REVEALED':
      return `${who(event.player)} revealed ${describe(event.card)}`;
    case 'DREW': {
      const known = event.cards.filter((id): id is CardId => id !== null);
      return known.length > 0
        ? `${who(event.player)} drew ${known.map(describe).join(', ')}`
        : `${who(event.player)} drew ${event.cards.length === 1 ? 'a card' : `${event.cards.length} cards`}`;
    }
    case 'GAVE':
      return `${who(event.player)} gave away ${card(event.card, 'a card')}`;
    case 'SUPPLIED':
      return `${who(event.player)} gained ${event.count} ${event.count === 1 ? 'supply' : 'supplies'} in ${FRONT_NAMES[event.at]}`;
    case 'NAMED':
      return `${who(event.player)} named ${describe(event.card)}: ${event.found ? 'found' : 'not in the hand'}`;
    case 'WITHDREW':
      return `${who(event.player)} withdrew`;
    case 'BATTLE_ENDED': {
      const { record } = event;
      return `${who(record.winner)} won battle ${record.battle} and ${record.points} points${record.how === 'withdrawal' ? ' after a withdrawal' : ' on the fronts'}`;
    }
  }
};
