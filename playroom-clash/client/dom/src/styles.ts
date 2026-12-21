/**
 * The look of the table: the board in the middle with the enemy's side at the top, the rack below,
 * and the panels at the side on a wide screen or below on a phone.
 */
export const STYLES = `
.pc {
  --duration: 300ms;
  --blue: #3d7bd9;
  --coral: #e8663d;
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: 10px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(240px, 320px);
  grid-template-areas: 'head side' 'enemy side' 'board side' 'rack side';
  grid-template-rows: auto auto minmax(0, 1fr) auto;
  gap: 8px 12px;
  background: var(--floor, #6b4a3a);
  color: #fff7e6;
  font: 15px/1.4 system-ui, sans-serif;
}
.pc *, .pc *::before, .pc *::after { box-sizing: inherit; }
.pc button { font: inherit; color: inherit; }
.pc-head { grid-area: head; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.pc-status { margin: 0; font-size: 1.1em; font-weight: 600; flex-basis: 100%; }
.pc-alert { margin: 0; color: #ffd0c4; flex-basis: 100%; }
.pc-info { margin: 0; color: #f3e2c4; font-size: 0.9em; flex-basis: 100%; min-height: 1.4em; }
.pc-alert:empty, .pc-controls:empty { display: none; }
.pc-controls { display: flex; flex-wrap: wrap; gap: 8px; flex-basis: 100%; }
.pc-button {
  min-height: 40px;
  padding: 4px 16px;
  border: 0;
  border-radius: 20px;
  background: #fff7e6;
  color: #3a2e2a !important;
  cursor: pointer;
  font-weight: 600;
}
.pc-button.is-primary { background: #f7c948; }
.pc-side-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  padding: 4px 10px;
  border-radius: 10px;
  background: rgb(0 0 0 / 0.18);
}
.pc-enemy { grid-area: enemy; }
.pc-who { font-weight: 700; padding: 1px 8px; border-radius: 8px; border: 2px solid transparent; }
.pc-who.is-active { border-color: #f7c948; }
.pc-counts { font-size: 0.9em; color: #f3e2c4; }
.pc-backs { display: flex; gap: 3px; }
.pc-back {
  display: block;
  width: 30px;
  height: 30px;
  padding: 2px;
  border-radius: 18%;
  border: 2px solid #3a2e2a;
  background: var(--seat);
}
.pc-back img { display: block; width: 100%; height: 100%; }
.pc-piles { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; flex-basis: 100%; font-size: 0.85em; color: #f3e2c4; }
.pc-pile { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; }
.pc-pile .pc-token { width: 28px; padding: 3px; }
.pc-pile .pc-token .pc-strength { font-size: 9px; }
.pc-box .pc-back { width: 22px; height: 22px; opacity: 0.7; }
.pc-board-area { grid-area: board; display: grid; place-items: center; min-height: 260px; container-type: size; }
.pc-board {
  position: relative;
  aspect-ratio: var(--w) / var(--h);
  width: min(100cqw, 100cqh * var(--w) / var(--h));
}
.pc-lines { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.pc-region { stroke: none; transition: fill var(--duration); }
.pc-medal { font: 700 0.32px system-ui, sans-serif; text-anchor: middle; dominant-baseline: central; fill: #3a2e2a; }
.pc-medal-ring { stroke: #3a2e2a; stroke-width: 0.04; }
.pc-base {
  position: absolute;
  translate: -50% -50%;
  width: calc(100% / var(--w) * 0.62);
  aspect-ratio: 1;
  padding: 0;
  border: 3px solid #3a2e2a;
  border-radius: 16%;
  background: var(--base-color);
  cursor: default;
  display: grid;
  place-items: center;
  transition: box-shadow var(--duration), scale var(--duration);
}
.pc-base.is-hq { width: calc(100% / var(--w) * 0.9); border-radius: 10%; border-width: 4px; }
.pc-base.is-target, .pc-base.is-usable { cursor: pointer; box-shadow: 0 0 0 5px #f7c948; }
.pc-base.is-target:hover, .pc-base.is-usable:hover { scale: 1.08; }
.pc-hq-label { font-size: clamp(9px, 1.6cqw, 14px); font-weight: 800; color: #3a2e2a; }
.pc-special {
  position: absolute;
  right: -12%;
  top: -12%;
  width: 42%;
  aspect-ratio: 1;
  border-radius: 50%;
  background: #fff7e6;
  border: 2px solid #3a2e2a;
  padding: 2px;
}
.pc-special img, .pc-token img, .pc-toy img { display: block; width: 100%; height: 100%; }
.pc-token {
  width: 86%;
  aspect-ratio: 1;
  border-radius: 18%;
  background: var(--seat);
  border: 2px solid #3a2e2a;
  box-shadow: inset 0 -4px 0 rgb(0 0 0 / 0.25);
  padding: 8%;
  position: relative;
}
.pc-token.is-new { animation: pc-drop var(--duration) ease-out; }
.pc-token.is-leaving { transition: opacity var(--duration), scale var(--duration); opacity: 0; scale: 0.4; }
@keyframes pc-drop { from { translate: 0 -40%; scale: 1.4; opacity: 0; } }
.pc-strength {
  position: absolute;
  left: -14%;
  bottom: -14%;
  min-width: 46%;
  aspect-ratio: 1;
  border-radius: 50%;
  background: #fff7e6;
  color: #3a2e2a;
  border: 2px solid #3a2e2a;
  font-weight: 800;
  font-size: clamp(9px, 1.4cqw, 14px);
  display: grid;
  place-items: center;
  line-height: 1;
}
.pc-depth {
  position: absolute;
  right: -14%;
  bottom: -14%;
  padding: 0 4px;
  border-radius: 8px;
  background: #3a2e2a;
  color: #fff7e6;
  font-size: clamp(8px, 1.2cqw, 12px);
}
.pc-rack-row { grid-area: rack; }
.pc-rack { display: flex; flex-wrap: wrap; gap: 8px; }
.pc-toy {
  position: relative;
  width: 64px;
  height: 64px;
  padding: 8px;
  border-radius: 18%;
  border: 3px solid #3a2e2a;
  box-shadow: inset 0 -5px 0 rgb(0 0 0 / 0.25);
  background: var(--seat);
  cursor: grab;
  opacity: 0.55;
}
.pc-toy.is-legal { opacity: 1; }
.pc-toy.is-picked { box-shadow: 0 0 0 4px #f7c948; }
.pc-toy.is-new { animation: pc-drop var(--duration) ease-out; }
.pc-side { grid-area: side; display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.pc-side .bgs-panel { background: rgb(0 0 0 / 0.22); border-radius: 10px; padding: 6px 10px; }
.pc-side summary { font-weight: 700; }
.pc-table { width: 100%; border-collapse: collapse; }
.pc-table th, .pc-table td { text-align: left; padding: 2px 4px; }
.pc-table tr.is-winner td { color: #f7c948; font-weight: 700; }
.pc-guide { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.pc-guide li { display: grid; grid-template-columns: 34px 1fr; gap: 8px; align-items: center; }
.pc-guide img { width: 34px; height: 34px; }
.pc-note { margin: 4px 0; font-size: 0.9em; color: #f3e2c4; }
.pc-log { margin: 0; padding-left: 20px; max-height: 260px; overflow: auto; font-size: 0.9em; }
@media (max-width: 760px) {
  .pc {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'head' 'enemy' 'board' 'rack' 'side';
    grid-template-rows: auto auto minmax(300px, 1fr) auto auto;
  }
  .pc-toy { width: 52px; height: 52px; }
}
@media (prefers-reduced-motion: reduce) {
  .pc { --duration: 0ms !important; }
}
`;
