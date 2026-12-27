# Oware

Oware is a sowing game for two players. This version follows the Abapa rules, which are used in tournaments.

## Board

Each player owns six houses, and each house starts with four seeds. Houses are numbered counterclockwise. The first player owns 0 to 5, and the second player owns 6 to 11.

```text
 11 10  9  8  7  6   second player
  0  1  2  3  4  5   first player
```

## Rules

1. **Sowing.** A player takes all seeds from one of their houses and puts one seed into each following house. With 12 or more seeds, the house that they came from is skipped.
2. **Capturing.** When the last seed lands in a house of the opponent and makes 2 or 3 seeds there, the player captures them. The player then also captures the houses just before it, as long as they belong to the opponent and hold 2 or 3 seeds.
3. **Grand slam.** A move that would capture all seeds of the opponent is legal, but it captures nothing.
4. **Feeding.** When the opponent has no seeds, the player must choose a move that gives them seeds.
5. **End.** The player with more than 24 seeds wins. When the player whose turn it is cannot feed an opponent without seeds, each player captures the seeds in their own houses.

## Endless cycles

Players can repeat the same moves forever. The match ends when the same position, with the same player to move, occurs for the third time without a capture in between. Each player then captures the seeds in their own houses. Tournament players agree on this moment themselves, so the number three is our choice.

Equal scores of 24 are a draw without a winner.

## Folders

The game follows the layout of [every game](https://github.com/boardgame-studio/core/blob/main/docs/decisions/projects.md). `core` (package `oware`) holds the rules, with their tests. Two clients show it:

- `client/dom` (package `oware-dom`) is the "HTML" client, written by hand with the DOM kit. The player's own houses are at the bottom. A tap, a click or Enter sows a house, and the arrow keys move along the houses. Sowing moves one seed at a time, and captured seeds go to the store.
- `client/pixi` (package `oware-pixi`) is the "Pixi" client, drawn with Pixi through the Pixi kit. A wooden board with the seeds as stones; a house shows its number from 10 seeds. A tap sows a house, and so does dragging its seeds and letting them go anywhere. Each seed travels from house to house, and captured seeds fly to the store. On a tall screen the stores lie above and below the rows. Invisible buttons over the houses let the keys and screen readers play too.
- `client/shared` (package `oware-shared`) has the sounds of both clients: every seed that falls, a capture, your turn, and how the match ended. They come from `plugin-tabletop-sounds`.
