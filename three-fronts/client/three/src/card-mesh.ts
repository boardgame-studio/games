import {
  BoxGeometry,
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Material,
} from 'three';
import { getCard } from 'three-fronts/rules';
import { CARD, type Look } from 'three-fronts-shared';
import { drawImage, type Images } from './images.js';

/** Units of the layout per unit of the world: a card is one unit wide. */
export const SCALE = 1 / CARD.width;
/** How thick a card is, in units of the world. */
export const THICKNESS = 0.014;
const WIDTH = 1;
const DEPTH = CARD.height / CARD.width;
/** The faces are drawn at this size, so that they stay sharp when the camera comes near. */
const PIXELS = { width: 400, height: 560 } as const;

const body = new BoxGeometry(WIDTH, THICKNESS, DEPTH);
const rim = new PlaneGeometry(WIDTH + 0.1, DEPTH + 0.1).rotateX(-Math.PI / 2);

/** Draws what a card shows on a canvas: its image, a note, and a changed strength. */
function drawLook(images: Images, look: Look): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = PIXELS.width;
  canvas.height = PIXELS.height;
  const context = canvas.getContext('2d');
  if (context) {
    const id = look.face === null ? 'back' : `cards/${look.face}`;
    if (!drawImage(context, images.get(id), PIXELS.width, PIXELS.height)) {
      context.fillStyle = look.face === null ? '#2f3a5a' : '#fbf7ee';
      context.fillRect(0, 0, PIXELS.width, PIXELS.height);
      if (look.face !== null) {
        context.fillStyle = '#1f2430';
        context.font = '700 44px Georgia, serif';
        context.textAlign = 'center';
        context.fillText(getCard(look.face).name, PIXELS.width / 2, PIXELS.height / 2);
      }
    }
    if (look.note) {
      context.fillStyle = 'rgba(0, 0, 0, 0.65)';
      context.fillRect(24, 26, PIXELS.width - 48, 64);
      context.fillStyle = '#f7c948';
      context.font = '700 40px system-ui, sans-serif';
      context.textAlign = 'center';
      context.fillText(look.note, PIXELS.width / 2, 72, PIXELS.width - 64);
    }
    if (look.strength !== null) {
      context.fillStyle = '#f7c948';
      context.beginPath();
      context.arc(PIXELS.width - 62, PIXELS.height - 62, 46, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = '#1f2430';
      context.font = '800 56px system-ui, sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(String(look.strength), PIXELS.width - 62, PIXELS.height - 60);
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Where a card is in the world, and how it lies. */
export interface Place {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** The width of the card, as a part of a full card. */
  readonly scale: number;
  readonly alpha: number;
  /** Turns the card up toward the camera, from 0 to 1, for a card that is lifted. */
  readonly tilt: number;
}

/**
 * One card: a thin box with its face on top and the back below. It keeps its place, so that it can
 * move to a new one, and it turns over for a flip.
 */
export class CardMesh {
  readonly group = new Group();
  readonly #images: Images;
  readonly #edge = new MeshStandardMaterial({ color: '#e8e1d2', roughness: 0.9 });
  readonly #top = new MeshStandardMaterial({ roughness: 0.75 });
  readonly #bottom = new MeshStandardMaterial({ roughness: 0.75 });
  readonly #back: CanvasTexture;
  readonly #rim = new Mesh(rim, new MeshBasicMaterial({ transparent: true }));
  readonly #body: Mesh;
  #look: Look | null = null;
  #place: Place = { x: 0, y: 0, z: 0, scale: 1, alpha: 1, tilt: 0 };
  /** How far the card has turned over, in radians. */
  #turn = 0;

  constructor(images: Images, key: string) {
    this.#images = images;
    this.#back = drawLook(images, { face: null, note: null, strength: null, outline: null });
    this.#bottom.map = this.#back;
    // The order of the faces of a box: right, left, top, bottom, front, back.
    this.#body = new Mesh(body, [
      this.#edge,
      this.#edge,
      this.#top,
      this.#bottom,
      this.#edge,
      this.#edge,
    ]);
    this.#body.castShadow = true;
    this.#body.receiveShadow = true;
    this.#body.userData.key = key;
    this.#rim.position.y = -THICKNESS / 2 - 0.002;
    this.#rim.visible = false;
    this.group.add(this.#rim, this.#body);
  }

  /** The mesh that a ray finds. */
  get body(): Mesh {
    return this.#body;
  }

  get look(): Look | null {
    return this.#look;
  }

  get place(): Place {
    return this.#place;
  }

  setLook(look: Look): void {
    const before = this.#look;
    this.#look = look;
    if (
      before?.face !== look.face ||
      before.note !== look.note ||
      before.strength !== look.strength
    ) {
      this.#top.map?.dispose();
      this.#top.map = drawLook(this.#images, look);
      this.#top.needsUpdate = true;
    }
    const rimMaterial = this.#rim.material;
    this.#rim.visible = look.outline !== null;
    if (look.outline) rimMaterial.color.set(look.outline);
  }

  setPlace(place: Place): void {
    this.#place = place;
    this.group.position.set(place.x, place.y, place.z);
    this.group.scale.setScalar(place.scale);
    this.#rotate();
    const isClear = place.alpha < 1;
    for (const material of this.#materials()) {
      material.transparent = isClear;
      material.opacity = place.alpha;
    }
  }

  /**
   * Turns the card over. At 0 it lies with the old look on top, and at 1 with the new one. The old
   * look is drawn below while it turns.
   */
  setTurn(progress: number, old: Look | null): void {
    if (progress >= 1 || old === null) {
      this.#turn = 0;
      this.#rotate();
      if (this.#bottom.map !== this.#back) {
        this.#bottom.map?.dispose();
        this.#bottom.map = this.#back;
        this.#bottom.needsUpdate = true;
      }
      return;
    }
    if (this.#bottom.map === this.#back) {
      this.#bottom.map = drawLook(this.#images, old);
      this.#bottom.needsUpdate = true;
    }
    // Over the short side, so that both faces read the right way up.
    this.#turn = Math.PI * (1 - progress);
    this.#rotate();
  }

  /** Burns the card away, from 0 to 1: it shakes, rises a little, reddens and fades. */
  setBurn(amount: number): void {
    const shake = Math.sin(amount * Math.PI * 9) * 0.06 * (1 - amount);
    this.group.position.set(this.#place.x + shake, this.#place.y + amount * 0.25, this.#place.z);
    this.group.rotation.z = shake * 1.5;
    const red = Math.min(amount * 2, 1);
    for (const material of [this.#top, this.#bottom, this.#edge]) {
      material.emissive.setRGB(red * 0.7, red * 0.15, 0);
      material.transparent = true;
      material.opacity = this.#place.alpha * (1 - amount);
    }
  }

  #rotate(): void {
    this.group.rotation.set(this.#turn - this.#place.tilt * 0.45, 0, 0);
  }

  #materials(): Material[] {
    return [this.#edge, this.#top, this.#bottom, this.#rim.material];
  }

  destroy(): void {
    this.group.removeFromParent();
    this.#top.map?.dispose();
    if (this.#bottom.map !== this.#back) this.#bottom.map?.dispose();
    this.#back.dispose();
    for (const material of this.#materials()) material.dispose();
  }
}
