import {
  BoxGeometry,
  CanvasTexture,
  ConeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  type BufferGeometry,
  type Vector3,
} from 'three';
import type { TerrainId } from 'playroom-clash/rules';

/**
 * The room around a terrain, as a scene of its own: for now the pillow fort, with walls of pillows,
 * a quilt for its floor and the cat asleep in its middle. Other terrains keep the plain board.
 *
 * Nothing here can be clicked, and nothing stands high where it could hide a base from the camera.
 */
export interface Scenery {
  readonly group: Group;
  /** Moves what lives in the scene, such as the breathing cat. Time in seconds. */
  readonly animate: (time: number) => void;
}

export interface SceneryInput {
  readonly terrain: TerrainId;
  /** The size of the board, in base steps. */
  readonly width: number;
  readonly height: number;
  /** Where a place is in the world. */
  readonly worldOf: (place: string) => Vector3;
  /** The places with a special, and what it is. */
  readonly specials: readonly { readonly place: string; readonly special: string }[];
  /** Places that are missing from the grid, in the world: the middle of the fort. */
  readonly holes: readonly Vector3[];
}

const PILLOW_COLORS = ['#e8d5f2', '#bfe0d9', '#f6d2b5', '#c9daf3', '#f3e6a8', '#f2c4cf'];

/**
 * A pillow: a sphere pushed out towards a box, so that it has soft sides and plump corners, and
 * squashed to its size.
 */
function pillowGeometry(width: number, height: number, depth: number): BufferGeometry {
  const geometry = new SphereGeometry(0.5, 28, 18);
  const position = geometry.getAttribute('position');
  const puff = (value: number, power: number) =>
    Math.sign(value) * Math.abs(value * 2) ** power * 0.5;
  for (let index = 0; index < position.count; index++) {
    position.setXYZ(
      index,
      puff(position.getX(index), 0.35) * width,
      puff(position.getY(index), 0.8) * height,
      puff(position.getZ(index), 0.35) * depth,
    );
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** A quilt of squares in soft blues, with stitches along its seams. */
function quiltTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (context) {
    const colors = ['#8fa9c4', '#a7bed6', '#7f9bb9', '#b7c9de'];
    const cell = size / 4;
    for (let row = 0; row < 4; row++) {
      for (let column = 0; column < 4; column++) {
        context.fillStyle = colors[(row * 3 + column) % colors.length] ?? '#8fa9c4';
        context.fillRect(column * cell, row * cell, cell, cell);
        // A little diamond in every other square.
        if ((row + column) % 2 === 0) {
          context.fillStyle = 'rgba(255, 255, 255, 0.18)';
          context.beginPath();
          context.moveTo(column * cell + cell / 2, row * cell + 14);
          context.lineTo(column * cell + cell - 14, row * cell + cell / 2);
          context.lineTo(column * cell + cell / 2, row * cell + cell - 14);
          context.lineTo(column * cell + 14, row * cell + cell / 2);
          context.fill();
        }
      }
    }
    context.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    context.lineWidth = 2;
    context.setLineDash([6, 5]);
    for (let line = 0; line <= 4; line++) {
      context.beginPath();
      context.moveTo(line * cell + 3, 0);
      context.lineTo(line * cell + 3, size);
      context.moveTo(0, line * cell + 3);
      context.lineTo(size, line * cell + 3);
      context.stroke();
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  return texture;
}

function soft(color: string): MeshStandardMaterial {
  return new MeshStandardMaterial({ color, roughness: 0.95 });
}

function shadowed<Item extends Mesh>(mesh: Item): Item {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** A sleeping cat, curled up, nose under its tail. Its body is the first child, for breathing. */
function createCat(): Group {
  const cat = new Group();
  const fur = soft('#e39a55');
  const dark = soft('#b86b2e');
  const pale = soft('#f6dcc0');
  const body = shadowed(new Mesh(new SphereGeometry(1, 28, 18), fur));
  body.scale.set(0.38, 0.2, 0.3);
  body.position.y = 0.19;
  cat.add(body);
  // Stripes across its back.
  for (const offset of [-0.16, 0, 0.16]) {
    const stripe = shadowed(new Mesh(new TorusGeometry(0.255, 0.018, 8, 24, Math.PI), dark));
    stripe.rotation.set(0, Math.PI / 2, 0);
    stripe.scale.set(1, 0.78, 1);
    stripe.position.set(offset, 0.19, 0);
    cat.add(stripe);
  }
  const head = shadowed(new Mesh(new SphereGeometry(0.15, 24, 16), fur));
  head.position.set(0.3, 0.17, 0.16);
  cat.add(head);
  const muzzle = shadowed(new Mesh(new SphereGeometry(0.07, 16, 12), pale));
  muzzle.position.set(0.38, 0.13, 0.25);
  cat.add(muzzle);
  for (const side of [-1, 1]) {
    const ear = shadowed(new Mesh(new ConeGeometry(0.055, 0.11, 4), fur));
    ear.position.set(0.3 + side * 0.07, 0.31, 0.12);
    ear.rotation.z = -side * 0.35;
    cat.add(ear);
    // Closed eyes: two little dark lines.
    const eye = new Mesh(new BoxGeometry(0.045, 0.01, 0.01), soft('#3a2e2a'));
    eye.position.set(0.3 + side * 0.055, 0.2, 0.305);
    eye.rotation.z = side * 0.25;
    cat.add(eye);
  }
  // The tail wraps around the front of the body, up to the nose.
  const tail = shadowed(new Mesh(new TorusGeometry(0.36, 0.05, 10, 32, Math.PI * 1.1), fur));
  tail.rotation.x = Math.PI / 2;
  tail.rotation.z = Math.PI * 0.55;
  tail.position.y = 0.07;
  cat.add(tail);
  const tip = shadowed(new Mesh(new SphereGeometry(0.055, 12, 10), pale));
  tip.position.set(Math.cos(Math.PI * 1.65) * 0.36, 0.07, -Math.sin(Math.PI * 1.65) * 0.36);
  cat.add(tip);
  // A round cushion to sleep on.
  const bed = shadowed(new Mesh(pillowGeometry(0.95, 0.1, 0.95), soft('#f2c4cf')));
  bed.position.y = 0.03;
  cat.add(bed);
  cat.rotation.y = 0.5;
  return cat;
}

/** The narrow door: two pillow posts and a soft arch, behind the base. */
function createDoor(): Group {
  const door = new Group();
  const cloth = soft('#c9daf3');
  for (const side of [-1, 1]) {
    const post = shadowed(new Mesh(pillowGeometry(0.13, 0.3, 0.13), cloth));
    post.position.set(side * 0.42, 0.15, 0);
    door.add(post);
  }
  const arch = shadowed(new Mesh(new TorusGeometry(0.42, 0.05, 10, 28, Math.PI), soft('#f3e6a8')));
  arch.position.y = 0.28;
  door.add(arch);
  return door;
}

/** The lost-and-found: an open cardboard box with odd things in it. */
function createBox(): Group {
  const box = new Group();
  const card = soft('#c79b63');
  const walls: [number, number, number, number, number][] = [
    [0, 0.11, -0.17, 0.36, 0.02],
    [0, 0.11, 0.17, 0.36, 0.02],
    [-0.17, 0.11, 0, 0.02, 0.36],
    [0.17, 0.11, 0, 0.02, 0.36],
  ];
  for (const [x, y, z, width, depth] of walls) {
    const wall = shadowed(new Mesh(new BoxGeometry(width, 0.22, depth), card));
    wall.position.set(x, y, z);
    box.add(wall);
  }
  const bottom = shadowed(new Mesh(new BoxGeometry(0.36, 0.02, 0.36), card));
  bottom.position.y = 0.01;
  box.add(bottom);
  // A flap that hangs open.
  const flap = shadowed(new Mesh(new BoxGeometry(0.36, 0.015, 0.16), soft('#d8ad74')));
  flap.position.set(0, 0.2, 0.24);
  flap.rotation.x = 0.9;
  box.add(flap);
  // A ball and a block peeking out.
  const ball = shadowed(new Mesh(new SphereGeometry(0.08, 16, 12), soft('#e8663d')));
  ball.position.set(-0.05, 0.2, -0.03);
  box.add(ball);
  const block = shadowed(new Mesh(new BoxGeometry(0.1, 0.1, 0.1), soft('#3d7bd9')));
  block.position.set(0.07, 0.2, 0.05);
  block.rotation.set(0.3, 0.6, 0.2);
  box.add(block);
  return box;
}

/** A row of pillows along a wall, from one point to another, one pillow every step. */
function wallOfPillows(
  group: Group,
  from: { x: number; z: number },
  to: { x: number; z: number },
  seed: number,
): void {
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  const count = Math.max(1, Math.round(length / 0.62));
  const angle = Math.atan2(to.x - from.x, to.z - from.z);
  for (let index = 0; index < count; index++) {
    const part = (index + 0.5) / count;
    const color = PILLOW_COLORS[(seed + index) % PILLOW_COLORS.length] ?? '#ffffff';
    const pillow = shadowed(
      new Mesh(pillowGeometry(0.34, 0.3, (length / count) * 1.08), soft(color)),
    );
    // Each pillow leans a little its own way, as if pushed into place by hand.
    const lean = Math.sin((seed + index) * 12.9898) * 0.12;
    pillow.position.set(from.x + (to.x - from.x) * part, 0.13, from.z + (to.z - from.z) * part);
    pillow.rotation.set(lean * 0.5, angle + lean, lean);
    group.add(pillow);
  }
}

/** A corner stack of pillows, each a little turned on the one below. */
function stackOfPillows(group: Group, at: { x: number; z: number }, count: number, seed: number) {
  for (let level = 0; level < count; level++) {
    const color = PILLOW_COLORS[(seed + level * 2) % PILLOW_COLORS.length] ?? '#ffffff';
    const pillow = shadowed(new Mesh(pillowGeometry(0.62, 0.24, 0.62), soft(color)));
    pillow.position.set(at.x, 0.12 + level * 0.22, at.z);
    pillow.rotation.y = seed * 0.7 + level * 0.45;
    group.add(pillow);
  }
}

function buildFort(input: SceneryInput): Scenery {
  const group = new Group();
  const halfWidth = input.width / 2 + 0.25;
  const halfDepth = input.height / 2 + 0.2;
  // The quilt, a little larger than the board, with its squares one base step across.
  const texture = quiltTexture();
  texture.repeat.set((halfWidth * 2) / 4, (halfDepth * 2) / 4);
  const quilt = new Mesh(
    new BoxGeometry(halfWidth * 2, 0.06, halfDepth * 2),
    new MeshStandardMaterial({ map: texture, roughness: 1 }),
  );
  quilt.position.y = -0.03;
  quilt.receiveShadow = true;
  group.add(quilt);
  // The walls, around the edge. The far and near sides leave a gap for each headquarters.
  const gap = 1.55;
  wallOfPillows(
    group,
    { x: -halfWidth, z: -halfDepth + 0.45 },
    { x: -halfWidth, z: halfDepth - 0.45 },
    0,
  );
  wallOfPillows(
    group,
    { x: halfWidth, z: -halfDepth + 0.45 },
    { x: halfWidth, z: halfDepth - 0.45 },
    3,
  );
  for (const side of [-1, 1]) {
    wallOfPillows(
      group,
      { x: -halfWidth + 0.45, z: side * halfDepth },
      { x: -gap, z: side * halfDepth },
      1 + side,
    );
    wallOfPillows(
      group,
      { x: gap, z: side * halfDepth },
      { x: halfWidth - 0.45, z: side * halfDepth },
      4 + side,
    );
  }
  // Towers at the corners: taller at the far side, lower at the near side, so they hide nothing.
  for (const [x, z, count] of [
    [-halfWidth, -halfDepth, 3],
    [halfWidth, -halfDepth, 3],
    [-halfWidth, halfDepth, 2],
    [halfWidth, halfDepth, 2],
  ] as const) {
    // Each corner starts its colours at its own place.
    stackOfPillows(group, { x, z }, count, (x > 0 ? 1 : 0) + (z > 0 ? 2 : 0));
  }
  // The cat sleeps in the hole in the middle.
  let cat: Group | null = null;
  for (const hole of input.holes) {
    cat = createCat();
    cat.position.set(hole.x, 0, hole.z);
    group.add(cat);
  }
  for (const { place, special } of input.specials) {
    const at = input.worldOf(place);
    if (special === 'narrow-door') {
      // Behind the base as the camera sees it, so that it never hides the troop on it.
      const door = createDoor();
      door.position.set(at.x, 0, at.z - 0.42);
      group.add(door);
    } else if (special === 'lost-and-found') {
      // Beside the base, towards the nearest corner.
      const box = createBox();
      box.position.set(at.x + Math.sign(at.x) * 0.56, 0, at.z + Math.sign(at.z) * 0.56);
      // Its open flap hangs outwards, away from the base.
      box.rotation.y = Math.atan2(Math.sign(at.x), Math.sign(at.z));
      group.add(box);
    }
  }
  const body = cat?.children[0];
  return {
    group,
    animate: (time) => {
      if (!body) return;
      // A slow breath, about every three seconds.
      const breath = Math.sin(time * 2.1) * 0.5 + 0.5;
      body.scale.set(0.38 + breath * 0.012, 0.2 + breath * 0.018, 0.3 + breath * 0.012);
    },
  };
}

/** The scenery of a terrain, or null when the terrain has none yet and keeps the plain board. */
export function createScenery(input: SceneryInput): Scenery | null {
  return input.terrain === 'fort' ? buildFort(input) : null;
}
