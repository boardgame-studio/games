import type { Board, Token, Tokens } from '../src/rules/index.js';

const LETTERS: Record<string, Token> = {
  w: 'white',
  u: 'blue',
  g: 'green',
  r: 'red',
  k: 'black',
  p: 'pearl',
  o: 'gold',
};

/** Reads a board such as `wuu.. / ...`, row by row. A dot is an empty space. */
export function boardOf(text: string): Board {
  const letters = text.replaceAll(/[\s/]/g, '');
  if (letters.length !== 25) throw new Error(`A board needs 25 spaces, not ${letters.length}.`);
  return letters.split('').map((letter) => LETTERS[letter] ?? null);
}

export const tokensOf = (tokens: Partial<Tokens> = {}): Tokens => ({
  white: 0,
  blue: 0,
  green: 0,
  red: 0,
  black: 0,
  pearl: 0,
  gold: 0,
  ...tokens,
});
