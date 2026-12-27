# Ne ljuti se čoveče

A race game with a die for two to four players. It is also known as "Mensch ärgere Dich nicht", and it is similar to Ludo. This version follows the [rules of Schmidt Spiele](https://www.schmidtspiele.de/files/Produkte/4/49020%20-%20Standardausgabe/49020_49021_Mensch_aergere_Dich_nicht_DE.pdf), with four options.

## Board

The track has 40 fields. Each player has a yard, a start field, and four goal fields. The start fields are ten fields apart. Two players sit opposite each other.

The rules count the place of a piece from the start field of its owner: 0 to 39 is the track, 40 to 43 is the goal, and -1 is the yard.

## Rules

1. **Rolling.** A random player begins. A player rolls the die and moves one piece by this number. When no piece can move, the turn ends.
2. **Entering.** A six brings a piece from the yard to the start field. The player must do this while pieces wait in the yard, unless the option `mustEnter` is off.
3. **Leaving the start field.** While pieces wait in the yard, a piece on the start field must move before all others.
4. **Capturing.** A piece that lands on a piece of another player sends it back to its yard. Pieces jump over others. Two pieces of one player cannot be on the same field.
5. **Another roll.** After a six and its move, the player rolls again. Without a possible move, the turn ends also after a six.
6. **Goal.** After a complete lap, a piece enters the goal of its owner. It needs an exact roll, and it can jump over other pieces there.
7. **End.** The first player with four pieces in the goal wins. The others continue for the next places, until one player is left.

When a piece on the start field cannot move with a six, because another piece of the same player is six fields ahead, the player can move any other piece. The official rules do not mention this case.

## Options

| Option           | Default | What it does                                                                                                                                                       |
| ---------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `threeRolls`     | on      | A player who can move no piece without a six rolls up to three times. An official variant                                                                          |
| `startWithPiece` | off     | One piece of each player starts on the start field. The official rules always do this                                                                              |
| `mustEnter`      | on      | A six must bring in a piece, and the start field must become free for the next one. Without it, the player can move any piece. The sources do not agree, see below |
| `mustCapture`    | off     | A player who can capture must do it, unless a piece must enter or leave the start field. A variant                                                                 |

Schmidt Spiele says that a six must bring in a piece. Many people play that the player can choose, as [drustvene-igre.com](https://www.drustvene-igre.com/ne-ljuti-se-covece/) describes. The start field has to become free only to make room for the next piece, so the same option controls both rules.

## Folders

The game follows the layout of [every game](https://github.com/boardgame-studio/core/blob/main/docs/decisions/projects.md). `core` (package `ne-ljuti-se-covece`) holds the rules, with their tests. `client/assets` holds the images of the die. Two clients show it:

- `client/dom` (package `ne-ljuti-se-covece-dom`) is the "HTML" client, written by hand with the DOM kit. The board is a CSS grid with the die in the middle. A tap on the die rolls it, and a tap on a marked piece moves it. Pointing at a piece, or focusing it, shows the fields that it passes and where it lands. The list of players and whose turn it is stay next to the board, or below it on a phone.
- `client/pixi` (package `ne-ljuti-se-covece-pixi`) is the "Pixi" client, drawn with Pixi through the Pixi kit. A tap on the die rolls it, and it spins before it shows the number. A marked piece moves with a tap, or with a drag to its target; pointing at it, or focusing it, shows its path. Pieces hop from field to field, and a captured piece slides back to its yard. The players are listed next to the board, or below it on a phone.
- `client/shared` (package `ne-ljuti-se-covece-shared`) has the sounds of both clients: the die, a piece that lands, a capture, your turn, and how the match ended. They come from `plugin-tabletop-sounds`.
