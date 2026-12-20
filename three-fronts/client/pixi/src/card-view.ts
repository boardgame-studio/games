import type { Assets } from '@boardgame-studio/renderer-kit-pixi';
import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { getCard, type CardId } from 'three-fronts/rules';

/** Cards are drawn at this size and scaled. The images of the game have the same proportions. */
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

/** One card on the table or in a hand. It keeps its place, so that it can move to a new one. */
export class CardView {
  readonly container = new Container();
  readonly #assets: Assets;
  readonly #face = new Sprite();
  readonly #fallback = new Text({
    text: '',
    style: {
      fill: '#1f2430',
      fontSize: 15,
      fontWeight: '700',
      align: 'center',
      wordWrap: true,
      wordWrapWidth: CARD.width - 12,
    },
  });
  readonly #note = new Text({
    text: '',
    style: { fill: '#f7c948', fontSize: 14, fontWeight: '700', align: 'center' },
  });
  readonly #noteBox = new Graphics();
  readonly #badge = new Container();
  readonly #badgeText = new Text({
    text: '',
    style: { fill: '#1f2430', fontSize: 18, fontWeight: '800' },
  });
  readonly #outline = new Graphics();
  #look: Look | null = null;
  #pose: Pose = { x: 0, y: 0, width: CARD.width, alpha: 1 };

  constructor(assets: Assets) {
    this.#assets = assets;
    this.#face.width = CARD.width;
    this.#face.height = CARD.height;
    this.#face.position.set(-CARD.width / 2, -CARD.height / 2);
    this.#fallback.anchor.set(0.5);
    this.#note.anchor.set(0.5);
    this.#note.position.set(0, -CARD.height / 2 + 18);
    this.#badgeText.anchor.set(0.5);
    this.#badge.addChild(new Graphics().circle(0, 0, 15).fill('#f7c948'), this.#badgeText);
    this.#badge.position.set(CARD.width / 2 - 16, CARD.height / 2 - 16);
    this.container.addChild(
      this.#face,
      this.#fallback,
      this.#noteBox,
      this.#note,
      this.#badge,
      this.#outline,
    );
  }

  get pose(): Pose {
    return this.#pose;
  }

  get look(): Look | null {
    return this.#look;
  }

  setLook(look: Look): void {
    const before = this.#look;
    this.#look = look;
    if (before?.face !== look.face || before.note !== look.note) {
      const id = look.face === null ? 'back' : `cards/${look.face}`;
      const texture = this.#assets.getTexture(id);
      this.#face.texture = texture ?? Texture.WHITE;
      this.#face.tint = texture ? 0xffffff : look.face === null ? 0x2f3a5a : 0xfbf7ee;
      this.#face.width = CARD.width;
      this.#face.height = CARD.height;
      this.#fallback.text = !texture && look.face !== null ? getCard(look.face).name : '';
      this.#note.text = look.note ?? '';
      this.#noteBox.clear();
      if (look.note) {
        const width = Math.min(this.#note.width + 10, CARD.width - 8);
        this.#noteBox
          .roundRect(-width / 2, -CARD.height / 2 + 8, width, 20, 4)
          .fill({ color: '#000000', alpha: 0.65 });
      }
    }
    this.#badge.visible = look.strength !== null;
    this.#badgeText.text = look.strength === null ? '' : String(look.strength);
    this.#outline.clear();
    if (look.outline) {
      this.#outline
        .roundRect(-CARD.width / 2 - 3, -CARD.height / 2 - 3, CARD.width + 6, CARD.height + 6, 9)
        .stroke({ width: 5, color: look.outline });
    }
  }

  setPose(pose: Pose): void {
    this.#pose = pose;
    this.container.position.set(pose.x, pose.y);
    this.container.scale.set(pose.width / CARD.width);
    this.container.alpha = pose.alpha;
  }

  /** Squeezes the card sideways, from 1 to 0, for the first half of a flip. */
  setSqueeze(amount: number): void {
    this.container.scale.x = (this.#pose.width / CARD.width) * amount;
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
