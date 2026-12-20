/** The look of the table. Wide screens put the players at the side, phones below the table. */
export const STYLES = `
.gr {
  --gold: #f7c948;
  --line: #3a4356;
  --dim: #aab3c5;
  --duration: 300ms;
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: 12px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(260px, 340px);
  grid-template-areas: 'head head' 'table side';
  align-content: start;
  gap: 12px;
  background: #1d2330;
  color: #f4f1ea;
  font: 15px/1.4 system-ui, sans-serif;
}
.gr *, .gr *::before, .gr *::after { box-sizing: inherit; }
.gr button {
  font: inherit;
  color: inherit;
  background: #2b3447;
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 6px 12px;
  min-height: 40px;
  cursor: pointer;
}
.gr button:disabled { opacity: 0.45; cursor: default; }
.gr button.primary { background: #c8921e; border-color: var(--gold); color: #1d2330; font-weight: 600; }
.gr-head { grid-area: head; display: flex; flex-direction: column; gap: 6px; }
.gr-status { margin: 0; font-size: 20px; font-weight: 700; }
.gr-last { margin: 0; color: var(--dim); }
.gr-alert { margin: 0; color: #ff9a8a; }
.gr-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 40px; }
.gr-table { grid-area: table; display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; }
.gr-side { grid-area: side; display: flex; flex-direction: column; gap: 10px; }
.gr-board {
  display: grid;
  grid-template-columns: repeat(5, minmax(36px, 56px));
  gap: 4px;
  padding: 8px;
  background: #2a2f3d;
  border-radius: 10px;
}
.gr .gr-space { aspect-ratio: 1; padding: 3px; min-height: 0; border-radius: 50%; background: #20242f; }
.gr .gr-space[aria-pressed='true'] { outline: 3px solid var(--gold); outline-offset: 1px; }
.gr .gr-space.is-offered { border-color: var(--gold); }
.gr-space img, .gr-token img { width: 100%; height: 100%; display: block; }
.gr-board-info { grid-column: 1 / -1; display: flex; justify-content: space-between; color: var(--dim); font-size: 13px; }
.gr-market { display: flex; flex-direction: column; gap: 8px; min-width: 0; flex: 1 1 420px; }
.gr-row { display: flex; gap: 6px; overflow-x: auto; padding: 4px; }
.gr .gr-card {
  flex: 0 0 auto;
  width: 84px;
  aspect-ratio: 5 / 7;
  padding: 0;
  border-radius: 6px;
  overflow: hidden;
  background: #2b3447;
  position: relative;
}
.gr div.gr-card { border: 1px solid var(--line); }
.gr .gr-card img { width: 100%; height: 100%; display: block; }
.gr .gr-card.is-picked { outline: 3px solid var(--gold); outline-offset: 2px; }
.gr .gr-card.is-small { width: 56px; }
.gr .gr-deck-count {
  position: absolute; right: 4px; bottom: 4px; padding: 0 6px;
  background: #1d2330cc; border-radius: 8px; font-size: 13px;
}
.gr-royals { display: flex; gap: 6px; }
.gr .is-target { outline: 3px dashed var(--gold); outline-offset: 2px; }
.gr-panel { background: #262d3c; border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; }
.gr-panel.is-active { border-color: var(--gold); }
.gr-panel > summary { font-weight: 600; padding: 4px 0; }
.gr-panel .bgs-panel-body { display: flex; flex-direction: column; gap: 8px; padding: 6px 0; }
.gr-goals { display: flex; gap: 12px; flex-wrap: wrap; color: var(--dim); font-size: 13px; }
.gr-tokens { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
.gr-token { display: flex; flex-direction: column; align-items: center; font-size: 13px; }
.gr-token img { width: 28px; height: 28px; }
.gr-bonus { color: var(--gold); }
.gr-zone { display: flex; gap: 4px; flex-wrap: wrap; min-height: 40px; padding: 4px; border-radius: 6px; }
.gr-zone-label { color: var(--dim); font-size: 13px; margin: 0; }
.gr .is-new { animation: gr-appear var(--duration) ease-out; }
@keyframes gr-appear { from { opacity: 0; transform: scale(0.6); } }
@media (max-width: 899px) {
  .gr { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'head' 'table' 'side'; padding: 8px; }
  .gr .gr-card { width: 64px; }
  .gr-status { font-size: 17px; }
}
@media (prefers-reduced-motion: reduce) { .gr .is-new { animation: none; } }
`;
