/** The look of the board. The players are at the side on a wide screen, and below on a phone. */
export const STYLES = `
.nl {
  --red: #c8322b; --red-light: #f3b3ae;
  --blue: #1f5fa8; --blue-light: #aecbea;
  --yellow: #d39a00; --yellow-light: #f7dc8f;
  --green: #2c7a3f; --green-light: #aed9b6;
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #2f3e46;
  color: #f7f5ef;
  font: 15px/1.4 system-ui, sans-serif;
}
.nl *, .nl *::before, .nl *::after { box-sizing: inherit; }
.nl button { font: inherit; }
.nl-head { display: flex; flex-wrap: wrap; gap: 4px 16px; align-items: baseline; }
.nl-status { margin: 0; font-size: 1.1em; font-weight: 600; }
.nl-alert { margin: 0; color: #ffb3a7; }
.nl-alert:empty { display: none; }
.nl-main { flex: 1; display: flex; gap: 16px; align-items: flex-start; align-content: flex-start; justify-content: center; flex-wrap: wrap; }
.nl-board {
  flex: 0 1 auto;
  width: min(100%, 640px, calc(100vh - 120px));
  min-width: 260px;
  container-type: inline-size;
}
.nl-grid {
  display: grid;
  grid-template-columns: repeat(11, minmax(0, 1fr));
  grid-template-rows: repeat(11, minmax(0, 1fr));
  gap: 1.2cqi;
  aspect-ratio: 1;
  padding: 2cqi;
  border-radius: 3cqi;
  background: #f4ecd8;
}
.nl-place {
  position: relative;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 0.4cqi solid #4a4238;
  background: #fff;
}
.nl-seat-0 { --seat: var(--red); --seat-light: var(--red-light); }
.nl-seat-1 { --seat: var(--blue); --seat-light: var(--blue-light); }
.nl-seat-2 { --seat: var(--yellow); --seat-light: var(--yellow-light); }
.nl-seat-3 { --seat: var(--green); --seat-light: var(--green-light); }
.nl-goal, .nl-yard, .nl-start { background: var(--seat-light); }
.nl-start { border-color: var(--seat); border-width: 0.8cqi; }
.nl-place.is-path { box-shadow: 0 0 0 0.8cqi #111 inset; }
.nl-place.is-target { box-shadow: 0 0 0 1.2cqi #111 inset; background: #fff7c2; }
.nl-piece {
  width: 78%;
  height: 78%;
  padding: 0;
  border: 0.5cqi solid #fff;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, rgb(255 255 255 / 55%), transparent 45%), var(--seat);
  box-shadow: 0 0.4cqi 0.8cqi rgb(0 0 0 / 45%);
  cursor: default;
}
.nl-piece.is-movable {
  cursor: pointer;
  outline: 0.9cqi solid #111;
  outline-offset: 0.4cqi;
  animation: nl-pulse 1.2s ease-in-out infinite;
}
/* The marks pulse in color only, so that nothing moves under the pointer. */
@keyframes nl-pulse { 50% { outline-color: #f7c948; } }
@keyframes nl-glow { 50% { box-shadow: 0 0 0 1cqi #fff; } }
.nl-die {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  padding: 6%;
  border: 0.5cqi solid #4a4238;
  border-radius: 18%;
  background: #fff;
  color: #2b2620;
  font-size: 5cqi;
  font-weight: 700;
}
.nl-die img { width: 100%; height: 100%; }
.nl-die.is-ready { cursor: pointer; box-shadow: 0 0 0 1cqi #f7c948; animation: nl-glow 1.2s ease-in-out infinite; }
.nl-die:disabled { cursor: default; }
.nl-players { flex: 0 0 220px; margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; }
.nl-player {
  display: grid;
  grid-template-columns: auto 1fr;
  column-gap: 8px;
  align-items: center;
  padding: 6px 10px;
  border: 2px solid transparent;
  border-radius: 10px;
  background: rgb(255 255 255 / 6%);
}
.nl-player.is-active { border-color: #f7c948; }
.nl-dot { grid-row: span 2; width: 18px; height: 18px; border-radius: 50%; background: var(--seat); border: 2px solid #fff; }
.nl-name { font-weight: 600; overflow-wrap: anywhere; }
.nl-info { font-size: 0.85em; color: #d8e2dc; }
@media (max-width: 699px) {
  .nl-board { width: 100%; }
  .nl-players { flex-basis: 100%; flex-direction: row; flex-wrap: wrap; }
  .nl-player { flex: 1 1 140px; }
}
@media (prefers-reduced-motion: reduce) {
  .nl-piece.is-movable, .nl-die.is-ready { animation: none; }
}
`;
