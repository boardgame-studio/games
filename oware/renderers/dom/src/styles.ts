/** The look of the board: wood, with the stores at both ends on a wide screen, and above and below on a phone. */
export const STYLES = `
.ow {
  --wood: #6b4226;
  --house: #3f2614;
  --legal: #5a3a1f;
  --seed: #f3d9a4;
  --step: 160ms;
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  background: #24170e;
  color: #f7ecd9;
  font: 16px/1.4 system-ui, sans-serif;
}
.ow *, .ow *::before, .ow *::after { box-sizing: inherit; }
.ow-status { margin: 0; font-size: 1.2em; font-weight: 600; text-align: center; min-height: 1.4em; }
.ow-alert { margin: 0; color: #ff9b8a; min-height: 1.4em; }
.ow-alert:empty { visibility: hidden; }
.ow-board {
  display: grid;
  grid-template-columns: minmax(84px, 120px) minmax(0, 1fr) minmax(84px, 120px);
  grid-template-rows: auto auto;
  grid-template-areas: 'far-store top near-store' 'far-store bottom near-store';
  gap: 10px;
  width: min(100%, 980px);
  padding: 14px;
  border-radius: 24px;
  background: var(--wood);
  container-type: inline-size;
}
.ow-row { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; }
.ow-row.ow-far { grid-area: top; }
.ow-row.ow-near { grid-area: bottom; }
.ow-store.ow-far { grid-area: far-store; }
.ow-store.ow-near { grid-area: near-store; }
.ow-house {
  position: relative;
  aspect-ratio: 1;
  min-width: 0;
  padding: 6px;
  border: 0;
  border-radius: 50%;
  background: var(--house);
  color: inherit;
  font: inherit;
  cursor: default;
  display: grid;
  place-items: center;
}
.ow-house.is-legal { background: var(--legal); cursor: pointer; box-shadow: 0 0 0 2px #c99a5b inset; }
.ow-house.is-legal:hover { background: #6e4826; }
.ow-house.is-pending { opacity: 0.6; }
.ow-house.is-source { box-shadow: 0 0 0 3px #f7c948 inset; }
.ow-house.is-receiving { animation: ow-receive calc(var(--step) * 1.5) ease-out; }
.ow-house.is-captured { animation: ow-capture calc(var(--step) * 3) ease-out; }
.ow-house:focus-visible { outline: 3px solid #f7c948; outline-offset: 2px; }
.ow-dots {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-content: center;
  gap: 3px;
  width: 70%;
}
.ow-dot { width: max(6px, 1.4cqi); aspect-ratio: 1; border-radius: 50%; background: var(--seed); }
.ow-count {
  position: absolute;
  right: 4%;
  bottom: 2%;
  font-size: max(12px, 1.8cqi);
  font-weight: 700;
}
.ow-store {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 8px;
  border-radius: 40px;
  background: var(--house);
  border: 2px solid transparent;
  text-align: center;
}
.ow-store.is-active { border-color: #f7c948; }
.ow-store.is-winner .ow-name::after { content: ' wins'; color: #f7c948; }
.ow-name { font-weight: 600; overflow-wrap: anywhere; }
.ow-captured { font-size: 1.3em; font-weight: 700; color: var(--seed); }
@keyframes ow-receive { 30% { transform: scale(1.12); background: #8a5a2e; } }
@keyframes ow-capture { 30% { background: #b5651d; transform: scale(0.9); } }
@media (max-width: 640px) {
  .ow-board {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'far-store' 'top' 'bottom' 'near-store';
    padding: 10px;
    gap: 8px;
  }
  .ow-row { gap: 5px; }
  .ow-store { flex-direction: row; gap: 12px; border-radius: 16px; }
  .ow-dot { width: max(4px, 1.6cqi); }
  .ow-count { font-size: 13px; }
}
@media (prefers-reduced-motion: reduce) {
  .ow-house.is-receiving, .ow-house.is-captured { animation: none; }
}
`;
