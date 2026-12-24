import {
  BoxGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  MOUSE,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { describeTurn } from '@boardgame-studio/renderer-kit-dom';
import {
  describeCard,
  describeEvent,
  getCard,
  isMe,
  type CardId,
  type Command,
  type Event,
  type View,
  type BattleRecord,
} from 'three-fronts/rules';
import type { BrowserHost, HostMessage } from '@boardgame-studio/renderer-protocol';
import {
  canGoFaceUp,
  CARD,
  COLORS,
  describeChoice,
  find,
  frontCommand,
  handUse,
  isForced,
  describeBattle,
  describeScore,
  drawFelt,
  layOut,
  NO_MOTION,
  NOTHING,
  planMotion,
  shareOf,
  tableUse,
  type Exit,
  type Motion,
  type CardSpot,
  type Choice,
  type FrontSpot,
  type Layout,
  type Look,
  type Pose,
  type Rectangle,
  type Update,
} from 'three-fronts-shared';
import { createAccessLayer, type AccessItem } from './access.js';
import { CardMesh, SCALE, THICKNESS, type Place } from './card-mesh.js';
import { drawImage, loadImages, type Images } from './images.js';

/** How long cards take to move and turn over, at the normal speed. */
const DURATION = 560;
/** How long the banner at the end of a battle stays, at the normal speed. */
const BANNER = 2400;
/** How high a lifted card floats over the table. */
const LIFT = 0.35;
/** A pointer that moves less than this, in pixels, taps. */
const TAP_DISTANCE = 5;
/** The angle of the camera over the table when it starts, in radians from the table. */
const ELEVATION = 0.95;
const FIELD_OF_VIEW = 38;
/** Hidden from the eye, but read by screen readers. */
const HIDDEN =
  'position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap';

export interface Table {
  /** Shows a message of the core. Resolves with the revision when it is shown. */
  readonly receive: (message: HostMessage<View, Command, Event>) => Promise<number | null>;
  readonly stop: () => void;
}

const ease = (progress: number) =>
  progress < 0.5 ? 2 * progress * progress : 1 - (-2 * progress + 2) ** 2 / 2;
const mix = (from: number, to: number, progress: number) => from + (to - from) * progress;
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Runs a function on each frame for a while, from 0 to 1. A signal can end it early. */
function tween(duration: number, signal: AbortSignal, onUpdate: (progress: number) => void) {
  return new Promise<void>((resolve) => {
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

/** The felt of the table, as a texture for the cloth under everything. */
function feltTexture(): CanvasTexture {
  const texture = new CanvasTexture(drawFelt(1024));
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Draws words on a flat label that lies on the table. */
function createLabel(text: string, color: string, width: number): Mesh {
  const canvas = document.createElement('canvas');
  const pixels = 4;
  canvas.width = Math.round(width * pixels);
  canvas.height = 24 * pixels;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = color;
    context.font = `700 ${String(16 * pixels)}px system-ui, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, canvas.width / 2, canvas.height / 2, canvas.width - 8);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const label = new Mesh(
    new PlaneGeometry(width * SCALE, 24 * SCALE).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
  );
  return label;
}

/** Frees what a group of meshes holds on the graphics card. */
function dispose(group: Group): void {
  for (const child of group.children) {
    if (!(child instanceof Mesh)) continue;
    const mesh = child as Mesh<PlaneGeometry, MeshBasicMaterial>;
    mesh.geometry.dispose();
    const material = mesh.material;
    material.map?.dispose();
    material.dispose();
  }
  group.clear();
}

/**
 * The table of one player in 3D. The fronts lie in a row on a table, with the stacks of both
 * commanders, and the hand lies near the player. A tap lifts a card, and a tap on a front plays it;
 * a lifted card can also be dragged there. The camera turns with a drag on the table, and zooms with
 * the wheel or two fingers. The words, the buttons and the panel stay around the table, as elements
 * of the page.
 */
export async function createTable(
  host: BrowserHost,
  send: (command: Command) => void,
): Promise<Table> {
  const root = document.createElement('div');
  root.style.cssText =
    'position: relative; width: 100%; height: 100%; overflow: hidden; display: grid;' +
    `grid-template: auto 1fr auto / 1fr auto; background: ${COLORS.background};` +
    `color: ${COLORS.text}; font: 15px system-ui, sans-serif`;
  const header = document.createElement('div');
  header.style.cssText = 'grid-column: 1 / -1; text-align: center; padding: 8px 12px 4px';
  const status = document.createElement('p');
  status.style.cssText = 'margin: 0; font-size: 20px; font-weight: 700';
  const score = document.createElement('p');
  score.style.cssText = `margin: 2px 0 0; color: ${COLORS.dim}`;
  const info = document.createElement('p');
  info.style.cssText = `margin: 2px 0 0; min-height: 1.3em; color: ${COLORS.marked}`;
  header.append(status, score, info);
  const stage = document.createElement('div');
  stage.style.cssText = 'position: relative; min-width: 0; min-height: 0; touch-action: none';
  /** Who won a battle, over the table for a while. Screen readers hear it from the log. */
  const banner = document.createElement('div');
  banner.setAttribute('aria-hidden', 'true');
  banner.style.cssText =
    'position: absolute; left: 50%; top: 42%; translate: -50% -50%; padding: 16px 32px;' +
    'border-radius: 16px; border: 3px solid rgba(255, 255, 255, 0.7); text-align: center;' +
    `color: ${COLORS.buttonText}; box-shadow: 0 8px 30px rgba(0, 0, 0, 0.45); pointer-events: none;` +
    'display: none; z-index: 2';
  const panel = document.createElement('aside');
  panel.setAttribute('aria-label', 'Battles and withdrawal');
  panel.style.cssText = `width: 260px; overflow: auto; padding: 10px; background: ${COLORS.panel}; font-size: 14px`;
  const bar = document.createElement('div');
  bar.style.cssText =
    'grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 8px; justify-content: center;' +
    'align-items: center; padding: 8px; min-height: 40px';
  const alert = document.createElement('p');
  alert.setAttribute('role', 'alert');
  alert.style.cssText = HIDDEN;
  const announcer = document.createElement('p');
  announcer.setAttribute('aria-live', 'polite');
  announcer.style.cssText = HIDDEN;
  root.append(header, stage, panel, bar, alert, announcer);
  host.element.append(root);

  const missing = new Set<string>();
  const images: Images = await loadImages(host.assets, (id) => {
    if (missing.has(id)) return;
    missing.add(id);
    host.reportNotice(`Three Fronts: the image "${id}" could not load.`);
  });

  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.domElement.style.cssText = 'display: block; width: 100%; height: 100%';
  stage.append(renderer.domElement, banner);

  const scene = new Scene();
  scene.background = new Color(COLORS.background);
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.1, 200);
  scene.add(new HemisphereLight('#fff8ec', '#2c3a2e', 1.4));
  const sun = new DirectionalLight('#ffffff', 2.2);
  sun.position.set(-4, 12, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 });
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);
  const cloth = new Mesh(
    new PlaneGeometry(60, 60).rotateX(-Math.PI / 2),
    new MeshStandardMaterial({ map: feltTexture(), roughness: 1 }),
  );
  cloth.receiveShadow = true;
  scene.add(cloth);
  const frontLayer = new Group();
  const cardLayer = new Group();
  /** What moves with the cards: the strength bars and the pulses of a capture. */
  const fxLayer = new Group();
  scene.add(frontLayer, fxLayer, cardLayer);
  const barShape = new BoxGeometry(1, 0.012, 1);
  const barMaterials = {
    mine: new MeshBasicMaterial({ color: COLORS.mine }),
    theirs: new MeshBasicMaterial({ color: COLORS.theirs }),
    track: new MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.35 }),
  };
  const pulseShape = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const pulseMaterials = {
    mine: new MeshBasicMaterial({ color: COLORS.mine, transparent: true, depthWrite: false }),
    theirs: new MeshBasicMaterial({ color: COLORS.theirs, transparent: true, depthWrite: false }),
  };

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
  controls.minDistance = 3;
  controls.maxDistance = 30;
  // The camera stays above the table.
  controls.maxPolarAngle = 1.3;
  controls.addEventListener('change', () => {
    describe();
    render();
  });

  const layer = createAccessLayer({
    label: 'Table',
    onActivate: (id) => {
      activate(id);
    },
  });
  stage.append(layer.element);

  let update: Update | null = null;
  let choice: Choice = NOTHING;
  let isWaiting = false;
  let layout: Layout | null = null;
  /** While cards move, a new drawing does not jump them to their places. */
  let isAnimating = false;
  /** The middle of the fronts in the layout, which is the middle of the table. */
  let center = { x: 0, y: 0 };
  /** The camera goes back to its start when this changes, as with another number of fronts. */
  let framed: string | null = null;
  let press: {
    readonly x: number;
    readonly y: number;
    readonly key: string | null;
    readonly hit: string | null;
    readonly canDrag: boolean;
    isMoving: boolean;
  } | null = null;
  const meshes = new Map<string, CardMesh>();
  /** Cards that leave the table, while they go. */
  const leaving = new Map<string, { mesh: CardMesh; exit: Exit }>();
  /** What moves now, read from the events of the last update. */
  let motion: Motion = NO_MOTION;
  /** The share of each front's strength that the viewer had before the last update. */
  let shares: readonly number[] = [];
  /** How far the moving things are, from 0 to 1. */
  let progress = 1;
  let bannerTimer = 0;
  /** The meshes of the fronts that a ray can find, with what a tap on them means. */
  let frontHits: Mesh[] = [];
  const abort = new AbortController();
  const raycaster = new Raycaster();
  const lifted = new Plane(new Vector3(0, 1, 0), -LIFT);

  let frame = 0;
  function render(): void {
    if (frame !== 0) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      renderer.render(scene, camera);
    });
  }

  const rivalOf = ({ view }: Update) => view.players.find((id) => id !== view.me) ?? view.me;
  const nameOf = (id: string) => update?.names[id] ?? id;
  const toWorld = (x: number, y: number) =>
    new Vector3((x - center.x) * SCALE, 0, (y - center.y) * SCALE);

  function sendOnce(command: Command | null): void {
    if (!command || isWaiting) return;
    isWaiting = true;
    choice = NOTHING;
    alert.textContent = '';
    send(command);
    paint();
  }

  /** Lifts a card from the hand, or puts it back when it is lifted already. */
  function pickHand(current: Update, card: CardId): void {
    const isPicked = choice.picked?.kind === 'hand' && choice.picked.card === card;
    choice = isPicked
      ? NOTHING
      : {
          picked: { kind: 'hand', card },
          faceDown: isForced(current, card) || !canGoFaceUp(current, card),
          isConfirming: false,
        };
    showInfo(isPicked ? null : card);
  }

  /** Does what a tap, a click or Enter on a thing means. */
  function activate(id: string): void {
    const current = update;
    if (!current || isWaiting) return;
    const [kind, value = ''] = id.split(':');
    const actions = current.actions;
    switch (kind) {
      case 'hand': {
        const card = value as CardId;
        const use = handUse(current, card);
        if (use === 'reveal') sendOnce(find(actions, 'REVEAL', (action) => action.card === card));
        else if (use === 'pick') pickHand(current, card);
        break;
      }
      case 'uid': {
        const uid = Number(value);
        const use = tableUse(current, choice, uid);
        if (use === 'pick') {
          const isPicked = choice.picked?.kind === 'uid' && choice.picked.uid === uid;
          choice = isPicked ? NOTHING : { ...NOTHING, picked: { kind: 'uid', uid } };
        } else sendOnce(use);
        break;
      }
      case 'front':
        sendOnce(frontCommand(current, choice, Number(value)));
        break;
      case 'name':
        sendOnce(find(actions, 'NAME', (action) => action.card === value));
        break;
      case 'face':
        choice = { ...choice, faceDown: !choice.faceDown };
        break;
      case 'withdraw':
        choice = { ...NOTHING, isConfirming: true };
        break;
      case 'confirm':
        sendOnce(find(actions, 'WITHDRAW'));
        break;
      case 'cancel':
        choice = NOTHING;
        break;
      default: {
        const type = kind?.toUpperCase();
        if (type === 'COURIER' || type === 'GIVE' || type === 'KEEP' || type === 'SKIP') {
          sendOnce(find(actions, type));
        }
      }
    }
    paint();
  }

  function showInfo(card: CardId | null): void {
    if (card === null) {
      info.textContent = '';
      return;
    }
    const { text } = getCard(card);
    info.textContent = `${describeCard(card)}${text ? `: ${text}` : ': no ability.'}`;
  }

  /** Points a ray from the camera through a point of the stage. */
  function aim(clientX: number, clientY: number): void {
    const bounds = renderer.domElement.getBoundingClientRect();
    const point = new Vector2(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      -((clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    raycaster.setFromCamera(point, camera);
  }

  /** The card under the ray, the one on top first, except the one that is dragged. */
  function cardAt(except: string | null = null): CardSpot | undefined {
    const bodies = [...meshes.entries()]
      .filter(([key]) => key !== except)
      .map(([, mesh]) => mesh.body);
    const found = raycaster.intersectObjects(bodies, false)[0];
    const key = found?.object.userData.key as string | undefined;
    return key === undefined ? undefined : layout?.cards.find((card) => card.key === key);
  }

  function frontAt(): FrontSpot | undefined {
    const found = raycaster.intersectObjects(frontHits, false)[0];
    const index = found?.object.userData.front as number | undefined;
    return index === undefined ? undefined : layout?.fronts[index];
  }

  /** What a tap at the ray means: a card first, and then a front. */
  function hitAt(): string | null {
    const card = cardAt();
    if (card) return card.hit;
    return frontAt()?.hit ?? null;
  }

  const canDrag = (current: Update, hit: string | null) => {
    const [kind, value = ''] = hit?.split(':') ?? [];
    return (
      (kind === 'hand' && handUse(current, value as CardId) === 'pick') ||
      (kind === 'uid' && tableUse(current, choice, Number(value)) === 'pick')
    );
  };

  // Before the camera controls, so that a card that is dragged does not also turn the camera.
  const handleDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.target !== renderer.domElement) return;
    aim(event.clientX, event.clientY);
    const card = cardAt();
    const current = update;
    const draggable =
      current !== null && !isWaiting && card !== undefined && canDrag(current, card.hit);
    press = {
      x: event.clientX,
      y: event.clientY,
      key: card?.key ?? null,
      hit: card ? card.hit : (frontAt()?.hit ?? null),
      canDrag: draggable,
      isMoving: false,
    };
    controls.enabled = !draggable;
  };

  const handleMove = (event: PointerEvent) => {
    aim(event.clientX, event.clientY);
    if (!press) {
      if (event.target !== renderer.domElement) return;
      const card = cardAt();
      const look = card ? meshes.get(card.key)?.look : undefined;
      if (look?.face) showInfo(look.face);
      renderer.domElement.style.cursor = hitAt() ? 'pointer' : 'default';
      return;
    }
    const distance = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (!press.isMoving && distance < TAP_DISTANCE) return;
    const current = update;
    if (!press.canDrag || !current || press.key === null) {
      press.isMoving = true;
      return;
    }
    if (!press.isMoving) {
      press.isMoving = true;
      const [kind, value = ''] = press.hit?.split(':') ?? [];
      if (kind === 'hand') {
        const picked = choice.picked;
        if (picked?.kind !== 'hand' || picked.card !== value) pickHand(current, value as CardId);
      } else {
        choice = { ...NOTHING, picked: { kind: 'uid', uid: Number(value) } };
      }
      paint();
    }
    const mesh = meshes.get(press.key);
    const at = raycaster.ray.intersectPlane(lifted, new Vector3());
    if (!mesh || !at) return;
    mesh.setPlace({ ...mesh.place, x: at.x, y: LIFT, z: at.z, tilt: 0 });
    render();
  };

  const handleUp = (event: PointerEvent) => {
    const pressed = press;
    if (!pressed) return;
    press = null;
    controls.enabled = true;
    aim(event.clientX, event.clientY);
    if (!pressed.isMoving) {
      const hit = hitAt();
      if (hit) activate(hit);
      return;
    }
    if (!pressed.canDrag) return;
    // A card on the table under the pointer comes first, as for Bargain, and then the front.
    const current = update;
    const target = cardAt(pressed.key);
    if (current && target?.hit?.startsWith('uid:')) {
      const use = tableUse(current, choice, Number(target.hit.slice(4)));
      if (use && use !== 'pick') {
        sendOnce(use);
        return;
      }
    }
    const front = frontAt();
    if (current && front) {
      const command = frontCommand(current, choice, front.index);
      if (command) {
        sendOnce(command);
        return;
      }
    }
    paint();
  };

  const handleCancel = () => {
    press = null;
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
    const card = id?.startsWith('hand:') ? id.slice(5) : null;
    if (card) showInfo(card as CardId);
  });

  /** On a narrow screen the panel is a low strip under the table, and not beside it. */
  const arrange = new ResizeObserver(() => {
    const isNarrow = root.clientWidth < 640;
    root.style.gridTemplate = isNarrow
      ? 'auto minmax(0, 1fr) auto auto / minmax(0, 1fr)'
      : 'auto 1fr auto / 1fr auto';
    panel.style.width = isNarrow ? 'auto' : '260px';
    panel.style.maxHeight = isNarrow ? `${String(Math.round(root.clientHeight * 0.2))}px` : 'none';
  });
  arrange.observe(root);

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

  /** Puts the camera over the table, so that the fronts and both hands show. */
  function frameCamera(next: Layout, key: string): void {
    if (framed === key) return;
    framed = key;
    const xs = next.cards.map(({ pose }) => pose.x).concat(next.fronts.map(({ tile }) => tile.x));
    const ys = next.cards.map(({ pose }) => pose.y).concat(next.fronts.map(({ tile }) => tile.y));
    const width = (Math.max(...xs) - Math.min(...xs) + CARD.width * 2) * SCALE;
    const depth = (Math.max(...ys) - Math.min(...ys) + CARD.height * 1.5) * SCALE;
    const middle = toWorld(
      (Math.max(...xs) + Math.min(...xs)) / 2,
      (Math.max(...ys) + Math.min(...ys)) / 2,
    );
    const half = Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
    // The table is seen at an angle, so its depth looks shorter than its width.
    const distance =
      Math.max((depth * Math.sin(ELEVATION)) / 2 / half, width / 2 / (half * camera.aspect)) * 1.08;
    controls.target.copy(middle);
    camera.position.set(
      middle.x,
      middle.y + distance * Math.sin(ELEVATION),
      middle.z + distance * Math.cos(ELEVATION),
    );
    controls.update();
  }

  /** The bounds of a thing on the screen, from the corners of its box in the world. */
  function toScreen(corners: readonly Vector3[]): Rectangle {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    const points = corners.map((corner) => {
      const projected = corner.clone().project(camera);
      return { x: ((projected.x + 1) / 2) * width, y: ((1 - projected.y) / 2) * height };
    });
    const left = Math.min(...points.map(({ x }) => x));
    const top = Math.min(...points.map(({ y }) => y));
    return {
      x: left,
      y: top,
      width: Math.max(...points.map(({ x }) => x)) - left,
      height: Math.max(...points.map(({ y }) => y)) - top,
    };
  }

  const cornersOf = ({ x, y, width, height }: Rectangle, lift = 0) =>
    [
      [x, y],
      [x + width, y],
      [x, y + height],
      [x + width, y + height],
    ].map(([cornerX = 0, cornerY = 0]) => toWorld(cornerX, cornerY).setY(lift));

  function cardBounds(key: string): Rectangle {
    const mesh = meshes.get(key);
    if (!mesh) return { x: 0, y: 0, width: 0, height: 0 };
    const { x, y, z, scale } = mesh.place;
    const halfWidth = (scale * CARD.width * SCALE) / 2;
    const halfDepth = (scale * CARD.height * SCALE) / 2;
    return toScreen(
      [
        [-halfWidth, -halfDepth],
        [halfWidth, -halfDepth],
        [-halfWidth, halfDepth],
        [halfWidth, halfDepth],
      ].map(([dx = 0, dz = 0]) => new Vector3(x + dx, y, z + dz)),
    );
  }

  /** Tells the access layer what is on the table, and where it is on the screen. */
  function describe(): void {
    const current = layout;
    if (!current || !update) return;
    const inColumn = ({ x, y, width, height }: Rectangle, pose: Pose) =>
      pose.x >= x && pose.x <= x + width && pose.y >= y && pose.y <= y + height;
    const items: AccessItem[] = [
      ...current.fronts.flatMap((front) => [
        {
          id: front.hit,
          label: front.label,
          bounds: toScreen(cornersOf(front.tile)),
          isUsable: true,
          isDisabled: !front.isLit,
        },
        ...current.cards
          .filter(({ hit, pose }) => hit?.startsWith('uid:') && inColumn(front.column, pose))
          .map((card) => ({
            id: card.hit ?? card.key,
            label: card.label,
            bounds: cardBounds(card.key),
            isUsable: true,
            isPressed: card.isPressed,
          })),
      ]),
      ...current.cards
        .filter(({ key }) => key.startsWith('hand-'))
        .map((card) => ({
          id: card.hit ?? card.key,
          label: card.label,
          bounds: cardBounds(card.key),
          isUsable: true,
          isDisabled: card.hit === null,
          ...(card.hit ? { isPressed: card.isPressed } : {}),
        })),
    ];
    layer.update(items);
  }

  /** The words, the buttons and the panel, which are elements of the page. */
  function drawPage(current: Update, next: Layout): void {
    const rival = rivalOf(current);
    status.textContent = isWaiting ? '' : describeChoice(current, choice, nameOf(rival));
    const { view } = current;
    score.textContent = describeScore(view, current.names);
    const focused =
      document.activeElement instanceof HTMLElement && bar.contains(document.activeElement)
        ? document.activeElement.dataset.id
        : undefined;
    bar.replaceChildren(
      ...next.captions.map(({ text }) => {
        const caption = document.createElement('span');
        caption.textContent = text;
        caption.style.fontWeight = '700';
        return caption;
      }),
      ...next.buttons.map((button) => {
        const element = document.createElement('button');
        element.type = 'button';
        element.dataset.id = button.id;
        element.textContent = button.text;
        element.setAttribute('aria-label', button.label);
        if (button.id === 'face') element.setAttribute('aria-pressed', String(choice.faceDown));
        const fill =
          button.tone === 'primary'
            ? COLORS.marked
            : button.tone === 'on'
              ? COLORS.picked
              : COLORS.button;
        element.style.cssText =
          `padding: 6px 14px; border: 0; border-radius: 8px; background: ${fill};` +
          `color: ${COLORS.buttonText}; font: inherit; font-weight: ${button.tone === 'normal' ? '500' : '700'};` +
          'cursor: pointer';
        element.addEventListener('click', () => {
          activate(button.id);
        });
        return element;
      }),
    );
    if (focused !== undefined) {
      bar.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus();
    }
    panel.replaceChildren(
      ...next.panelLines.map((line) => {
        const paragraph = document.createElement('p');
        paragraph.textContent = line.text.trim();
        paragraph.style.cssText = `margin: 0 0 4px; white-space: pre-wrap; ${
          line.isStrong ? `color: ${COLORS.marked}; font-weight: 700` : ''
        }`;
        return paragraph;
      }),
    );
  }

  /** The boards of the fronts with their strengths, and the light over the fronts that can be used. */
  function drawFronts(current: Update, next: Layout): void {
    dispose(frontLayer);
    const { view } = current;
    const rival = rivalOf(current);
    frontHits = [];
    // A soft glow under the hand of the commander whose turn it is.
    if (!current.result) {
      const glow = (prefix: string, color: string) => {
        const hand = next.cards.filter(({ key }) => key.startsWith(prefix));
        if (hand.length === 0) return;
        const left = Math.min(...hand.map(({ pose }) => pose.x - pose.width / 2)) - 24;
        const right = Math.max(...hand.map(({ pose }) => pose.x + pose.width / 2)) + 24;
        const top = Math.min(...hand.map(({ pose }) => pose.y - pose.width * 0.7)) - 24;
        const bottom = Math.max(...hand.map(({ pose }) => pose.y + pose.width * 0.7)) + 24;
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 128;
        const context = canvas.getContext('2d');
        if (context) {
          const light = context.createRadialGradient(128, 64, 10, 128, 64, 128);
          light.addColorStop(0, color);
          light.addColorStop(1, 'rgba(0, 0, 0, 0)');
          context.fillStyle = light;
          context.setTransform(1, 0, 0, 0.5, 0, 32);
          context.fillRect(0, -64, 256, 256);
        }
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        const shine = new Mesh(
          new PlaneGeometry((right - left) * SCALE, (bottom - top) * SCALE).rotateX(-Math.PI / 2),
          new MeshBasicMaterial({
            map: texture,
            transparent: true,
            opacity: 0.45,
            depthWrite: false,
          }),
        );
        shine.position.copy(toWorld((left + right) / 2, (top + bottom) / 2));
        shine.position.y = 0.001;
        frontLayer.add(shine);
      };
      if (current.activePlayers.includes(view.me)) glow('hand-', COLORS.mine);
      if (current.activePlayers.includes(rival)) glow('other-', COLORS.theirs);
    }
    for (const front of next.fronts) {
      const table = view.fronts[front.index];
      if (!table) continue;
      const { column, tile, board } = front;
      // The whole column, where a dragged card can go. It glows when it can be used.
      const area = new Mesh(
        new PlaneGeometry(column.width * SCALE, column.height * SCALE).rotateX(-Math.PI / 2),
        new MeshBasicMaterial({
          color: COLORS.marked,
          transparent: true,
          opacity: front.isLit ? 0.16 : 0,
          depthWrite: false,
        }),
      );
      area.position.copy(toWorld(column.x + column.width / 2, column.y + column.height / 2));
      area.position.y = 0.002;
      area.userData.front = front.index;
      frontHits.push(area);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(tile.width * 4);
      canvas.height = Math.round(tile.height * 4);
      const context = canvas.getContext('2d');
      if (context) {
        // The tile wears the colour of the commander who holds the front.
        const holder = table.controller === view.me ? COLORS.mine : COLORS.theirs;
        context.fillStyle = 'rgba(0, 0, 0, 0.25)';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.globalAlpha = 0.14;
        context.fillStyle = holder;
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.globalAlpha = front.isLit ? 1 : 0.6;
        context.strokeStyle = front.isLit ? COLORS.marked : holder;
        context.lineWidth = front.isLit ? 12 : 8;
        context.strokeRect(0, 0, canvas.width, canvas.height);
        context.globalAlpha = 1;
        context.save();
        context.translate((board.x - tile.x) * 4, (board.y - tile.y) * 4);
        if (
          !drawImage(
            context,
            images.get(`fronts/${table.front}`),
            board.width * 4,
            board.height * 4,
          )
        ) {
          context.fillStyle = COLORS.text;
          context.font = '700 72px system-ui, sans-serif';
          context.textAlign = 'center';
          context.textBaseline = 'middle';
          context.fillText(front.label.split(':')[0] ?? '', board.width * 2, board.height * 2);
        }
        context.restore();
      }
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      const tileMesh = new Mesh(
        new PlaneGeometry(tile.width * SCALE, tile.height * SCALE).rotateX(-Math.PI / 2),
        new MeshStandardMaterial({ map: texture, transparent: true, roughness: 0.9 }),
      );
      tileMesh.receiveShadow = true;
      tileMesh.position.copy(toWorld(tile.x + tile.width / 2, tile.y + tile.height / 2));
      tileMesh.position.y = 0.004;
      tileMesh.userData.front = front.index;
      frontHits.push(tileMesh);
      frontLayer.add(area, tileMesh);
      for (const [owner, y] of [
        [rival, front.theirsY],
        [view.me, front.mineY],
      ] as const) {
        const supplies = table.supplies[owner] ?? 0;
        const label = createLabel(
          `${table.controller === owner ? '★ ' : ''}${isMe(view, owner) ? 'You' : nameOf(owner)} ${String(
            table.strength[owner] ?? 0,
          )}${supplies > 0 ? ` (+${String(supplies)} supplies)` : ''}`,
          owner === view.me ? COLORS.mine : COLORS.theirs,
          tile.width,
        );
        label.position.copy(toWorld(tile.x + tile.width / 2, y));
        label.position.y = 0.006;
        frontLayer.add(label);
      }
    }
  }

  /** Where a card of the layout lies in the world. Cards that cover others lie on them. */
  function placeOf(spot: CardSpot, below: number): Place {
    const at = toWorld(spot.pose.x, spot.pose.y);
    const isLifted = spot.isPressed && spot.key.startsWith('hand-');
    return {
      x: at.x,
      y: isLifted ? LIFT : THICKNESS / 2 + below * THICKNESS * 1.3,
      z: at.z,
      scale: spot.pose.width / CARD.width,
      alpha: spot.pose.alpha,
      tilt: isLifted ? 1 : 0,
    };
  }

  /** How many cards of the layout lie below each card: the ones before it that it covers. */
  function countBelow(cards: readonly CardSpot[]): Map<string, number> {
    const counts = new Map<string, number>();
    cards.forEach((card, index) => {
      const size = (pose: Pose) => ({
        width: pose.width,
        height: (pose.width * CARD.height) / CARD.width,
      });
      const mine = size(card.pose);
      let below = 0;
      for (const other of cards.slice(0, index)) {
        const theirs = size(other.pose);
        const overlaps =
          Math.abs(other.pose.x - card.pose.x) < (mine.width + theirs.width) / 2 &&
          Math.abs(other.pose.y - card.pose.y) < (mine.height + theirs.height) / 2;
        if (overlaps) below = Math.max(below, (counts.get(other.key) ?? 0) + 1);
      }
      counts.set(card.key, below);
    });
    return counts;
  }

  /** Brings the card meshes in line with the layout: new ones appear, and gone ones leave. */
  function syncCards(next: Layout, move: boolean): void {
    const keys = new Set(next.cards.map(({ key }) => key));
    const origins = new Set(motion.origins.values());
    for (const [key, mesh] of meshes) {
      if (keys.has(key)) continue;
      meshes.delete(key);
      // A card that becomes another, as a card of the hand that is played, needs no way out.
      if (isAnimating && !origins.has(key)) {
        leaving.set(key, { mesh, exit: motion.exits.get(key) ?? 'away' });
      } else mesh.destroy();
    }
    const below = countBelow(next.cards);
    for (const spot of next.cards) {
      let mesh = meshes.get(spot.key);
      if (!mesh) {
        mesh = new CardMesh(images, spot.key);
        meshes.set(spot.key, mesh);
        cardLayer.add(mesh.group);
        mesh.setPlace(placeOf(spot, below.get(spot.key) ?? 0));
      }
      mesh.setLook(spot.look);
      if (move) mesh.setPlace(placeOf(spot, below.get(spot.key) ?? 0));
    }
  }

  /** Lays out and draws everything for the current update and choice. */
  function paint(): void {
    const current = update;
    if (!current || stage.clientWidth === 0) return;
    const next = layOut(current, choice, false, isWaiting);
    layout = next;
    const tiles = next.fronts.map(({ tile }) => tile);
    if (tiles.length > 0) {
      center = {
        x: tiles.reduce((sum, { x, width }) => sum + x + width / 2, 0) / tiles.length,
        y: tiles.reduce((sum, { y, height }) => sum + y + height / 2, 0) / tiles.length,
      };
    }
    frameCamera(next, String(current.view.fronts.length));
    drawPage(current, next);
    drawFronts(current, next);
    drawEffects(current, next);
    syncCards(next, !isAnimating);
    describe();
    render();
  }

  /** Draws what moves with the cards: the strength bar of each front, and the pulse of a capture. */
  function drawEffects(current: Update, next: Layout): void {
    fxLayer.clear();
    const { view } = current;
    const piece = (
      material: MeshBasicMaterial,
      x: number,
      top: number,
      bottom: number,
      width = 4,
    ) => {
      if (bottom - top <= 0) return;
      const mesh = new Mesh(barShape, material);
      mesh.scale.set(width * SCALE, 1, (bottom - top) * SCALE);
      mesh.position.copy(toWorld(x, (top + bottom) / 2));
      mesh.position.y = 0.008;
      fxLayer.add(mesh);
    };
    for (const front of next.fronts) {
      const table = view.fronts[front.index];
      if (!table) continue;
      // A bar beside the front, theirs from the far end and mine from the near one.
      const now = shareOf(table.strength, view.me);
      const share =
        shares[front.index] === undefined ? now : mix(shares[front.index] ?? now, now, progress);
      const x = front.tile.x + front.tile.width - 7;
      const top = front.tile.y + 30;
      const bottom = top + 80;
      const split = top + (bottom - top) * (1 - share);
      piece(barMaterials.track, x, top - 1, bottom + 1, 6);
      piece(barMaterials.theirs, x, top, split);
      piece(barMaterials.mine, x, split, bottom);
      const holder = motion.captured.get(front.index);
      if (holder !== undefined && progress < 1) {
        const material = holder === view.me ? pulseMaterials.mine : pulseMaterials.theirs;
        material.opacity = 0.5 * (1 - progress);
        const grow = 1 + progress * 0.35;
        const pulse = new Mesh(pulseShape, material);
        pulse.scale.set(front.tile.width * SCALE * grow, 1, front.tile.height * SCALE * grow);
        pulse.position.copy(
          toWorld(front.tile.x + front.tile.width / 2, front.tile.y + front.tile.height / 2),
        );
        pulse.position.y = 0.003;
        fxLayer.add(pulse);
      }
    }
  }

  /** Shows who won a battle for a while, over the table. It does not hold up the game. */
  function showBanner(record: BattleRecord, speed: number, isMoving: boolean): void {
    const current = update;
    if (!current) return;
    const { title, detail, isMine } = describeBattle(record, current.view, current.names);
    const heading = document.createElement('div');
    heading.textContent = title;
    heading.style.cssText = 'font-size: 26px; font-weight: 800';
    const words = document.createElement('div');
    words.textContent = detail;
    words.style.cssText = 'font-size: 16px; margin-top: 4px';
    banner.replaceChildren(heading, words);
    banner.style.background = isMine ? COLORS.mine : COLORS.theirs;
    banner.style.display = 'block';
    if (isMoving) {
      banner.animate(
        [
          { opacity: 0, scale: '0.6' },
          { opacity: 1, scale: '1.08', offset: 0.7 },
          { opacity: 1, scale: '1' },
        ],
        { duration: 320 / speed, easing: 'ease-out' },
      );
    }
    window.clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => {
      banner.style.display = 'none';
    }, BANNER / speed);
  }

  /** Moves, turns over, brings and takes away cards between two layouts. */
  async function animate(
    before: Map<string, { place: Place; look: Look | null }>,
    duration: number,
  ): Promise<void> {
    const current = layout;
    if (!current || duration <= 0) return;
    const below = countBelow(current.cards);
    const moves = current.cards.flatMap((spot) => {
      const mesh = meshes.get(spot.key);
      if (!mesh) return [];
      const origin = motion.origins.get(spot.key);
      const from = before.get(spot.key)?.place ?? (origin ? before.get(origin)?.place : undefined);
      const to = placeOf(spot, below.get(spot.key) ?? 0);
      return [
        {
          mesh,
          from: from ?? { ...to, y: to.y + 0.4, alpha: 0 },
          to,
          turnFrom: motion.flips.has(spot.key) ? (before.get(spot.key)?.look ?? null) : null,
        },
      ];
    });
    // A card that goes back to the hand goes to the place of its new self there.
    const targets = new Map(
      [...motion.origins].flatMap(([key, origin]) => {
        const spot = current.cards.find((card) => card.key === key);
        return spot ? [[origin, placeOf(spot, 0)] as const] : [];
      }),
    );
    const exits = [...leaving].map(([key, { mesh, exit }]) => ({
      mesh,
      exit,
      from: mesh.place,
      to: targets.get(key) ?? null,
    }));
    isAnimating = true;
    try {
      await tween(duration, abort.signal, (amount) => {
        progress = amount;
        for (const { mesh, from, to, turnFrom } of moves) {
          const distance = Math.hypot(to.x - from.x, to.z - from.z);
          // A card that travels or turns over rises on its way.
          const rise = Math.sin(amount * Math.PI) * Math.min(0.2 + distance * 0.15, 0.9);
          mesh.setPlace({
            x: mix(from.x, to.x, amount),
            y: mix(from.y, to.y, amount) + (distance > 0.01 || turnFrom ? rise : 0),
            z: mix(from.z, to.z, amount),
            scale: mix(from.scale, to.scale, amount),
            alpha: mix(from.alpha, to.alpha, amount),
            tilt: mix(from.tilt, to.tilt, amount),
          });
          if (turnFrom) mesh.setTurn(amount, turnFrom);
        }
        for (const { mesh, exit, from, to } of exits) {
          if (exit === 'destroyed') mesh.setBurn(amount);
          else if (exit === 'to-hand' && to) {
            mesh.setPlace({
              x: mix(from.x, to.x, amount),
              y: mix(from.y, to.y, amount) + Math.sin(amount * Math.PI) * 0.6,
              z: mix(from.z, to.z, amount),
              scale: mix(from.scale, to.scale, amount),
              alpha: from.alpha * (1 - amount * amount),
              tilt: mix(from.tilt, to.tilt, amount),
            });
          } else mesh.setPlace({ ...from, alpha: from.alpha * (1 - amount) });
        }
        if (update && layout) drawEffects(update, layout);
        renderer.render(scene, camera);
      });
    } finally {
      for (const { mesh } of moves) mesh.setTurn(1, null);
      for (const { mesh } of leaving.values()) mesh.destroy();
      leaving.clear();
      progress = 1;
      isAnimating = false;
    }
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
      const before = new Map(
        [...meshes].map(([key, mesh]) => [key, { place: mesh.place, look: mesh.look }]),
      );
      update = message;
      isWaiting = false;
      choice = NOTHING;
      press = null;
      controls.enabled = true;
      alert.textContent = '';
      const said = message.events.flatMap((event) => {
        const line = describeEvent(event, { playerId: message.playerId, names: message.names });
        return line === null ? [] : [line];
      });
      if (message.result) said.push(describeTurn(message));
      if (said.length > 0) announcer.textContent = said.join('. ');
      // After a jump, as in a replay, or at a new battle, nothing moves.
      const isLive =
        previous !== null &&
        message.events.length > 0 &&
        !message.events.some(({ type }) => type === 'BATTLE_STARTED');
      const speed = Math.max(host.getAnimationSpeed(), 0.1);
      const duration = isLive && !prefersReducedMotion() ? DURATION / speed : 0;
      motion = planMotion(previous, message.view, message.events, new Set(before.keys()));
      shares =
        previous && isLive
          ? previous.fronts.map((table) => shareOf(table.strength, previous.me))
          : [];
      isAnimating = duration > 0;
      progress = duration > 0 ? 0 : 1;
      paint();
      if (motion.battle && previous) showBanner(motion.battle, speed, !prefersReducedMotion());
      await animate(before, duration);
      motion = NO_MOTION;
      paint();
      renderer.render(scene, camera);
      return message.revision;
    },
    stop() {
      abort.abort();
      window.clearTimeout(bannerTimer);
      cancelAnimationFrame(frame);
      resize.disconnect();
      arrange.disconnect();
      stage.removeEventListener('pointerdown', handleDown, { capture: true });
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      controls.dispose();
      layer.stop();
      for (const mesh of meshes.values()) mesh.destroy();
      dispose(frontLayer);
      fxLayer.clear();
      barShape.dispose();
      pulseShape.dispose();
      for (const material of [...Object.values(barMaterials), ...Object.values(pulseMaterials)]) {
        material.dispose();
      }
      cloth.geometry.dispose();
      cloth.material.map?.dispose();
      cloth.material.dispose();
      renderer.dispose();
      root.remove();
    },
  };
}
