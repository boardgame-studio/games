/** The look of the board. The grid fits the smaller side of the screen, on a phone too. */
export const STYLES = `
.ttt {
  --x: #62b0e8;
  --o: #f7c948;
  --cell: #323f4b;
  --legal: #3e4c59;
  --win: #54705a;
  --duration: 250ms;
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  background: #1f2933;
  color: #f5f7fa;
  font: 16px/1.4 system-ui, sans-serif;
}
.ttt *, .ttt *::before, .ttt *::after { box-sizing: inherit; }
.ttt-status { margin: 0; font-size: 1.2em; font-weight: 600; text-align: center; min-height: 1.4em; }
.ttt-alert { margin: 0; color: #ff9b8a; min-height: 1.4em; }
.ttt-alert:empty { visibility: hidden; }
.ttt-grid {
  display: grid;
  grid-template: repeat(3, minmax(0, 1fr)) / repeat(3, minmax(0, 1fr));
  gap: 8px;
  width: min(100%, 60vh, 420px);
  aspect-ratio: 1;
  container-type: inline-size;
}
.ttt-cell {
  font: 700 22cqi / 1 system-ui, sans-serif;
  min-width: 0;
  min-height: 0;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 10px;
  background: var(--cell);
  color: var(--x);
  cursor: default;
  transition: background-color var(--duration);
}
.ttt-cell[data-mark='O'] { color: var(--o); }
.ttt-cell.is-legal { background: var(--legal); cursor: pointer; }
.ttt-cell.is-winning { background: var(--win); }
.ttt-cell.is-pending { opacity: 0.4; }
.ttt-cell.is-new { animation: ttt-appear var(--duration) ease-out; }
.ttt-cell.is-legal:is(:hover, :focus-visible)::after {
  content: attr(data-preview);
  opacity: 0.35;
}
.ttt-cell:focus-visible { outline: 3px solid #f7c948; outline-offset: 2px; }
@keyframes ttt-appear { from { transform: scale(0.6); opacity: 0; } }
.ttt-players { display: flex; gap: 16px; margin: 0; padding: 0; list-style: none; }
.ttt-player { padding: 4px 10px; border-radius: 6px; border: 1px solid transparent; }
.ttt-player[data-mark='X'] { color: var(--x); }
.ttt-player[data-mark='O'] { color: var(--o); }
.ttt-player.is-active { border-color: currentColor; }
.ttt-player.is-winner { font-weight: 700; }
@media (prefers-reduced-motion: reduce) { .ttt { --duration: 0ms; } }
`;
