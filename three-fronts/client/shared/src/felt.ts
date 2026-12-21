import { COLORS } from './layout.js';

/** The felt of the table: a lit middle and darker edges, with a fine weave. */
export function drawFelt(size = 512): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const light = context.createRadialGradient(
    size / 2,
    size * 0.43,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.74,
  );
  light.addColorStop(0, '#3b5040');
  light.addColorStop(0.6, COLORS.background);
  light.addColorStop(1, '#18211a');
  context.fillStyle = light;
  context.fillRect(0, 0, size, size);
  // A fine speckle, as of the fibres of felt, the same each time.
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let dot = 0; dot < size * size * 0.034; dot++) {
    context.fillStyle = next() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
    context.fillRect(next() * size, next() * size, 1, 1);
  }
  return canvas;
}
