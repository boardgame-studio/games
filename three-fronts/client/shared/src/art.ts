/**
 * Draws every image of the game as SVG. The images come from the card data, so a test can check
 * that the files in `assets` are up to date.
 */
import {
  CARDS,
  FRONT_NAMES,
  FRONTS,
  ONGOING,
  WITHDRAWAL,
  type Card,
  type Front,
} from 'three-fronts/rules';

export const FRONT_COLORS: Readonly<Record<Front, { fill: string; light: string; dark: string }>> =
  {
    sky: { fill: '#4f8fd9', light: '#d5e6fa', dark: '#1d4a80' },
    ground: { fill: '#8a6a3d', light: '#eadcc4', dark: '#4a3518' },
    sea: { fill: '#1f8f8a', light: '#c8ecea', dark: '#0c4b48' },
    council: { fill: '#8d5bb5', light: '#e7d9f3', dark: '#4a2a66' },
    market: { fill: '#c98a1c', light: '#f7e4bf', dark: '#6e4706' },
    shadows: { fill: '#4b4f5c', light: '#d9dbe2', dark: '#1c1e25' },
  };

const INK = '#1f2430';
const PAPER = '#fbf7ee';
const FONT = 'Georgia, serif';

export const CARD_SIZE = { width: 120, height: 168 } as const;

const svg = (width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>\n`;

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/**
 * The symbol of each front in a box of 100. Each front has its own shape, so the fronts differ also
 * without colors.
 */
export function drawSymbol(front: Front, color: string): string {
  switch (front) {
    case 'sky':
      // A bird with open wings.
      return `<path d="M8 52 C26 30 42 34 50 50 C58 34 74 30 92 52 C74 44 60 48 50 66 C40 48 26 44 8 52 Z" fill="${color}"/>`;
    case 'ground':
      // Two mountains.
      return `<path d="M6 80 L36 26 L54 56 L66 38 L94 80 Z" fill="${color}"/>`;
    case 'sea':
      // Three waves.
      return [30, 52, 74]
        .map(
          (y) =>
            `<path d="M8 ${y} q10 -12 21 0 t21 0 t21 0 t21 0" fill="none" stroke="${color}" stroke-width="8" stroke-linecap="round"/>`,
        )
        .join('');
    case 'council':
      // A column with a roof.
      return `<path d="M50 10 L90 32 L10 32 Z M18 38 H82 V44 H18 Z M24 48 H34 V78 H24 Z M45 48 H55 V78 H45 Z M66 48 H76 V78 H66 Z M14 82 H86 V90 H14 Z" fill="${color}"/>`;
    case 'market':
      // A stack of coins.
      return [70, 54, 38]
        .map(
          (y) =>
            `<ellipse cx="50" cy="${y}" rx="34" ry="12" fill="${color}" stroke="${PAPER}" stroke-width="3"/>`,
        )
        .join('');
    case 'shadows':
      // An eye.
      return `<path d="M6 50 C26 18 74 18 94 50 C74 82 26 82 6 50 Z" fill="${color}"/><circle cx="50" cy="50" r="14" fill="${PAPER}"/><circle cx="50" cy="50" r="7" fill="${color}"/>`;
  }
}

/** Breaks a text into lines of at most `width` letters. */
function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + word.length + 1 > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

/** A lightning bolt for an instant ability, an infinity sign for an ongoing one. */
function abilityMark(card: Card, x: number, y: number): string {
  if (card.ability === null) return '';
  return ONGOING.has(card.ability)
    ? `<path d="M${x - 9} ${y} c0 -6 7 -6 9 0 c2 6 9 6 9 0 c0 -6 -7 -6 -9 0 c-2 6 -9 6 -9 0 Z" fill="none" stroke="${INK}" stroke-width="2.2"/>`
    : `<path d="M${x + 2} ${y - 9} L${x - 6} ${y + 2} H${x} L${x - 2} ${y + 9} L${x + 6} ${y - 2} H${x} Z" fill="${INK}"/>`;
}

export function drawCard(card: Card): string {
  const { width, height } = CARD_SIZE;
  const color = FRONT_COLORS[card.front];
  const lines = wrap(card.text, 21);
  const text = lines
    .map(
      (line, index) =>
        `<text x="${width / 2}" y="${118 + index * 11}" font-family="${FONT}" font-size="9.5" fill="${INK}" text-anchor="middle">${escape(line)}</text>`,
    )
    .join('');
  return svg(
    width,
    height,
    [
      `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="9" fill="${PAPER}" stroke="${color.dark}" stroke-width="2"/>`,
      `<rect x="5" y="5" width="${width - 10}" height="34" rx="6" fill="${color.fill}"/>`,
      `<text x="22" y="32" font-family="${FONT}" font-size="28" font-weight="bold" fill="${PAPER}" text-anchor="middle">${card.strength}</text>`,
      `<text x="${width / 2 + 10}" y="27" font-family="${FONT}" font-size="13" font-weight="bold" fill="${PAPER}" text-anchor="middle">${escape(card.name)}</text>`,
      `<g transform="translate(36 44) scale(0.48)" opacity="0.9">${drawSymbol(card.front, color.fill)}</g>`,
      `<rect x="10" y="${height - 62}" width="${width - 20}" height="1" fill="${color.dark}" opacity="0.4"/>`,
      card.ability === null
        ? `<text x="${width / 2}" y="130" font-family="${FONT}" font-size="10" font-style="italic" fill="${color.dark}" text-anchor="middle">No ability</text>`
        : text,
      `<g>${abilityMark(card, 16, 98)}</g>`,
    ].join(''),
  );
}

export function drawBack(): string {
  const { width, height } = CARD_SIZE;
  const stripes = Array.from(
    { length: 14 },
    (_item, index) =>
      `<path d="M${-60 + index * 18} ${height} L${index * 18 + 40} 0" stroke="#3b4a66" stroke-width="5"/>`,
  ).join('');
  return svg(
    width,
    height,
    [
      `<defs><clipPath id="inner"><rect x="8" y="8" width="${width - 16}" height="${height - 16}" rx="6"/></clipPath></defs>`,
      `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="9" fill="#26324a" stroke="#101827" stroke-width="2"/>`,
      `<g clip-path="url(#inner)">${stripes}</g>`,
      `<circle cx="${width / 2}" cy="${height / 2}" r="30" fill="#26324a" stroke="#c9b37a" stroke-width="3"/>`,
      `<path d="M${width / 2} ${height / 2 - 20} L${width / 2 + 18} ${height / 2 + 12} H${width / 2 - 18} Z" fill="none" stroke="#c9b37a" stroke-width="3"/>`,
      `<text x="${width / 2}" y="${height / 2 + 8}" font-family="${FONT}" font-size="14" font-weight="bold" fill="#c9b37a" text-anchor="middle">2</text>`,
    ].join(''),
  );
}

export const FRONT_SIZE = { width: 140, height: 84 } as const;

/** The board of a front: its symbol and name. */
export function drawFront(front: Front): string {
  const { width, height } = FRONT_SIZE;
  const color = FRONT_COLORS[front];
  return svg(
    width,
    height,
    [
      `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="10" fill="${color.light}" stroke="${color.dark}" stroke-width="2"/>`,
      `<g transform="translate(8 10) scale(0.5)">${drawSymbol(front, color.fill)}</g>`,
      `<text x="${width / 2 + 24}" y="${height / 2 + 7}" font-family="${FONT}" font-size="${FRONT_NAMES[front].length > 6 ? 16 : 20}" font-weight="bold" fill="${color.dark}" text-anchor="middle">${FRONT_NAMES[front]}</text>`,
    ].join(''),
  );
}

export function drawSupply(): string {
  return svg(
    40,
    40,
    `<circle cx="20" cy="20" r="18" fill="#e8c66a" stroke="#7a5a12" stroke-width="2"/><path d="M12 24 h16 v-6 l-8 -6 l-8 6 Z" fill="#7a5a12"/><text x="20" y="35" font-family="${FONT}" font-size="8" font-weight="bold" fill="#7a5a12" text-anchor="middle">+1</text>`,
  );
}

/** The card of the first or the second commander, with the points of a withdrawal. */
export function drawCommander(role: 'first' | 'second'): string {
  const width = 200;
  const height = 120;
  const rows = WITHDRAWAL.standard[role]
    .map((entry, index, all) => {
      const above = all[index - 1];
      const cards =
        above === undefined
          ? `${entry.cards}+`
          : above.cards - 1 === entry.cards
            ? `${entry.cards}`
            : `${entry.cards}–${above.cards - 1}`;
      return `<text x="20" y="${58 + index * 15}" font-family="${FONT}" font-size="12" fill="${INK}">${cards} cards</text><text x="${width - 20}" y="${58 + index * 15}" font-family="${FONT}" font-size="12" font-weight="bold" fill="${INK}" text-anchor="end">${entry.points}</text>`;
    })
    .join('');
  const fill = role === 'first' ? '#b8372f' : '#2f5fb8';
  return svg(
    width,
    height,
    [
      `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="10" fill="${PAPER}" stroke="${fill}" stroke-width="2"/>`,
      `<rect x="5" y="5" width="${width - 10}" height="28" rx="6" fill="${fill}"/>`,
      `<text x="${width / 2}" y="25" font-family="${FONT}" font-size="15" font-weight="bold" fill="${PAPER}" text-anchor="middle">${role === 'first' ? '1st commander' : '2nd commander'}</text>`,
      `<text x="${width / 2}" y="46" font-family="${FONT}" font-size="10" font-style="italic" fill="${INK}" text-anchor="middle">${role === 'first' ? 'Wins ties. ' : ''}Withdraw with:</text>`,
      rows,
    ].join(''),
  );
}

/** All images by their path in `assets`. */
export function drawAssets(): Record<string, string> {
  return {
    ...Object.fromEntries(CARDS.map((card) => [`cards/${card.id}.svg`, drawCard(card)])),
    ...Object.fromEntries(FRONTS.map((front) => [`fronts/${front}.svg`, drawFront(front)])),
    'back.svg': drawBack(),
    'supply.svg': drawSupply(),
    'commanders/first.svg': drawCommander('first'),
    'commanders/second.svg': drawCommander('second'),
  };
}
