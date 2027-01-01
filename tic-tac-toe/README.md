# Tic-tac-toe

Two players take turns to place X and O on a 3×3 grid. The first to have three marks in a row, a column or a diagonal wins. A full grid without such a line is a draw.

It is the smallest example game. [GAME_SDK.md](https://github.com/boardgame-studio/core/blob/main/docs/GAME_SDK.md) builds its rules step by step.

## Folders

The game follows the layout of [every game](https://github.com/boardgame-studio/core/blob/main/docs/decisions/projects.md):

| Folder            | Package                | What it holds                                               |
| ----------------- | ---------------------- | ----------------------------------------------------------- |
| `core`            | `tic-tac-toe`          | The rules, with their tests                                 |
| `client/dom`      | `tic-tac-toe-dom`      | The "HTML" renderer, written by hand with the DOM kit       |
| `client/pixi`     | `tic-tac-toe-pixi`     | The "Pixi" renderer, written by hand with the Pixi kit      |
| `client/shared`   | `tic-tac-toe-shared`   | The sounds of both renderers, from `plugin-tabletop-sounds` |
| `client/terminal` | `tic-tac-toe-terminal` | The "Terminal" client: the board as text, for `bgs play`    |

## The HTML renderer

The smallest renderer of the protocol, in about 200 lines. The board is a grid of nine buttons:

- a click, a tap or Enter places the mark, and a free cell shows the mark on hover and focus;
- the arrow keys move between the cells;
- the status and the result are above the board, and screen readers hear each move.

## The Pixi renderer

The same game drawn on a canvas with Pixi, with the helpers of the Pixi kit:

- the marks grow stroke by stroke, and the winning line is drawn across the board;
- a click or a tap places the mark, and a free cell shows the mark on hover and focus;
- invisible buttons over the cells let the keys and screen readers play: Tab and the arrow keys move between the cells, and Enter places the mark;
- the board fits the screen, on a wide window and on a phone.
