import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Material,
  type Object3D,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import type { Kind } from 'playroom-clash/rules';

/**
 * The toys of Playroom Clash as 3D models, made of simple shapes. Each model stands on the origin,
 * faces +z, and is about 0.45 high. Its moving parts have names, so that `animateToy` finds them.
 */

type Paint = (color: string, options?: { metal?: boolean; flat?: boolean }) => MeshStandardMaterial;

const INK = '#3a2e2a';
const CREAM = '#fff7e6';

/** Adds a mesh to a parent at a place, and returns it. */
function put(
  parent: Object3D,
  geometry: BufferGeometry,
  material: Material,
  x: number,
  y: number,
  z: number,
): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

function group(parent: Object3D, name: string, x = 0, y = 0, z = 0): Group {
  const part = new Group();
  part.name = name;
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}

const sphere = (radius: number) => new SphereGeometry(radius, 20, 14);
const eyes = (parent: Object3D, paint: Paint, x: number, y: number, z: number, radius = 0.016) => {
  for (const side of [-1, 1]) put(parent, sphere(radius), paint(INK), side * x, y, z);
};

/** A jack-in-the-box: a box with an open lid, and a clown's head on a spring. */
function jack(root: Group, paint: Paint, seat: string): void {
  put(root, new BoxGeometry(0.34, 0.28, 0.34), paint('#f4b740'), 0, 0.14, 0);
  ['#e2574c', '#4c8fe2', '#5cb85c'].forEach((color, index) => {
    put(root, sphere(0.03), paint(color), (index - 1) * 0.09, 0.14, 0.17);
  });
  const hinge = group(root, 'lid', 0, 0.28, -0.17);
  put(hinge, new BoxGeometry(0.36, 0.025, 0.36), paint('#f9d77e'), 0, 0, 0.18);
  hinge.rotation.x = -1.95;
  const spring = group(root, 'spring', 0, 0.28, 0);
  for (let index = 0; index < 5; index++) {
    const coil = put(
      spring,
      new TorusGeometry(0.055, 0.012, 6, 18),
      paint('#c9d1d9', { metal: true }),
      0,
      index * 0.028,
      0,
    );
    coil.rotation.x = Math.PI / 2;
  }
  const head = group(root, 'head', 0, 0.42, 0);
  put(head, new TorusGeometry(0.075, 0.025, 8, 20), paint(seat), 0, 0, 0).rotation.x = Math.PI / 2;
  put(head, sphere(0.085), paint(CREAM), 0, 0.08, 0);
  put(head, new ConeGeometry(0.07, 0.13, 16), paint('#e2574c'), 0, 0.2, 0);
  put(head, sphere(0.022), paint('#e2574c'), 0, 0.075, 0.085);
  eyes(head, paint, 0.035, 0.1, 0.075);
}

/** A bouncy ball with a white band and a band in the player's colour. */
function ball(root: Group, paint: Paint, seat: string): void {
  const body = group(root, 'ball', 0, 0.18, 0);
  put(body, sphere(0.18), paint('#e2574c'), 0, 0, 0);
  put(body, new TorusGeometry(0.178, 0.022, 8, 32), paint(CREAM), 0, 0, 0).rotation.x = Math.PI / 2;
  put(body, new TorusGeometry(0.178, 0.018, 8, 32), paint(seat), 0, 0, 0);
}

/** A wind-up mouse on wheels, with a key in its back. */
function mouse(root: Group, paint: Paint, seat: string): void {
  const body = group(root, 'body');
  put(body, sphere(0.15), paint('#b9b2a8'), 0, 0.13, -0.02).scale.set(1, 0.75, 1.4);
  put(body, sphere(0.085), paint('#b9b2a8'), 0, 0.15, 0.17).scale.set(1, 1, 1.3);
  put(body, sphere(0.024), paint('#f2b8c6'), 0, 0.15, 0.285);
  for (const side of [-1, 1]) {
    put(body, sphere(0.06), paint('#f2b8c6'), side * 0.075, 0.24, 0.13).scale.set(1, 1, 0.35);
    const wheel = put(
      body,
      new CylinderGeometry(0.035, 0.035, 0.02, 14),
      paint(INK),
      side * 0.12,
      0.035,
      0.04,
    );
    wheel.rotation.z = Math.PI / 2;
  }
  eyes(body, paint, 0.045, 0.18, 0.255, 0.014);
  const tail = new CatmullRomCurve3([
    new Vector3(0, 0.1, -0.22),
    new Vector3(0.06, 0.06, -0.3),
    new Vector3(0.14, 0.08, -0.26),
    new Vector3(0.12, 0.14, -0.2),
  ]);
  put(body, new TubeGeometry(tail, 16, 0.01, 6), paint('#f2b8c6'), 0, 0, 0);
  const key = group(root, 'key', 0, 0.24, -0.06);
  put(
    key,
    new CylinderGeometry(0.014, 0.014, 0.08, 8),
    paint('#f4b740', { metal: true }),
    0,
    0.03,
    0,
  );
  for (const side of [-1, 1]) {
    put(key, sphere(0.045), paint(seat), side * 0.05, 0.09, 0).scale.set(1, 0.8, 0.3);
  }
}

/** A tin knight with a plume, a shield in the player's colour and a sword. */
function knight(root: Group, paint: Paint, seat: string): void {
  const tin = paint('#c9d1d9', { metal: true });
  for (const side of [-1, 1])
    put(root, new CylinderGeometry(0.035, 0.04, 0.1, 10), tin, side * 0.05, 0.05, 0);
  put(root, new CylinderGeometry(0.1, 0.12, 0.2, 16), tin, 0, 0.2, 0);
  put(root, new CylinderGeometry(0.125, 0.125, 0.025, 16), paint(seat), 0, 0.12, 0);
  const head = group(root, 'head', 0, 0.36, 0);
  put(head, new CylinderGeometry(0.08, 0.085, 0.12, 16), tin, 0, 0, 0);
  put(head, new SphereGeometry(0.08, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), tin, 0, 0.06, 0);
  put(head, new BoxGeometry(0.12, 0.018, 0.02), paint(INK), 0, 0.01, 0.078);
  const plume = put(head, new ConeGeometry(0.035, 0.16, 10), paint('#e2574c'), 0, 0.19, -0.03);
  plume.rotation.x = -0.4;
  const shield = put(
    root,
    new CylinderGeometry(0.09, 0.09, 0.02, 20),
    paint(seat),
    -0.13,
    0.22,
    0.05,
  );
  shield.rotation.set(Math.PI / 2, 0, -0.5);
  put(root, sphere(0.02), paint('#f4d03f', { metal: true }), -0.135, 0.22, 0.065);
  const arm = group(root, 'sword', 0.12, 0.22, 0.03);
  put(arm, new BoxGeometry(0.02, 0.24, 0.008), tin, 0, 0.1, 0);
  put(arm, new BoxGeometry(0.08, 0.02, 0.02), paint('#f4d03f', { metal: true }), 0, -0.02, 0);
}

/** A folded paper plane on a toy stand, with wing tips in the player's colour. */
function plane(root: Group, paint: Paint, seat: string): void {
  put(root, new CylinderGeometry(0.01, 0.01, 0.24, 8), paint(INK), 0, 0.12, 0);
  const flight = group(root, 'plane', 0, 0.27, 0);
  const geometry = new BufferGeometry();
  const nose = [0, 0, 0.26];
  const middle = [0, 0, -0.12];
  const keel = [0, -0.07, -0.12];
  // Two wings and the keel, as triangles.
  const points = [
    ...nose,
    -0.22,
    0.02,
    -0.18,
    ...middle,
    ...nose,
    ...middle,
    0.22,
    0.02,
    -0.18,
    ...nose,
    ...middle,
    ...keel,
  ];
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  geometry.computeVertexNormals();
  const paper = paint(CREAM, { flat: true });
  paper.side = DoubleSide;
  put(flight, geometry, paper, 0, 0, 0);
  for (const side of [-1, 1]) {
    const tip = put(flight, new ConeGeometry(0.03, 0.06, 3), paint(seat), side * 0.17, 0.02, -0.15);
    tip.rotation.x = Math.PI / 2;
  }
}

/** A sneaky cat, sitting, with a collar in the player's colour and a long tail. */
function cat(root: Group, paint: Paint, seat: string): void {
  const fur = paint('#4a4a4a');
  put(root, sphere(0.13), fur, 0, 0.13, -0.03).scale.set(1, 0.95, 1.25);
  put(root, new TorusGeometry(0.07, 0.018, 8, 20), paint(seat), 0, 0.22, 0.06).rotation.x =
    Math.PI / 2 - 0.4;
  const head = group(root, 'head', 0, 0.29, 0.08);
  put(head, sphere(0.1), fur, 0, 0, 0);
  for (const side of [-1, 1]) {
    const ear = put(head, new ConeGeometry(0.035, 0.08, 8), fur, side * 0.06, 0.09, 0);
    ear.rotation.z = -side * 0.3;
  }
  for (const side of [-1, 1]) put(head, sphere(0.022), paint('#f4d03f'), side * 0.04, 0.02, 0.085);
  put(head, sphere(0.014), paint('#f2b8c6'), 0, -0.015, 0.1);
  const tail = group(root, 'tail', 0, 0.06, -0.17);
  const curve = new CatmullRomCurve3([
    new Vector3(0, 0, 0),
    new Vector3(0, 0.08, -0.08),
    new Vector3(0, 0.2, -0.06),
    new Vector3(0.04, 0.28, 0),
  ]);
  put(tail, new TubeGeometry(curve, 20, 0.02, 8), fur, 0, 0, 0);
}

/** A teddy bear with a bow tie in the player's colour. */
function bear(root: Group, paint: Paint, seat: string): void {
  const fur = paint('#b07a4f');
  const light = paint('#e3b98f');
  const body = group(root, 'body');
  put(body, sphere(0.13), fur, 0, 0.14, 0).scale.set(1, 1.1, 0.95);
  put(body, sphere(0.085), light, 0, 0.13, 0.07).scale.set(1, 1, 0.6);
  for (const side of [-1, 1]) {
    put(body, sphere(0.05), fur, side * 0.125, 0.17, 0.04);
    put(body, sphere(0.055), fur, side * 0.075, 0.04, 0.07);
    put(body, new ConeGeometry(0.03, 0.05, 8), paint(seat), side * 0.03, 0.255, 0.085).rotation.z =
      (side * Math.PI) / 2;
  }
  const head = group(root, 'head', 0, 0.34, 0);
  put(head, sphere(0.1), fur, 0, 0, 0);
  for (const side of [-1, 1]) put(head, sphere(0.04), fur, side * 0.075, 0.08, -0.01);
  put(head, sphere(0.045), light, 0, -0.025, 0.085).scale.set(1, 0.8, 0.8);
  put(head, sphere(0.018), paint(INK), 0, -0.01, 0.12);
  eyes(head, paint, 0.04, 0.025, 0.085, 0.014);
}

/** A toy tank with tracks, a turret that turns, and a flag in the player's colour. */
function tank(root: Group, paint: Paint, seat: string): void {
  for (const side of [-1, 1]) {
    put(root, new BoxGeometry(0.08, 0.08, 0.42), paint('#3d4636'), side * 0.15, 0.05, 0);
    for (let index = 0; index < 4; index++) {
      const wheel = put(
        root,
        new CylinderGeometry(0.03, 0.03, 0.02, 12),
        paint(CREAM),
        side * 0.195,
        0.045,
        -0.15 + index * 0.1,
      );
      wheel.rotation.z = Math.PI / 2;
    }
  }
  put(root, new BoxGeometry(0.24, 0.08, 0.36), paint('#7d9166'), 0, 0.11, 0);
  const turret = group(root, 'turret', 0, 0.15, -0.02);
  put(turret, new CylinderGeometry(0.09, 0.1, 0.07, 18), paint('#93a87a'), 0, 0.035, 0);
  const barrel = put(
    turret,
    new CylinderGeometry(0.018, 0.018, 0.22, 10),
    paint('#5b6b4e'),
    0,
    0.04,
    0.14,
  );
  barrel.rotation.x = Math.PI / 2;
  put(turret, new CylinderGeometry(0.005, 0.005, 0.18, 6), paint(INK), -0.06, 0.15, -0.04);
  put(turret, new BoxGeometry(0.003, 0.05, 0.07), paint(seat), -0.06, 0.21, -0.005);
}

const BUILDERS: Readonly<Record<Kind, (root: Group, paint: Paint, seat: string) => void>> = {
  0: jack,
  1: ball,
  2: mouse,
  3: knight,
  4: plane,
  5: cat,
  6: bear,
  7: tank,
};

/**
 * Builds a toy. Its parts in the colour of the player are `seat`. A dim toy, which cannot be used
 * now, is half transparent.
 */
export function createToy(kind: Kind, seat: string, dim = false): Group {
  const paint: Paint = (color, { metal = false, flat = false } = {}) =>
    new MeshStandardMaterial({
      color,
      roughness: metal ? 0.3 : 0.55,
      metalness: metal ? 0.6 : 0,
      flatShading: flat,
      transparent: dim,
      opacity: dim ? 0.45 : 1,
    });
  const root = new Group();
  root.name = 'toy';
  BUILDERS[kind](root, paint, seat);
  return root;
}

/** Frees the shapes and materials of a toy. */
export function disposeToy(toy: Object3D): void {
  toy.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    (child.geometry as BufferGeometry).dispose();
    (child.material as Material).dispose();
  });
}

/** Moves the parts of a toy for a moment `t` in seconds, each kind of toy in its own way. */
export function animateToy(toy: Object3D, kind: Kind, t: number): void {
  const part = (name: string) => toy.getObjectByName(name);
  toy.rotation.set(0, 0, 0);
  toy.position.y = 0;
  switch (kind) {
    case 0: {
      // The spring stretches now and then, and the head pops up.
      const pop = Math.max(Math.sin(t * 1.8), 0) ** 4;
      const spring = part('spring');
      const head = part('head');
      const lid = part('lid');
      if (spring) spring.scale.y = 1 + pop * 1.4;
      if (head) head.position.y = 0.42 + pop * 0.16;
      if (head) head.rotation.z = 0.25 * pop * Math.sin(t * 9);
      if (lid) lid.rotation.x = -1.95 - pop * 0.2;
      break;
    }
    case 1: {
      // The ball bounces, and squashes where it lands.
      const ballPart = part('ball');
      const height = Math.abs(Math.sin(t * 2.6));
      const squash = 1 - 0.18 * Math.max(0, 1 - height / 0.15);
      if (ballPart) {
        ballPart.position.y = 0.18 * squash + height * 0.14;
        ballPart.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
        ballPart.rotation.x = t * 2;
      }
      break;
    }
    case 2: {
      // The key turns, and the mouse wiggles while it runs down.
      const key = part('key');
      const running = Math.max(Math.sin(t * 0.8), 0);
      if (key) key.rotation.y = t * 4;
      toy.rotation.y = 0.18 * Math.sin(t * 10) * running;
      break;
    }
    case 3: {
      // The knight sways and raises the sword.
      toy.rotation.z = 0.05 * Math.sin(t * 1.3);
      const sword = part('sword');
      if (sword) sword.rotation.x = -0.5 * Math.max(Math.sin(t * 1.1), 0);
      const head = part('head');
      if (head) head.rotation.y = 0.25 * Math.sin(t * 0.7);
      break;
    }
    case 4: {
      // The plane glides on its stand.
      const flight = part('plane');
      if (flight) {
        flight.position.y = 0.27 + 0.03 * Math.sin(t * 1.6);
        flight.rotation.z = 0.18 * Math.sin(t * 1.6 + 1);
        flight.rotation.x = 0.08 * Math.sin(t * 1.1);
      }
      break;
    }
    case 5: {
      // The cat swishes its tail and looks around.
      const tail = part('tail');
      const head = part('head');
      if (tail) tail.rotation.z = 0.45 * Math.sin(t * 2.2);
      if (head) head.rotation.y = 0.5 * Math.sin(t * 0.6);
      break;
    }
    case 6: {
      // The bear breathes and tilts its head.
      const body = part('body');
      const head = part('head');
      if (body) body.scale.setScalar(1 + 0.03 * Math.sin(t * 1.6));
      if (head) head.rotation.z = 0.15 * Math.sin(t * 1.1);
      break;
    }
    case 7: {
      // The turret scans, and the engine rumbles.
      const turret = part('turret');
      if (turret) turret.rotation.y = 0.6 * Math.sin(t * 0.6);
      toy.position.y = 0.004 * Math.abs(Math.sin(t * 23));
      break;
    }
  }
}
