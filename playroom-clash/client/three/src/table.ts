import {
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  MOUSE,
  type Object3D,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Raycaster,
  Scene,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  describeEvent,
  isHeadquarters,
  kindLabel,
  otherPlayer,
  specialOf,
  TERRAINS,
  TROOPS,
  type Command,
  type Event,
  type Kind,
  type Special,
  type Troop,
  type View,
} from 'playroom-clash/rules';
import {
  BACK_ASSET,
  baseCommand,
  buttonsOf,
  canPlace,
  describeBase,
  describeBox,
  describeCounts,
  describeDiscard,
  describeHiddenRack,
  describeKind,
  describeSpecial,
  discardOf,
  getSeatLooks,
  HIGHLIGHT,
  INK,
  instruction,
  isBaseUsable,
  layoutBoard,
  outlineOf,
  PAPER,
  specialAsset,
  targetsOf,
  TERRAIN_LOOKS,
  effectAsset,
  type BoardLayout,
  type Update,
} from 'playroom-clash-shared';
import type { BrowserHost, HostMessage } from '@boardgame-studio/renderer-protocol';
import { createAccessLayer, type AccessItem, type Rectangle } from './access.js';
import { loadImages, type Images } from './images.js';
import { animateToy, createToy, disposeToy } from './models.js';
import { createScenery, type Scenery } from './scenery.js';

/** How long a troop takes to drop onto its base, at the normal speed. */
const DURATION = 420;
/** A pointer that moves less than this, in pixels, taps. */
const TAP_DISTANCE = 5;
/** The angle of the camera over the table when it starts, in radians from the table. */
const ELEVATION = 0.95;
const FIELD_OF_VIEW = 40;
const BASE_RADIUS = 0.33;
const HQ_SIZE = 0.82;
/** The height a toy stands, for hit areas and the access layer. */
const STANDEE = 0.62;
/** The height of the pedestal under a troop, with its label on the front. */
const PEDESTAL = 0.19;
/** How much larger than their models the toys stand on the table. */
const TOY_SCALE = 1.3;
/** How far in front of the board the rack stands. */
const RACK_GAP = 1.25;
const RACK_STEP = 0.8;
/** How high a dragged troop floats over the board. */
const LIFT = 0.5;
const HIDDEN =
  'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap';

export interface Table {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

const ease = (progress: number) => 1 - (1 - progress) ** 3;
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Runs a function on each frame for a while, from 0 to 1. A signal can end it early. */
function tween(duration: number, signal: AbortSignal, onUpdate: (progress: number) => void) {
  return new Promise<void>((resolve) => {
    if (duration <= 0) {
      onUpdate(1);
      resolve();
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const progress = signal.aborted ? 1 : Math.min((now - start) / duration, 1);
      onUpdate(ease(progress));
      if (progress < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

/** A square texture drawn on a canvas. */
function canvasTexture(
  size: number | readonly [number, number],
  draw: (context: CanvasRenderingContext2D) => void,
): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = typeof size === 'number' ? size : size[0];
  canvas.height = typeof size === 'number' ? size : size[1];
  const context = canvas.getContext('2d');
  if (context) draw(context);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function button(text: string, isPrimary: boolean, onclick: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  element.style.cssText =
    `min-height: 40px; padding: 4px 16px; border: 2px solid ${INK}; border-radius: 20px; cursor: pointer;` +
    `font: 600 15px system-ui, sans-serif; color: ${INK}; background: ${isPrimary ? HIGHLIGHT : PAPER}`;
  element.addEventListener('click', onclick);
  return element;
}

/**
 * The table of one player in 3D. The board lies on a floor, with a standee for the troop on top of
 * each base and a stack of discs under it, and the player's rack stands in front of the board. The
 * camera turns with a drag on the floor and zooms with the wheel or two fingers. The words and
 * buttons stay around the table, as elements of the page.
 */
export async function createTable(
  host: BrowserHost,
  send: (command: Command) => void,
): Promise<Table> {
  const root = document.createElement('div');
  root.style.cssText =
    'position: relative; width: 100%; height: 100%; overflow: hidden; display: grid;' +
    `grid-template-rows: auto 1fr auto; background: #2b2420; color: ${PAPER}; font: 15px system-ui, sans-serif`;
  const header = document.createElement('div');
  header.style.cssText = 'text-align: center; padding: 8px 12px 4px';
  const status = document.createElement('p');
  status.style.cssText = 'margin: 0; font-size: 20px; font-weight: 700';
  const score = document.createElement('p');
  score.style.cssText = 'margin: 2px 0 0; color: #f3e2c4; font-size: 14px';
  const info = document.createElement('p');
  info.style.cssText = `margin: 2px 0 0; min-height: 1.3em; color: ${HIGHLIGHT}; font-size: 14px`;
  header.append(status, score, info);
  const stage = document.createElement('div');
  stage.style.cssText = 'position: relative; min-width: 0; min-height: 0; touch-action: none';
  const bar = document.createElement('div');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Choices');
  bar.style.cssText =
    'display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; align-items: center; padding: 8px; min-height: 56px';
  const alert = document.createElement('p');
  alert.setAttribute('role', 'alert');
  alert.style.cssText = HIDDEN;
  const announcer = document.createElement('p');
  announcer.setAttribute('aria-live', 'polite');
  announcer.style.cssText = HIDDEN;
  root.append(header, stage, bar, alert, announcer);
  host.element.append(root);

  const missing = new Set<string>();
  const images: Images = await loadImages(host.assets, (id) => {
    if (missing.has(id)) return;
    missing.add(id);
    host.reportNotice(`Playroom Clash: the image "${id}" could not load.`);
  });

  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.domElement.style.cssText = 'display: block; width: 100%; height: 100%';
  stage.append(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 200);
  scene.add(new HemisphereLight('#fff8ec', '#3a2e2a', 1.5));
  const sun = new DirectionalLight('#ffffff', 2.1);
  sun.position.set(-4, 11, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 40 });
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);
  const floorMaterial = new MeshStandardMaterial({ color: TERRAIN_LOOKS.rug.floor, roughness: 1 });
  const floor = new Mesh(new PlaneGeometry(60, 60).rotateX(-Math.PI / 2), floorMaterial);
  floor.position.y = -0.2;
  floor.receiveShadow = true;
  scene.add(floor);
  /** The board, built again when the terrain or the viewer changes. */
  const boardGroup = new Group();
  /** The room around the terrain, when it has one. It lives in the board group. */
  let scenery: Scenery | null = null;
  /** The troops, the highlights and the rack, built again at each drawing. */
  const pieces = new Group();
  scene.add(boardGroup, pieces);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
  controls.minDistance = 3;
  controls.maxDistance = 25;
  controls.maxPolarAngle = 1.3;
  controls.addEventListener('change', () => {
    describe();
    render();
  });

  const layer = createAccessLayer({
    label: 'Board',
    onActivate: (id) => {
      activate(id);
    },
  });
  stage.append(layer.element);

  // Shapes and materials that the pieces share. The board's own are freed with it.
  // A toy block under each troop, and thin plates for the troops covered in its stack.
  const pedestal = new BoxGeometry(0.5, PEDESTAL, 0.5);
  const disc = new BoxGeometry(0.54, 0.05, 0.54);
  const label = new PlaneGeometry(0.47, 0.17);
  const crate = new BoxGeometry(0.4, 0.4, 0.4);
  // An unseen box around a toy, so that a tap on any part of it finds the troop.
  const hitBox = new BoxGeometry(0.5, 0.7, 0.5).translate(0, 0.35, 0);
  const hitMaterial = new MeshBasicMaterial({ visible: false });
  // A torus with four sides, turned by 45°, is a square frame.
  const ring = new TorusGeometry((BASE_RADIUS + 0.08) * Math.SQRT2, 0.035, 8, 4)
    .rotateX(Math.PI / 2)
    .rotateY(Math.PI / 4);
  const hqRing = new TorusGeometry(HQ_SIZE * 0.68, 0.04, 8, 4)
    .rotateX(Math.PI / 2)
    .rotateY(Math.PI / 4);
  const discMaterial = new MeshStandardMaterial({ color: '#d9cbb3', roughness: 0.6 });
  const ringMaterial = new MeshBasicMaterial({ color: HIGHLIGHT });
  const hoverMaterial = new MeshBasicMaterial({ color: PAPER });
  const boxMaterial = new MeshStandardMaterial({ color: '#b5835a', roughness: 0.8 });
  const boxShape = new BoxGeometry(0.9, 0.3, 0.6);
  const labelMaterials = new Map<Kind, MeshBasicMaterial>();
  const seatMaterials = new Map<string, MeshStandardMaterial>();
  const backMaterials = new Map<string, MeshBasicMaterial>();

  /** The pedestal of a troop, in the colour of its owner. */
  function seatMaterial(color: string): MeshStandardMaterial {
    const material =
      seatMaterials.get(color) ?? new MeshStandardMaterial({ color, roughness: 0.55 });
    seatMaterials.set(color, material);
    return material;
  }

  /** The back of a hidden troop, on a block of its owner's colour. */
  function backMaterial(color: string): MeshBasicMaterial {
    const known = backMaterials.get(color);
    if (known) return known;
    const material = new MeshBasicMaterial({
      side: DoubleSide,
      map: canvasTexture(256, (context) => {
        context.fillStyle = color;
        context.strokeStyle = INK;
        context.lineWidth = 10;
        context.beginPath();
        context.roundRect(8, 8, 240, 240, 40);
        context.fill();
        context.stroke();
        const image = images.get(BACK_ASSET);
        if (image && image.naturalWidth > 0) context.drawImage(image, 38, 38, 180, 180);
      }),
    });
    backMaterials.set(color, material);
    return material;
  }

  /** The label on the front of a pedestal: the strength of the troop and its effect. */
  function labelMaterial(kind: Kind): MeshBasicMaterial {
    const known = labelMaterials.get(kind);
    if (known) return known;
    const material = new MeshBasicMaterial({
      map: canvasTexture([256, 92], (context) => {
        context.fillStyle = PAPER;
        context.fillRect(0, 0, 256, 92);
        context.fillStyle = HIGHLIGHT;
        context.strokeStyle = INK;
        context.lineWidth = 5;
        context.beginPath();
        context.arc(70, 46, 38, 0, Math.PI * 2);
        context.fill();
        context.stroke();
        context.fillStyle = INK;
        context.font = '700 50px system-ui, sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText(kindLabel(kind), 70, 49);
        const image = images.get(effectAsset(kind));
        if (image && image.naturalWidth > 0) context.drawImage(image, 146, 6, 80, 80);
      }),
    });
    labelMaterials.set(kind, material);
    return material;
  }

  /** The models of the troops on the table, kept from one drawing to the next by where they are. */
  const models = new Map<string, Group>();
  const modelsUsed = new Set<string>();
  function modelOf(key: string, kind: Kind, color: string, dim: boolean): Group {
    const full = `${key}:${String(kind)}:${color}:${String(dim)}`;
    modelsUsed.add(full);
    let holder = models.get(full);
    if (!holder) {
      holder = new Group();
      holder.add(createToy(kind, color, dim));
      models.set(full, holder);
    }
    return holder;
  }
  function dropUnusedModels(): void {
    for (const [key, holder] of models) {
      if (modelsUsed.has(key)) continue;
      disposeToy(holder);
      models.delete(key);
    }
    modelsUsed.clear();
  }

  let update: Update | null = null;
  let looks: ReturnType<typeof getSeatLooks> = {};
  const lookOf = (id: string) => looks[id] ?? { color: PAPER, tint: PAPER };
  let board: BoardLayout | null = null;
  let builtFor: string | null = null;
  let isWaiting = false;
  let picked: number | null = null;
  let hovered: string | null = null;
  let focused: string | null = null;
  /** How far each newly placed troop has dropped, from 0 to 1. */
  const dropped = new Map<string, number>();
  let hitMeshes: Object3D[] = [];
  let framed: string | null = null;
  let press: {
    x: number;
    y: number;
    hit: string | null;
    canDrag: boolean;
    isMoving: boolean;
  } | null = null;
  let dragAt: Vector3 | null = null;
  const abort = new AbortController();
  const raycaster = new Raycaster();
  const lifted = new Plane(new Vector3(0, 1, 0), -LIFT);

  /** The toys move their parts while they stand, each kind in its own way. */
  let idleFrame = 0;
  function idle(now: number): void {
    for (const actor of actors) animateToy(actor.toy, actor.kind, now / 1000 + actor.phase);
    scenery?.animate(now / 1000);
    renderer.render(scene, camera);
    idleFrame = requestAnimationFrame(idle);
  }
  if (!prefersReducedMotion()) idleFrame = requestAnimationFrame(idle);

  let frame = 0;
  function render(): void {
    if (frame !== 0) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      renderer.render(scene, camera);
    });
  }

  const nameOf = (id: string) => update?.names[id] ?? id;
  const pickedKind = (): Kind | null =>
    picked === null ? null : ((update?.view.rack[picked] ?? null) as Kind | null);

  /** Where a place is in the world: the board's middle is at the origin, the viewer's side at +z. */
  const worldOf = (place: string): Vector3 => {
    const { x, y } = board?.at(place) ?? { x: 0, y: 0 };
    return new Vector3(x - (board?.width ?? 0) / 2, 0, y - (board?.height ?? 0) / 2);
  };
  const rackOf = (index: number): Vector3 => {
    const count = update?.view.rack.length ?? 0;
    return new Vector3(
      (index - (count - 1) / 2) * RACK_STEP,
      0,
      (board?.height ?? 0) / 2 + RACK_GAP,
    );
  };

  const isToyLegal = (index: number) => {
    const kind = update?.view.rack[index];
    return !isWaiting && update !== null && kind !== undefined && canPlace(update, kind);
  };
  const isBaseLive = (place: string) =>
    update !== null && !isWaiting && isBaseUsable(update, pickedKind(), place);

  function sendOnce(command: Command | null): void {
    if (!command || isWaiting) return;
    isWaiting = true;
    picked = null;
    alert.textContent = '';
    send(command);
    paint();
  }

  function showBase(place: string): void {
    if (!update) return;
    const rule = describeSpecial(update.view, place);
    const label = describeBase(update.view, place, update.names);
    info.textContent = rule ? `${label}. ${rule}` : label;
  }

  function showToy(index: number): void {
    const kind = update?.view.rack[index];
    if (kind !== undefined) info.textContent = `${describeKind(kind)}: ${TROOPS[kind]?.rule ?? ''}`;
  }

  /** Does what a tap, a click or Enter on a thing means. */
  function activate(id: string): void {
    const current = update;
    if (!current || isWaiting) return;
    const [kind, value = ''] = id.split(':');
    if (kind === 'toy') {
      const index = Number(value);
      if (!isToyLegal(index)) return;
      picked = picked === index ? null : index;
      showToy(index);
    } else if (kind === 'base') {
      const command = baseCommand(current, pickedKind(), value);
      if (command) {
        sendOnce(command);
        return;
      }
      picked = null;
    }
    paint();
  }

  /** Points a ray from the camera through a point of the page. */
  function aim(clientX: number, clientY: number): void {
    const bounds = renderer.domElement.getBoundingClientRect();
    raycaster.setFromCamera(
      new Vector2(
        ((clientX - bounds.left) / bounds.width) * 2 - 1,
        -((clientY - bounds.top) / bounds.height) * 2 + 1,
      ),
      camera,
    );
  }

  /** The base or troop of the rack under the ray. */
  function hitAt(except: string | null = null): string | null {
    for (const found of raycaster.intersectObjects(hitMeshes, false)) {
      const hit = found.object.userData.hit as string | undefined;
      if (hit !== undefined && hit !== except) return hit;
    }
    return null;
  }

  // Before the camera controls, so that a troop that is dragged does not also turn the camera.
  const handleDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.target !== renderer.domElement) return;
    aim(event.clientX, event.clientY);
    const hit = hitAt();
    const canDrag = hit?.startsWith('toy:') === true && isToyLegal(Number(hit.slice(4)));
    press = { x: event.clientX, y: event.clientY, hit, canDrag, isMoving: false };
    controls.enabled = !canDrag;
  };

  const handleMove = (event: PointerEvent) => {
    aim(event.clientX, event.clientY);
    if (!press) {
      if (event.target !== renderer.domElement) return;
      const hit = hitAt();
      if (hit !== hovered) {
        hovered = hit;
        if (hit?.startsWith('base:')) showBase(hit.slice(5));
        if (hit?.startsWith('toy:')) showToy(Number(hit.slice(4)));
        renderer.domElement.style.cursor = hit ? 'pointer' : 'default';
        paint();
      }
      return;
    }
    if (
      !press.isMoving &&
      Math.hypot(event.clientX - press.x, event.clientY - press.y) < TAP_DISTANCE
    )
      return;
    press.isMoving = true;
    if (!press.canDrag || !press.hit) return;
    picked = Number(press.hit.slice(4));
    dragAt = raycaster.ray.intersectPlane(lifted, new Vector3());
    paint();
  };

  const handleUp = (event: PointerEvent) => {
    const pressed = press;
    if (!pressed) return;
    press = null;
    controls.enabled = true;
    aim(event.clientX, event.clientY);
    dragAt = null;
    if (!pressed.isMoving) {
      const hit = hitAt();
      if (hit) activate(hit);
      else if (picked !== null) {
        picked = null;
        paint();
      }
      return;
    }
    if (!pressed.canDrag) return;
    const target = hitAt(pressed.hit);
    const kind = pickedKind();
    if (update && kind !== null && target?.startsWith('base:')) {
      const command = baseCommand(update, kind, target.slice(5));
      if (command?.type === 'PLACE') {
        sendOnce(command);
        return;
      }
    }
    picked = null;
    paint();
  };

  const handleCancel = () => {
    press = null;
    dragAt = null;
    controls.enabled = true;
    paint();
  };

  stage.addEventListener('pointerdown', handleDown, { capture: true });
  window.addEventListener('pointermove', handleMove);
  window.addEventListener('pointerup', handleUp);
  window.addEventListener('pointercancel', handleCancel);
  stage.addEventListener('contextmenu', (event) => {
    event.preventDefault();
  });
  layer.element.addEventListener('focusin', (event) => {
    const id = event.target instanceof HTMLElement ? event.target.dataset.id : undefined;
    focused = id ?? null;
    if (id?.startsWith('base:')) showBase(id.slice(5));
    if (id?.startsWith('toy:')) showToy(Number(id.slice(4)));
    paint();
  });
  layer.element.addEventListener('focusout', () => {
    focused = null;
    paint();
  });

  const resize = new ResizeObserver(() => {
    const { clientWidth, clientHeight } = stage;
    if (clientWidth === 0 || clientHeight === 0) return;
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    framed = null;
    paint();
    render();
  });
  resize.observe(stage);

  /** Puts the camera over the table, so that the board and the rack show. */
  function frameCamera(next: BoardLayout, key: string): void {
    if (framed === key) return;
    framed = key;
    const width = next.width + 3.4;
    const depth = next.height + 1 + RACK_GAP * 4;
    const middle = new Vector3(0, 0, 0.2);
    const half = Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
    const distance =
      Math.max((depth * Math.sin(ELEVATION)) / 2 / half, width / 2 / (half * camera.aspect)) * 1.05;
    controls.target.copy(middle);
    camera.position.set(
      middle.x,
      middle.y + distance * Math.sin(ELEVATION),
      middle.z + distance * Math.cos(ELEVATION),
    );
    controls.update();
  }

  /** Frees what a group holds on the graphics card, except the shared shapes and materials. */
  function disposeBoard(): void {
    boardGroup.traverse((child) => {
      if (!(child instanceof Mesh)) return;
      (child.geometry as BoxGeometry).dispose();
      const materials = (
        Array.isArray(child.material) ? child.material : [child.material]
      ) as MeshStandardMaterial[];
      for (const material of materials) {
        material.map?.dispose();
        material.dispose();
      }
    });
    boardGroup.clear();
    scenery = null;
  }

  /** Builds the board of a terrain: the wood, the regions, the paths, the bases and their medals. */
  function buildBoard(view: View, next: BoardLayout): void {
    disposeBoard();
    const look = TERRAIN_LOOKS[view.terrain];
    floorMaterial.color.set(look.floor);
    scene.background = new Color(look.floor).multiplyScalar(0.7);
    const terrain = TERRAINS[view.terrain];
    // The gaps in the grid of bases, where they are in the world; the second player sees it turned.
    const turn = worldOf('hq-1').z < 0 ? -1 : 1;
    const holes: Vector3[] = [];
    for (let row = 1; row < terrain.height; row++) {
      for (let column = 1; column < terrain.width; column++) {
        const place = `${String.fromCharCode(96 + column)}${String(row)}`;
        if (terrain.positions[place]) continue;
        holes.push(
          new Vector3((column - next.width / 2) * turn, 0, (row - next.height / 2) * turn),
        );
      }
    }
    scenery = createScenery({
      terrain: view.terrain,
      width: next.width,
      height: next.height,
      worldOf: (place) => worldOf(place),
      specials: next.places.flatMap((place) => {
        const special = specialOf(view, place);
        return special ? [{ place, special }] : [];
      }),
      holes,
    });
    if (scenery) {
      boardGroup.add(scenery.group);
    } else {
      // The ground follows the outline of the bases, with a rounded edge.
      const outline = new Shape();
      outlineOf(next, 0.5).forEach(({ x, y }, index) => {
        const point = [x - next.width / 2, -(y - next.height / 2)] as const;
        if (index === 0) outline.moveTo(...point);
        else outline.lineTo(...point);
      });
      const slab = new Mesh(
        new ExtrudeGeometry(outline, {
          depth: 0.14,
          bevelEnabled: true,
          bevelThickness: 0.03,
          bevelSize: 0.1,
          bevelSegments: 3,
        }).rotateX(-Math.PI / 2),
        new MeshStandardMaterial({ color: look.ground, roughness: 0.8 }),
      );
      // Its top, with the bevel, is level with the table at 0.
      slab.position.y = -0.17;
      slab.receiveShadow = true;
      boardGroup.add(slab);
    }
    for (const region of next.regions) {
      const points = region.border.map((place) => worldOf(place));
      const [first, ...rest] = points;
      if (!first) continue;
      const shape = new Shape();
      shape.moveTo(first.x, -first.z);
      for (const point of rest) shape.lineTo(point.x, -point.z);
      const owner = view.claimed[region.id];
      const surface = new Mesh(
        new ShapeGeometry(shape).rotateX(-Math.PI / 2),
        new MeshStandardMaterial({
          color: owner ? lookOf(owner).tint : '#ffffff',
          transparent: owner === undefined,
          opacity: owner ? 1 : 0.2,
          roughness: 0.9,
        }),
      );
      surface.position.y = 0.005;
      surface.receiveShadow = true;
      boardGroup.add(surface);
      const center = next.regionCenter(region);
      const medal = new Mesh(new CylinderGeometry(0.2, 0.2, 0.04, 32), [
        new MeshStandardMaterial({ color: owner ? lookOf(owner).color : HIGHLIGHT }),
        new MeshStandardMaterial({
          map: canvasTexture(128, (context) => {
            context.fillStyle = owner ? lookOf(owner).color : HIGHLIGHT;
            context.fillRect(0, 0, 128, 128);
            context.fillStyle = INK;
            context.font = '700 84px system-ui, sans-serif';
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.fillText(String(region.medals), 64, 70);
          }),
        }),
        new MeshStandardMaterial({ color: owner ? lookOf(owner).color : HIGHLIGHT }),
      ]);
      medal.position.set(center.x - next.width / 2, 0.03, center.y - next.height / 2);
      boardGroup.add(medal);
    }
    for (const [a, b] of next.links) {
      const from = worldOf(a);
      const to = worldOf(b);
      const length = from.distanceTo(to);
      const path = new Mesh(
        new BoxGeometry(0.12, 0.03, length),
        new MeshStandardMaterial({ color: look.path }),
      );
      path.position.copy(from).add(to).multiplyScalar(0.5).setY(0.015);
      path.lookAt(to.x, 0.015, to.z);
      path.receiveShadow = true;
      boardGroup.add(path);
    }
    for (const place of next.places) {
      const at = worldOf(place);
      const hq = isHeadquarters(place);
      const owner = hq ? view.players[place === 'hq-1' ? 0 : 1] : undefined;
      const material = new MeshStandardMaterial({
        color: owner ? lookOf(owner).tint : look.base,
        roughness: 0.7,
      });
      const mesh = hq
        ? new Mesh(new BoxGeometry(HQ_SIZE, 0.22, HQ_SIZE), material)
        : new Mesh(new BoxGeometry(BASE_RADIUS * 2, 0.08, BASE_RADIUS * 2), material);
      mesh.position.copy(at).setY(hq ? 0.11 : 0.04);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.hit = `base:${place}`;
      boardGroup.add(mesh);
      if (hq) {
        const roof = new Mesh(
          new CylinderGeometry(0, HQ_SIZE * 0.62, 0.32, 4).rotateY(Math.PI / 4),
          new MeshStandardMaterial({ color: owner ? lookOf(owner).color : INK }),
        );
        roof.position.copy(at).setY(0.38);
        roof.castShadow = true;
        roof.userData.hit = `base:${place}`;
        boardGroup.add(roof);
      }
      const special = specialOf(view, place);
      if (special) boardGroup.add(specialBadge(special, at));
    }
  }

  function specialBadge(special: Special, at: Vector3): Mesh {
    const badge = new Mesh(
      new PlaneGeometry(0.3, 0.3).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({
        transparent: true,
        map: canvasTexture(128, (context) => {
          context.fillStyle = PAPER;
          context.strokeStyle = INK;
          context.lineWidth = 8;
          context.beginPath();
          context.arc(64, 64, 58, 0, Math.PI * 2);
          context.fill();
          context.stroke();
          const image = images.get(specialAsset(special));
          if (image && image.naturalWidth > 0) context.drawImage(image, 22, 22, 84, 84);
        }),
      }),
    );
    badge.position.set(at.x + 0.3, 0.09, at.z - 0.3);
    return badge;
  }

  /** The toys that move while they stand. */
  let actors: { toy: Object3D; kind: Kind; phase: number }[] = [];

  /** A troop: its toy on a pedestal of its owner's colour, over the plates of the stack. */
  function addTroop(
    view: View,
    troop: Troop,
    at: Vector3,
    depth: number,
    key: string,
    dim = false,
    hit: string | null = null,
  ): void {
    for (let index = 0; index < depth; index++) {
      const plate = new Mesh(disc, discMaterial);
      plate.position.copy(at).setY(at.y + 0.1 + index * 0.055);
      plate.castShadow = true;
      pieces.add(plate);
    }
    const lift = at.y + 0.08 + depth * 0.055;
    const base = new Mesh(pedestal, seatMaterial(lookOf(troop.owner).color));
    base.position.copy(at).setY(lift + PEDESTAL / 2);
    base.castShadow = true;
    if (hit) base.userData.hit = hit;
    pieces.add(base);
    const front = new Mesh(label, labelMaterial(troop.kind));
    front.position.copy(at).setY(lift + PEDESTAL / 2);
    front.position.z += 0.251;
    pieces.add(front);
    const color = lookOf(troop.owner).color;
    const holder = modelOf(key, troop.kind, color, dim);
    holder.position.copy(at).setY(lift + PEDESTAL);
    // A toy turns a little toward the camera, as figures on a board do.
    holder.scale.setScalar(TOY_SCALE);
    holder.rotation.set(0, 0, 0);
    holder.rotation.y = Math.atan2(camera.position.x - at.x, camera.position.z - at.z) * 0.5;
    pieces.add(holder);
    const toy = holder.children[0];
    if (toy) actors.push({ toy, kind: troop.kind, phase: actors.length * 1.7 });
    if (hit) {
      const box = new Mesh(hitBox, hitMaterial);
      box.position.copy(holder.position);
      box.userData.hit = hit;
      pieces.add(box);
    }
  }

  /** A troop that a player cannot see: a closed crate with the back printed on it. */
  function addHidden(view: View, owner: string, at: Vector3): void {
    const base = new Mesh(pedestal, seatMaterial(lookOf(owner).color));
    base.position.copy(at).setY(PEDESTAL / 2);
    base.castShadow = true;
    pieces.add(base);
    const box = new Mesh(crate, backMaterial(lookOf(owner).color));
    box.position.copy(at).setY(PEDESTAL + 0.2);
    box.castShadow = true;
    pieces.add(box);
  }

  /** A troop in the discard: its toy lying on its side, knocked over. */
  function addLying(view: View, troop: Troop, at: Vector3, key: string): void {
    const holder = modelOf(key, troop.kind, lookOf(troop.owner).color, false);
    holder.position.copy(at).setY(0.12);
    holder.rotation.set(0, 0.6, Math.PI / 2);
    holder.scale.setScalar(0.75);
    pieces.add(holder);
    const front = new Mesh(label, labelMaterial(troop.kind));
    front.rotation.x = -Math.PI / 2;
    front.scale.setScalar(0.9);
    front.position
      .copy(at)
      .setY(0.005)
      .add(new Vector3(0, 0, 0.26));
    pieces.add(front);
  }

  /** A toy box with the number of a player's troops that went into it unseen. */
  function addBox(count: number, at: Vector3): void {
    const box = new Mesh(boxShape, boxMaterial);
    box.position.copy(at).setY(0.15);
    box.castShadow = true;
    box.receiveShadow = true;
    pieces.add(box);
    const lid = new Mesh(
      new PlaneGeometry(0.8, 0.5).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({
        map: canvasTexture(128, (context) => {
          context.fillStyle = '#e8c9a0';
          context.fillRect(0, 0, 128, 128);
          context.fillStyle = INK;
          context.font = '700 44px system-ui, sans-serif';
          context.textAlign = 'center';
          context.textBaseline = 'middle';
          context.fillText(`Box ${String(count)}`, 64, 66);
        }),
      }),
    );
    lid.position.copy(at).setY(0.305);
    lid.userData.disposable = true;
    pieces.add(lid);
  }

  /** Where the discard and the box of a player lie: beside the board, on the player's side. */
  const sideOf = (view: View, owner: string) => {
    const near = owner === view.me ? 1 : -1;
    const halfWidth = (board?.width ?? 0) / 2;
    const halfDepth = (board?.height ?? 0) / 2;
    return {
      discard: (index: number) =>
        new Vector3(
          halfWidth + 0.55 + (index % 2) * 0.55,
          0,
          near * (halfDepth - 0.2 - Math.floor(index / 2) * 0.55),
        ),
      box: new Vector3(-halfWidth - 0.85, 0, near * (halfDepth - 0.4)),
    };
  };

  /** Where the enemy's hidden rack stands: behind the far side of the board. */
  const enemyRackOf = (index: number, count: number) =>
    new Vector3((index - (count - 1) / 2) * 0.65, 0, -(board?.height ?? 0) / 2 - RACK_GAP);

  /** The same for the near player, when somebody without a seat looks at the table. */
  const closedRackOf = (index: number, count: number) =>
    new Vector3((index - (count - 1) / 2) * 0.65, 0, (board?.height ?? 0) / 2 + RACK_GAP);

  const clearPieces = () => {
    for (const child of pieces.children) {
      if (!(child instanceof Mesh) || child.userData.disposable !== true) continue;
      child.geometry.dispose();
      const material = child.material as MeshBasicMaterial;
      material.map?.dispose();
      material.dispose();
    }
    pieces.clear();
    actors = [];
  };

  /** Draws the troops, the highlights and the rack as they are now, and the page around. */
  function paint(): void {
    const current = update;
    if (!current || !board) return;
    const { view } = current;
    const key = `${view.terrain}:${String(view.specials)}:${view.me}:${JSON.stringify(view.claimed)}`;
    if (builtFor !== key) {
      buildBoard(view, board);
      builtFor = key;
    }
    frameCamera(board, `${view.terrain}:${view.me}`);
    clearPieces();
    const kind = pickedKind();
    const targets = new Set(kind === null || isWaiting ? [] : targetsOf(current, kind));
    for (const place of board.places) {
      const at = worldOf(place);
      const hq = isHeadquarters(place);
      const stack = view.board[place] ?? [];
      const top = stack.at(-1);
      if (top) {
        const progress = dropped.get(place) ?? 1;
        addTroop(
          view,
          top,
          at.clone().setY((hq ? 0.18 : 0) + (1 - progress) * 1.5),
          stack.length - 1,
          `base:${place}`,
          false,
          `base:${place}`,
        );
      }
      const live = targets.has(place) || (kind === null && isBaseLive(place));
      const hot = hovered === `base:${place}` || focused === `base:${place}`;
      if (live || hot) {
        const halo = new Mesh(hq ? hqRing : ring, live ? ringMaterial : hoverMaterial);
        halo.position.copy(at).setY(hq ? 0.24 : 0.1);
        pieces.add(halo);
      }
    }
    view.rack.forEach((troop, index) => {
      const at = rackOf(index);
      const legal = isToyLegal(index);
      if (picked === index && dragAt) {
        addTroop(view, { owner: view.me, kind: troop }, dragAt.clone().setY(LIFT - 0.1), 0, 'drag');
        addTroop(
          view,
          { owner: view.me, kind: troop },
          at,
          0,
          `rack:${String(index)}`,
          true,
          `toy:${String(index)}`,
        );
        return;
      }
      const raised = picked === index ? 0.25 : 0;
      addTroop(
        view,
        { owner: view.me, kind: troop },
        at.clone().setY(raised),
        0,
        `rack:${String(index)}`,
        !legal,
        `toy:${String(index)}`,
      );
      if (
        picked === index ||
        hovered === `toy:${String(index)}` ||
        focused === `toy:${String(index)}`
      ) {
        const halo = new Mesh(ring, picked === index ? ringMaterial : hoverMaterial);
        halo.position.copy(at).setY(0.02);
        pieces.add(halo);
      }
    });
    const rival = otherPlayer(view, view.me);
    const hidden = view.rackSizes[rival] ?? 0;
    for (let index = 0; index < hidden; index++) addHidden(view, rival, enemyRackOf(index, hidden));
    const closed = view.isWatching ? (view.rackSizes[view.me] ?? 0) : 0;
    for (let index = 0; index < closed; index++) {
      addHidden(view, view.me, closedRackOf(index, closed));
    }
    for (const owner of [view.me, rival]) {
      const side = sideOf(view, owner);
      discardOf(view, owner).forEach((troop, index) => {
        addLying(view, troop, side.discard(index), `discard:${owner}:${String(index)}`);
      });
      addBox(view.removedSizes[owner] ?? 0, side.box);
    }
    dropUnusedModels();
    // A ray finds the new meshes before the next frame draws them.
    scene.updateMatrixWorld(true);
    hitMeshes = [
      ...pieces.children.filter((child) => child.userData.hit !== undefined),
      ...boardGroup.children.filter((child) => child.userData.hit !== undefined),
    ];
    drawPage(current);
    describe();
    render();
  }

  function drawPage(current: Update): void {
    const { view } = current;
    const rival = otherPlayer(view, view.me);
    status.textContent = instruction(current, pickedKind(), isWaiting);
    const active = (id: string) =>
      !current.result && current.activePlayers.includes(id) ? '▶ ' : '';
    score.textContent = `${active(view.me)}${view.isWatching ? nameOf(view.me) : 'You'}: ${describeCounts(view, view.me)} — ${active(rival)}${nameOf(rival)}: ${describeCounts(view, rival)}`;
    bar.replaceChildren(
      ...(isWaiting || current.result
        ? []
        : buttonsOf(current).map((item) =>
            button(item.label, item.isPrimary, () => {
              sendOnce(item.command);
            }),
          )),
    );
  }

  /** The bounds of a thing on the screen, from points around it in the world. */
  function toScreen(points: readonly Vector3[]): Rectangle {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    const projected = points.map((point) => {
      const at = point.clone().project(camera);
      return { x: ((at.x + 1) / 2) * width, y: ((1 - at.y) / 2) * height };
    });
    const left = Math.min(...projected.map(({ x }) => x));
    const top = Math.min(...projected.map(({ y }) => y));
    return {
      x: left,
      y: top,
      width: Math.max(...projected.map(({ x }) => x)) - left,
      height: Math.max(...projected.map(({ y }) => y)) - top,
    };
  }

  const around = (at: Vector3, radius: number, height: number) =>
    [-radius, radius].flatMap((dx) =>
      [-radius, radius].flatMap((dz) =>
        [0, height].map((dy) => at.clone().add(new Vector3(dx, dy, dz))),
      ),
    );

  /** Tells the access layer what is on the table, and where. */
  function describe(): void {
    const current = update;
    if (!current || !board) return;
    const { view } = current;
    const items: AccessItem[] = [
      ...board.places.map((place) => {
        const rule = describeSpecial(view, place);
        const label = describeBase(view, place, current.names);
        return {
          id: `base:${place}`,
          label: rule ? `${label}. ${rule}` : label,
          bounds: toScreen(
            around(worldOf(place), isHeadquarters(place) ? HQ_SIZE / 2 : BASE_RADIUS, 0.1),
          ),
          isUsable: true,
          isDisabled: !isBaseLive(place),
        };
      }),
      ...view.rack.map((troop, index) => ({
        id: `toy:${String(index)}`,
        label: describeKind(troop),
        bounds: toScreen(around(rackOf(index), STANDEE / 2, STANDEE + 0.2)),
        isUsable: true,
        isPressed: picked === index,
        isDisabled: !isToyLegal(index),
      })),
    ];
    const rival = otherPlayer(view, view.me);
    const hidden = view.rackSizes[rival] ?? 0;
    items.push({
      id: 'enemy-rack',
      label: describeHiddenRack(view, rival, current.names),
      bounds: toScreen(
        [0, Math.max(hidden - 1, 0)].flatMap((index) =>
          around(enemyRackOf(index, Math.max(hidden, 1)), STANDEE / 2, STANDEE + 0.2),
        ),
      ),
    });
    if (view.isWatching) {
      const closed = view.rackSizes[view.me] ?? 0;
      items.push({
        id: 'near-rack',
        label: describeHiddenRack(view, view.me, current.names),
        bounds: toScreen(
          [0, Math.max(closed - 1, 0)].flatMap((index) =>
            around(closedRackOf(index, Math.max(closed, 1)), STANDEE / 2, STANDEE + 0.2),
          ),
        ),
      });
    }
    for (const owner of [rival, view.me]) {
      const side = sideOf(view, owner);
      const count = discardOf(view, owner).length;
      const key = owner === view.me ? 'my' : 'enemy';
      items.push(
        {
          id: `${key}-discard`,
          label: describeDiscard(view, owner, current.names),
          bounds: toScreen(
            [0, 1, Math.max(count - 1, 0)].flatMap((index) =>
              around(side.discard(index), 0.27, 0.05),
            ),
          ),
        },
        {
          id: `${key}-box`,
          label: describeBox(view, owner, current.names),
          bounds: toScreen(around(side.box, 0.45, 0.3)),
        },
      );
    }
    layer.update(items);
  }

  return {
    async receive(message) {
      if (message.type === 'refused') {
        isWaiting = false;
        alert.textContent = message.refusal.message;
        paint();
        return null;
      }
      const previous = update?.view ?? null;
      update = message;
      looks = getSeatLooks(message.view.players, message.colors);
      isWaiting = false;
      picked = null;
      press = null;
      dragAt = null;
      controls.enabled = true;
      alert.textContent = '';
      board = layoutBoard(message.view, message.view.me);
      const said = message.events.flatMap(
        (event) => describeEvent(event, { playerId: message.playerId, names: message.names }) ?? [],
      );
      if (message.result) said.push(instruction(message, null, false));
      if (said.length > 0) announcer.textContent = said.join(' ');
      // After a jump, as in a replay, nothing moves.
      const isLive = previous !== null && message.events.length > 0;
      const speed = Math.max(host.getAnimationSpeed(), 0.1);
      const duration = isLive && !prefersReducedMotion() ? DURATION / speed : 0;
      const placed = message.events.flatMap((event) =>
        event.type === 'PLACED' ? [event.base] : [],
      );
      // The words about the thing under the pointer may have changed.
      if (hovered?.startsWith('base:')) showBase(hovered.slice(5));
      else info.textContent = '';
      dropped.clear();
      if (duration > 0) for (const place of placed) dropped.set(place, 0);
      paint();
      if (duration > 0 && placed.length > 0) {
        await tween(duration, abort.signal, (progress) => {
          for (const place of placed) dropped.set(place, progress);
          paint();
        });
      }
      dropped.clear();
      paint();
      renderer.render(scene, camera);
      return message.revision;
    },
    stop() {
      abort.abort();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(idleFrame);
      resize.disconnect();
      stage.removeEventListener('pointerdown', handleDown, { capture: true });
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      controls.dispose();
      layer.stop();
      clearPieces();
      disposeBoard();
      for (const geometry of [
        pedestal,
        disc,
        label,
        crate,
        hitBox,
        ring,
        hqRing,
        boxShape,
        floor.geometry,
      ])
        geometry.dispose();
      for (const material of [
        ...seatMaterials.values(),
        discMaterial,
        boxMaterial,
        ...backMaterials.values(),
        ringMaterial,
        hoverMaterial,
        floorMaterial,
        hitMaterial,
        ...labelMaterials.values(),
      ])
        material.dispose();
      for (const material of labelMaterials.values()) material.map?.dispose();
      for (const holder of models.values()) disposeToy(holder);
      models.clear();
      for (const material of backMaterials.values()) material.map?.dispose();
      renderer.dispose();
      root.remove();
    },
  };
}
