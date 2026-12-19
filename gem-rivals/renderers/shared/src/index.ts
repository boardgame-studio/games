/**
 * What the renderers of Gem Rivals share. It knows the rules, but no technology of pictures: no
 * DOM, no scene toolkit and no Pixi.
 */
export { drawAssets, drawBack, drawBoard, drawCard, drawRoyal, TOKEN_COLORS } from './art.js';
export {
  actionsOf,
  canChoose,
  findPrivilege,
  findTake,
  NO_GEMS,
  toggleGem,
  type CommandOf,
  type GemChoice,
} from './choices.js';
export {
  count,
  describeCard,
  describeEvent,
  describeRoyal,
  nameCard,
  TOKEN_NAMES,
} from './text.js';
