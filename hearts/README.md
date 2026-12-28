# Hearts

Hearts is a trick-taking card game for four players. The player with the fewest points wins.

## Rules

1. **Dealing.** Each player receives 13 cards.
2. **Passing.** Every player chooses three cards at the same time and passes them: to the left in the first round, to the right in the second, and across the table in the third. Nobody passes in the fourth round. Then the order starts again. Players see the cards that they receive only after everybody has chosen.
3. **Playing.** The player with the two of clubs leads it to the first trick. Players must follow suit if they can. The highest card of the leading suit takes the trick, and that player leads the next one.
4. **Points.** Each heart is worth 1 point, and the queen of spades is worth 13.
5. **End.** The match ends after a round in which a player reaches 100 points. The option `target` changes this number. Players with the same lowest score share the win.

## Variant

Groups play Hearts with different details. This version uses these:

- **First trick:** nobody may play a heart or the queen of spades, unless they have nothing else.
- **Breaking hearts:** nobody may lead a heart until a heart was played, unless they have only hearts. The queen of spades does not break hearts.
- **Shooting the moon:** a player who takes all 26 points gets 0, and each other player gets 26.
- The jack of diamonds has no special value.

## Folders

The game follows the layout of [every game](https://github.com/boardgame-studio/core/blob/main/docs/decisions/projects.md). `core` (package `hearts`) holds the rules, the computer players and the metrics of a match, with their tests. Two clients show it, and share a package:

- `client/dom` (package `hearts-dom`) is the "HTML" client, written by hand with the DOM kit. The hand is a fan at the bottom. A tap marks a card for the pass, and a button passes three. A card is played by dragging it to the table, by a double tap, or with Enter on the card and then on the table. The scores are in a panel that stays open on a wide screen.
- `client/shared` (package `hearts-shared`) has the sounds of both clients: cards that land, slide and are shuffled, your turn, and how the match ended. They come from `plugin-tabletop-sounds`.
- `client/pixi` (package `hearts-pixi`) is the "Pixi" client, drawn with Pixi through the Pixi kit, with the cards of the `/pixi` level of the playing cards plugin. A round table with the other three players around it, each with the number of their cards and their points. A tap marks a card for the pass or plays it, and a card can also be dragged to the table. Cards fly to the trick, and a full trick slides to its winner. On a tall screen the hand lies in two rows. Invisible buttons over the cards let the keys and screen readers play too.
