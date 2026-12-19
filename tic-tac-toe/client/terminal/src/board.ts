import type { View } from 'tic-tac-toe/rules';

/** The mark of each player: the first plays X, and the second O. */
export function markOf(view: View, playerId: string): string {
  return view.players.indexOf(playerId) === 0 ? 'X' : 'O';
}

/**
 * The board as text. A free cell shows its number, from 1 at the top left to 9 at the bottom
 * right, which is what the player types.
 */
export function drawBoard(view: View): string {
  const cell = (index: number) => {
    const owner = view.board[index];
    return owner ? markOf(view, owner) : String(index + 1);
  };
  const row = (first: number) => ` ${cell(first)} | ${cell(first + 1)} | ${cell(first + 2)}`;
  return [row(0), '---+---+---', row(3), '---+---+---', row(6)].join('\n');
}
