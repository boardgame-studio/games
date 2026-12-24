import type { PlayingCard } from '@boardgame-studio/plugin-playing-cards/core';
import { defineTutorial } from '@boardgame-studio/sdk';
import game, { type Command } from '../rules/index.js';

/** The hands before the cards are passed: the learner, the left, across, and the right. */
const HANDS: readonly (readonly PlayingCard[])[] = [
  ['2C', '4C', 'TC', '3D', 'KD', '3H', '7H', '9H', 'AH', '2S', '6S', 'KS', 'AS'],
  ['JC', 'AC', '2D', '6D', '9D', 'JD', 'AD', '4H', 'TH', 'JH', 'KH', '3S', '7S'],
  ['5C', '9C', 'QC', 'KC', '4D', '7D', 'TD', 'QD', '2H', '5H', 'QH', '4S', 'TS'],
  ['3C', '6C', '7C', '8C', '5D', '8D', '6H', '8H', '5S', '8S', '9S', 'JS', 'QS'],
];
/** What each of them passes to the left. */
const PASSES: readonly (readonly PlayingCard[])[] = [
  ['AH', 'KS', 'AS'],
  ['JC', 'AD', 'KH'],
  ['KC', 'QD', 'QH'],
  ['8C', '9S', 'QS'],
];
/** What the others play in the first six tricks. The learner has none here. */
const PLAYS: readonly (readonly PlayingCard[])[] = [
  [],
  ['AC', '9D', 'JD', '6D', 'TH', 'JH'],
  ['QC', 'TD', '4D', '7D', '9C', '5H'],
  ['KC', 'QD', '5D', '8D', '3C', '8H'],
];

const plays = (...cards: readonly PlayingCard[]) => {
  return (command: Command) => command.type === 'PLAY_CARD' && cards.includes(command.card);
};

/** One round, which is a whole match here. The first six tricks are always the same. */
export default defineTutorial(game, {
  // Somebody has a point after every round, so the match ends after the first one.
  options: { target: 1 },
  setup: (context) => {
    const start = game.setup(context);
    return {
      ...start,
      hands: Object.fromEntries(context.players.map((id, seat) => [id, HANDS[seat] ?? []])),
    };
  },
  others: ({ playerId, view }) => {
    const seat = view.players.indexOf(playerId);
    if (view.phase === 'PASS') return { type: 'PASS_CARDS', cards: [...(PASSES[seat] ?? [])] };
    const left = view.hands[playerId]?.cards?.length ?? 0;
    const card = PLAYS[seat]?.[13 - left];
    return card === undefined ? null : { type: 'PLAY_CARD', card };
  },
  steps: [
    {
      title: 'Give three cards away',
      text: 'In Hearts, points are bad, and the lowest score wins. Before you play, you pass three cards to the player at your left. High cards take tricks, and tricks hold the points. Pass the ace of hearts, and the king and ace of spades.',
      allow: (command) =>
        command.type === 'PASS_CARDS' &&
        ['AH', 'KS', 'AS'].every((card) => command.cards.some((own) => own === card)),
    },
    {
      title: 'The first trick',
      text: 'You also got three cards from the player at your right, and one is the queen of spades! She alone is worth 13 points. More about her soon. The two of clubs always starts, and you have it. Play it.',
      allow: plays('2C'),
    },
    {
      title: 'Follow suit',
      text: 'You must play the suit that was led, if you have it. The highest card of that suit takes the trick and leads the next one. Now it is about diamonds, and there are no points in this trick. So it is the right moment to lose a high card: play your king.',
      allow: plays('KD'),
    },
    {
      title: 'You lead',
      text: 'You took the trick, so you play first. You may lead any suit but hearts: nobody leads hearts before one was played. Lead your last diamond. When you have no diamonds, you can no longer be made to follow them.',
      allow: plays('3D'),
    },
    {
      title: 'Lose the queen',
      text: 'Diamonds again, and you have none, so you may play any card. Whoever takes the trick takes your card too. Give them the queen of spades, with her 13 points.',
      allow: plays('QS'),
    },
    {
      title: 'Stay low',
      text: 'Now you have the suit again, so you must follow. You do not want this trick, because somebody after you may add a heart. Play your lowest club.',
      allow: plays('4C'),
    },
    {
      title: 'Hearts are broken',
      text: 'The player at your left had no clubs and played a heart. From now on, everybody may lead hearts. Each one is worth 1 point. Play a heart that is lower than the highest one on the table.',
      allow: plays('3H', '7H'),
    },
    {
      title: 'On your own',
      text: 'You know all the rules. Play the last seven tricks as you like. Stay low when there are points, and lose high cards when there are none.',
    },
  ],
  end: {
    title: 'The round is over',
    text: 'Each heart was 1 point, and the queen of spades 13. One warning: whoever takes all 26 points gets none, and everybody else gets 26. A full match goes on until somebody has 100 points, and then the lowest score wins.',
  },
});
