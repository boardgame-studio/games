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

The game follows the layout of [ADR 9](../../../docs/ADR/0009-repository-layout.md). `core` (package `hearts`) holds the rules, with their tests. `renderers/scene` (package `hearts-scene`) is the "Table" renderer.
