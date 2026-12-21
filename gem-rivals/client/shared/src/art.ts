/**
 * Draws every image of the game as SVG. The images come from the card data, so a test can check
 * that the files in `assets` are up to date.
 */
import {
  SIZE,
  SPIRAL,
  CARDS,
  GEMS,
  LEVELS,
  ROYALS,
  TOKENS,
  type Ability,
  type JewelCard,
  type Level,
  type RoyalCard,
  type Token,
} from 'gem-rivals/rules';

export const TOKEN_COLORS: Readonly<Record<Token, { fill: string; light: string; dark: string }>> =
  {
    white: { fill: '#f1ede4', light: '#ffffff', dark: '#9b948a' },
    blue: { fill: '#2f6fd6', light: '#8fb8f5', dark: '#173d80' },
    green: { fill: '#2e9e5b', light: '#8be0ac', dark: '#155c32' },
    red: { fill: '#d63b3b', light: '#f59a9a', dark: '#7d1717' },
    black: { fill: '#3b3b46', light: '#8c8c9c', dark: '#16161c' },
    pearl: { fill: '#f3d9e6', light: '#ffffff', dark: '#b88aa3' },
    gold: { fill: '#e8b923', light: '#fbe38a', dark: '#8c6a0c' },
  };

const NEUTRAL = { fill: '#b9a77a', light: '#e6dbbd', dark: '#6b5d3a' };
const INK = '#1f2430';
const PAPER = '#fbf7ee';
const FONT = 'Georgia, serif';

const svg = (width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>\n`;

/** Points of a regular polygon around the middle of a box of 100. */
function polygon(corners: number, radius: number, turn = 0): string {
  return Array.from({ length: corners }, (_item, index) => {
    const angle = ((index / corners) * 360 + turn - 90) * (Math.PI / 180);
    return `${(50 + radius * Math.cos(angle)).toFixed(1)},${(50 + radius * Math.sin(angle)).toFixed(1)}`;
  }).join(' ');
}

/** The outline of each kind of token, in a box of 100. Each color has its own shape. */
function outline(token: Token, inset: number): string {
  const r = 42 - inset;
  switch (token) {
    case 'white':
    case 'pearl':
    case 'gold':
      return `<circle cx="50" cy="50" r="${r}"/>`;
    case 'blue': {
      const top = 6 + inset * 1.2;
      return `<path d="M50 ${top} C62 ${24 + inset} ${86 - inset} 44 ${86 - inset} 62 A${36 - inset} ${36 - inset} 0 0 1 ${14 + inset} 62 C${14 + inset} 44 38 ${24 + inset} 50 ${top} Z"/>`;
    }
    case 'green':
      return `<rect x="${10 + inset}" y="${10 + inset}" width="${80 - 2 * inset}" height="${80 - 2 * inset}" rx="${10 - inset / 3}"/>`;
    case 'red':
      return `<polygon points="${polygon(6, r + 2)}"/>`;
    case 'black':
      return `<polygon points="${polygon(4, r + 4)}"/>`;
  }
}

/** A crown, in a box of 100. */
const CROWN =
  '<path d="M14 72 L8 30 L32 50 L50 20 L68 50 L92 30 L86 72 Z"/><rect x="14" y="76" width="72" height="10" rx="3"/>';

/** A token: its shape, a lighter middle, and a shine. In a box of 100. */
function tokenBody(token: Token): string {
  const { fill, light, dark } = TOKEN_COLORS[token];
  const shape = (inset: number, attributes: string) =>
    outline(token, inset).replace('/>', ` ${attributes}/>`);
  if (token === 'pearl') {
    return `<defs><radialGradient id="pearl" cx="38%" cy="34%" r="70%"><stop offset="0" stop-color="#ffffff"/><stop offset="0.55" stop-color="${fill}"/><stop offset="1" stop-color="${dark}"/></radialGradient></defs><circle cx="50" cy="50" r="42" fill="url(#pearl)" stroke="${dark}" stroke-width="3"/><ellipse cx="38" cy="34" rx="12" ry="8" fill="#ffffff" opacity="0.8"/>`;
  }
  if (token === 'gold') {
    return `<circle cx="50" cy="50" r="42" fill="${fill}" stroke="${dark}" stroke-width="4"/><circle cx="50" cy="50" r="32" fill="none" stroke="${dark}" stroke-width="2" opacity="0.6"/><g transform="translate(26 26) scale(0.48)" fill="${dark}">${CROWN}</g>`;
  }
  // A cut gem: lit from the top left, with a table facet, and a sparkle on its rim.
  return [
    `<defs><radialGradient id="gem-${token}" cx="34%" cy="28%" r="80%"><stop offset="0" stop-color="${light}"/><stop offset="0.45" stop-color="${fill}"/><stop offset="1" stop-color="${dark}"/></radialGradient></defs>`,
    shape(0, `fill="url(#gem-${token})" stroke="${dark}" stroke-width="4"`),
    shape(14, `fill="${light}" opacity="0.4"`),
    `<path d="M50 10 L50 90 M10 50 L90 50" stroke="${light}" stroke-width="2" opacity="0.35"/>`,
    '<ellipse cx="36" cy="32" rx="10" ry="6" fill="#ffffff" opacity="0.75"/>',
    '<path d="M70 18 L72.5 25.5 L80 28 L72.5 30.5 L70 38 L67.5 30.5 L60 28 L67.5 25.5 Z" fill="#ffffff" opacity="0.9"/>',
  ].join('');
}

/** Places a drawing of a box of 100 with its middle at a point. */
const place = (x: number, y: number, size: number, body: string) =>
  `<g transform="translate(${x - size / 2} ${y - size / 2}) scale(${size / 100})">${body}</g>`;

/** The icon of an ability, in a box of 100. */
function abilityIcon(ability: Ability, color: Token | null): string {
  switch (ability) {
    case 'turn':
      return `<path d="M78 50 A28 28 0 1 1 64 25.8" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"/><polygon points="56,10 82,22 60,40" fill="${INK}"/>`;
    case 'token':
      return `<text x="30" y="66" font-family="${FONT}" font-size="44" font-weight="bold" text-anchor="middle" fill="${INK}">+</text>${place(66, 52, 54, tokenBody(color ?? 'white'))}`;
    case 'steal':
      return `<g fill="${INK}"><rect x="26" y="44" width="50" height="40" rx="14"/><rect x="28" y="20" width="10" height="34" rx="5"/><rect x="40" y="14" width="10" height="38" rx="5"/><rect x="52" y="16" width="10" height="36" rx="5"/><rect x="64" y="24" width="10" height="30" rx="5"/><rect x="12" y="46" width="22" height="10" rx="5" transform="rotate(35 23 51)"/></g>`;
    case 'privilege':
      return scrollBody();
  }
}

function scrollBody(): string {
  return `<rect x="22" y="18" width="56" height="64" rx="4" fill="#f5e6c4" stroke="#8a6d3b" stroke-width="4"/><rect x="14" y="10" width="72" height="14" rx="7" fill="#e3c98f" stroke="#8a6d3b" stroke-width="4"/><rect x="14" y="76" width="72" height="14" rx="7" fill="#e3c98f" stroke="#8a6d3b" stroke-width="4"/><path d="M32 38 H68 M32 50 H68 M32 62 H56" stroke="#8a6d3b" stroke-width="4" stroke-linecap="round"/><circle cx="66" cy="66" r="9" fill="#b3261e"/>`;
}

/** A star in the five colors: a joker joins any color. In a box of 100. */
function jokerStar(): string {
  const colors = ['white', 'blue', 'green', 'red', 'black'] as const;
  const points = Array.from({ length: 10 }, (_item, index) => {
    const radius = index % 2 === 0 ? 44 : 20;
    const angle = (index * 36 - 90) * (Math.PI / 180);
    return [50 + radius * Math.cos(angle), 50 + radius * Math.sin(angle)] as const;
  });
  const slices = colors.map((color, index) => {
    const [a, b, c] = [
      points[index * 2 + 9] ?? points[9],
      points[index * 2],
      points[index * 2 + 1],
    ];
    const corners = [a, b, c].map(
      (point) => point?.map((value) => value.toFixed(1)).join(',') ?? '',
    );
    return `<polygon points="50,50 ${corners.join(' ')}" fill="${TOKEN_COLORS[color].fill}"/>`;
  });
  const edge = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return `${slices.join('')}<polygon points="${edge}" fill="none" stroke="${INK}" stroke-width="3"/>`;
}

const levelDots = (level: Level, y: number, fill: string, size = 6) =>
  Array.from({ length: level }, (_item, index) => {
    const x = 125 + (index - (level - 1) / 2) * size * 3;
    return `<circle cx="${x}" cy="${y}" r="${size}" fill="${fill}" stroke="${INK}" stroke-width="1.5"/>`;
  }).join('');

const outlinedText = (x: number, y: number, size: number, text: string, anchor = 'start') =>
  `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="bold" text-anchor="${anchor}" fill="#ffffff" stroke="${INK}" stroke-width="${size / 9}" paint-order="stroke">${text}</text>`;

/** A jewel card of 250 × 350. */
export function drawCard(card: JewelCard): string {
  const { color, points, bonus, crowns, ability, cost, level } = card;
  const band = color === null ? NEUTRAL : color === 'joker' ? null : TOKEN_COLORS[color];
  const defs =
    color === 'joker'
      ? `<defs><linearGradient id="joker" x1="0" x2="1">${(['white', 'blue', 'green', 'red', 'black'] as const).map((each, index) => `<stop offset="${index / 4}" stop-color="${TOKEN_COLORS[each].fill}"/>`).join('')}</linearGradient></defs>`
      : '';
  const bandFill = band ? band.fill : 'url(#joker)';
  const edge = band ? band.dark : INK;
  const parts = [
    defs,
    `<rect x="3" y="3" width="244" height="344" rx="18" fill="${PAPER}" stroke="${edge}" stroke-width="6"/>`,
    `<path d="M3 21 A18 18 0 0 1 21 3 H229 A18 18 0 0 1 247 21 V108 H3 Z" fill="${bandFill}" stroke="${edge}" stroke-width="6"/>`,
    levelDots(level, 18, '#ffffff', 5),
  ];
  if (points > 0) parts.push(outlinedText(20, 74, 64, String(points)));
  for (let index = 0; index < crowns; index++) {
    const x = points > 0 ? 24 + index * 26 : 26 + index * 30;
    const y = points > 0 ? 82 : 40;
    const size = points > 0 ? 24 : 30;
    parts.push(
      `<g transform="translate(${x} ${y}) scale(${size / 100})" fill="#f7c948" stroke="${INK}" stroke-width="6">${CROWN}</g>`,
    );
  }
  if (color === 'joker') parts.push(place(196, 56, 74, jokerStar()));
  else if (color !== null && bonus === 2) {
    parts.push(place(214, 70, 56, tokenBody(color)), place(184, 46, 56, tokenBody(color)));
  } else if (color !== null) parts.push(place(196, 56, 70, tokenBody(color)));
  if (ability) {
    const tokenColor = color !== null && color !== 'joker' ? color : null;
    parts.push(
      `<circle cx="150" cy="200" r="50" fill="#ffffff" stroke="${edge}" stroke-width="3" opacity="0.9"/>`,
      place(150, 200, 76, abilityIcon(ability, tokenColor)),
    );
  }
  // The cost, from the bottom up.
  const costs = GEMS.filter((gem) => (cost[gem] ?? 0) > 0);
  costs.forEach((gem, index) => {
    const y = 316 - index * 44;
    const { fill, dark } = TOKEN_COLORS[gem];
    const text = gem === 'white' || gem === 'pearl' ? INK : '#ffffff';
    parts.push(
      `<circle cx="38" cy="${y}" r="19" fill="${fill}" stroke="${dark}" stroke-width="3"/>`,
      `<text x="38" y="${y + 9}" font-family="${FONT}" font-size="26" font-weight="bold" text-anchor="middle" fill="${text}">${cost[gem]}</text>`,
    );
  });
  return svg(250, 350, parts.join(''));
}

/** The back of a card of a level. */
export function drawBack(level: Level): string {
  const fill = ['#25365c', '#3d2a5c', '#5c2a33'][level - 1] ?? '#25365c';
  const pattern = Array.from({ length: 6 }, (_row, row) =>
    Array.from({ length: 4 }, (_column, column) => {
      const x = 36 + column * 52 + (row % 2) * 26;
      const y = 40 + row * 54;
      return `<polygon points="${x},${y - 12} ${x + 12},${y} ${x},${y + 12} ${x - 12},${y}" fill="#ffffff" opacity="0.08"/>`;
    }).join(''),
  ).join('');
  return svg(
    250,
    350,
    `<rect x="3" y="3" width="244" height="344" rx="18" fill="${fill}" stroke="#0d1220" stroke-width="6"/>${pattern}<rect x="20" y="20" width="210" height="310" rx="12" fill="none" stroke="#f7c948" stroke-width="3" opacity="0.7"/><circle cx="125" cy="175" r="56" fill="#0d1220" opacity="0.5"/>${place(125, 162, 70, tokenBody('gold'))}${levelDots(level, 225, '#f7c948', 9)}`,
  );
}

/** A royal card of 250 × 350. */
export function drawRoyal({ points, ability }: RoyalCard): string {
  const parts = [
    `<rect x="3" y="3" width="244" height="344" rx="18" fill="#f6ecd2" stroke="#8c6a0c" stroke-width="8"/>`,
    `<rect x="16" y="16" width="218" height="318" rx="12" fill="none" stroke="#e8b923" stroke-width="3"/>`,
    `<g transform="translate(55 70) scale(1.4)" fill="#e8b923" stroke="#8c6a0c" stroke-width="4">${CROWN}</g>`,
    outlinedText(30, 82, 64, String(points)),
  ];
  if (ability) {
    parts.push(
      `<circle cx="125" cy="262" r="46" fill="#ffffff" stroke="#8c6a0c" stroke-width="3"/>`,
      place(125, 262, 70, abilityIcon(ability, null)),
    );
  }
  return svg(250, 350, parts.join(''));
}

/** The board: 5 × 5 places on a plate, with the spiral that the bag fills. */
export function drawBoard(): string {
  const cell = 100;
  const center = (space: number) => [
    (space % SIZE) * cell + cell / 2 + 10,
    Math.floor(space / SIZE) * cell + cell / 2 + 10,
  ];
  const spiral = SPIRAL.map((space) => center(space).join(',')).join(' ');
  const holes = Array.from({ length: SIZE * SIZE }, (_item, space) => {
    const [x = 0, y = 0] = center(space);
    return `<circle cx="${x}" cy="${y}" r="40" fill="#1c1f29" stroke="#4b5068" stroke-width="3"/>`;
  }).join('');
  return svg(
    520,
    520,
    `<rect x="2" y="2" width="516" height="516" rx="28" fill="#2c3042" stroke="#8c6a0c" stroke-width="4"/><polyline points="${spiral}" fill="none" stroke="#e8b923" stroke-width="6" stroke-linejoin="round" opacity="0.35"/>${holes}`,
  );
}

/** Every image, by its path in the `assets` folder. */
export function drawAssets(): Record<string, string> {
  return {
    'board.svg': drawBoard(),
    'privilege.svg': svg(100, 100, scrollBody()),
    'crown.svg': svg(100, 100, `<g fill="#f7c948" stroke="${INK}" stroke-width="5">${CROWN}</g>`),
    ...Object.fromEntries(
      TOKENS.map((token) => [`tokens/${token}.svg`, svg(100, 100, tokenBody(token))]),
    ),
    ...Object.fromEntries(CARDS.map((card) => [`cards/${card.id}.svg`, drawCard(card)])),
    ...Object.fromEntries(LEVELS.map((level) => [`backs/${level}.svg`, drawBack(level)])),
    ...Object.fromEntries(ROYALS.map((royal) => [`royals/${royal.id}.svg`, drawRoyal(royal)])),
  };
}
