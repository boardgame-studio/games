import type { Assets } from '@boardgame-studio/renderer-kit-pixi';
import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { getCard } from 'three-fronts/rules';
import { CARD, type Look, type Pose } from 'three-fronts-shared';

/** One card on the table or in a hand. It keeps its place, so that it can move to a new one. */
/** Mixes two colours, from 0 (the first) to 1 (the second). */
function mixColor(from: number, to: number, amount: number): number {
  const channel = (shift: number) => {
    const a = (from >> shift) & 0xff;
    const b = (to >> shift) & 0xff;
    return Math.round(a + (b - a) * amount) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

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
  /** The shadow on the table, which falls further when the card is lifted. */
  readonly #shadow = new Graphics()
    .roundRect(-CARD.width / 2, -CARD.height / 2, CARD.width, CARD.height, 8)
    .fill({ color: '#000000', alpha: 0.28 });
  /** Everything of the card but its shadow, so that it can turn, lift and burn on its own. */
  readonly #body = new Container();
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
    this.#body.addChild(
      this.#face,
      this.#fallback,
      this.#noteBox,
      this.#note,
      this.#badge,
      this.#outline,
    );
    this.#shadow.position.set(2, 3);
    this.container.addChild(this.#shadow, this.#body);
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

  /** Lifts the card over the table, from 0 to 1: it grows a little and its shadow falls away. */
  setLift(amount: number): void {
    this.#body.scale.set(1 + amount * 0.08);
    this.#body.position.y = -amount * 8;
    this.#shadow.position.set(2 + amount * 10, 3 + amount * 14);
    this.#shadow.alpha = 1 - amount * 0.4;
  }

  /** Turns the card around its upright middle: 1 shows it flat, 0 shows its edge. */
  setSqueeze(amount: number): void {
    this.#body.scale.x = this.#body.scale.y * Math.max(amount, 0.02);
    this.#shadow.scale.x = Math.max(amount, 0.02);
  }

  /** Burns the card away, from 0 to 1: it shakes, reddens, grows a little and fades. */
  setBurn(amount: number): void {
    const shake = Math.sin(amount * Math.PI * 9) * 6 * (1 - amount);
    this.#body.position.x = shake;
    this.#body.scale.set(1 + amount * 0.12);
    this.#body.rotation = shake * 0.01;
    this.#face.tint = mixColor(0xffffff, 0xff5a3c, Math.min(amount * 2, 1));
    this.container.alpha = this.#pose.alpha * (1 - amount);
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
