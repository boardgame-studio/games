import type { CardId } from 'three-fronts/rules';

/** Cards are laid out at this size. The images of the game have the same proportions. */
export const CARD = { width: 100, height: 140 } as const;

/** What a card shows. */
export interface Look {
  /** The card, when its face shows. `null` shows the back. */
  readonly face: CardId | null;
  /** The name on a face-down card that its owner knows. */
  readonly note: string | null;
  /** A strength that differs from the printed one. */
  readonly strength: number | null;
  /** The color of the outline, for a card that can be chosen or is chosen. */
  readonly outline: string | null;
}

/** Where a card is: its middle, its width, and how much it shows. */
export interface Pose {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly alpha: number;
}

export interface Rectangle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
