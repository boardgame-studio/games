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
  /* A lit table: brighter in the middle, darker at the edges. */
  background: radial-gradient(ellipse at 40% 35%, #2a3346 0%, #1d2330 60%, #141821 100%) fixed;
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
  background: linear-gradient(160deg, #343a4b, #252a37);
  border-radius: 10px;
  box-shadow: 0 6px 18px rgb(0 0 0 / 40%), inset 0 1px 0 rgb(255 255 255 / 8%);
}
.gr .gr-space {
  aspect-ratio: 1;
  padding: 3px;
  min-height: 0;
  border-radius: 50%;
  background: radial-gradient(circle at 50% 60%, #171a22, #23283400 70%), #20242f;
  box-shadow: inset 0 2px 4px rgb(0 0 0 / 50%);
}
.gr .gr-space img { filter: drop-shadow(0 2px 2px rgb(0 0 0 / 50%)); }
.gr .gr-space[aria-pressed='true'] { outline: 3px solid var(--gold); outline-offset: 1px; }
.gr .gr-space.is-offered { border-color: var(--gold); }
.gr-space img, .gr-token img { width: 100%; height: 100%; display: block; }
.gr-board-info { grid-column: 1 / -1; display: flex; justify-content: space-between; color: var(--dim); font-size: 13px; }
.gr-market { display: flex; flex-direction: column; gap: 8px; min-width: 0; flex: 1 1 420px; }
.gr-row { display: flex; gap: 6px; overflow-x: auto; padding: 4px; }
.gr .gr-card {
  box-shadow: 0 3px 8px rgb(0 0 0 / 40%);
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
.gr-royal-side { display: flex; flex-direction: column; gap: 6px; }
.gr-royals { display: grid; grid-template-columns: repeat(2, auto); gap: 6px; }
.gr .is-target { outline: 3px dashed var(--gold); outline-offset: 2px; }
.gr-panel { background: #262d3c; border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; }
.gr-panel { transition: box-shadow var(--duration); }
.gr-panel.is-active { border-color: var(--gold); box-shadow: 0 0 0 1px var(--gold), 0 0 22px rgb(247 201 72 / 35%); }
.gr-panel > summary { font-weight: 600; padding: 4px 0; }
.gr-panel .bgs-panel-body { display: flex; flex-direction: column; gap: 8px; padding: 6px 0; }
.gr-goals { display: flex; gap: 12px; flex-wrap: wrap; color: var(--dim); font-size: 13px; }
.gr-tokens { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
.gr-token { display: flex; flex-direction: column; align-items: center; font-size: 13px; }
.gr-token img { width: 28px; height: 28px; }
.gr-bonus { color: var(--gold); }
.gr-zone { display: flex; gap: 4px; flex-wrap: wrap; min-height: 40px; padding: 4px; border-radius: 6px; }
.gr-zone-label { color: var(--dim); font-size: 13px; margin: 0; }
/* Bonuses: a little stack of cards for each colour, with its count. */
.gr-chip {
  display: inline-grid;
  place-items: center;
  min-width: 30px;
  height: 24px;
  padding: 0 6px;
  border-radius: 5px;
  font-weight: 800;
  color: #ffffff;
  box-shadow: 3px -2px 0 rgb(0 0 0 / 35%);
}
.gr-chip.is-white { background: #f1ede4; color: #1f2430; }
.gr-chip.is-blue { background: #2f6fd6; }
.gr-chip.is-green { background: #2e9e5b; }
.gr-chip.is-red { background: #d63b3b; }
.gr-chip.is-black { background: #3b3b46; outline: 1px solid #8c8c9c; }
.gr-none, .gr-royal-count { color: var(--dim); font-size: 13px; align-self: center; }
.gr-royal-count { color: var(--gold); font-weight: 700; }
/* Things that fly over the page, from where they were to where they go. */
.gr-fx { position: fixed; inset: 0; pointer-events: none; z-index: 5; perspective: 900px; }
.gr-flying { position: fixed; filter: drop-shadow(0 8px 10px rgb(0 0 0 / 45%)); }
.gr-flying img { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 6px; }
/* Who won, over the table for a while. */
.gr-banner {
  position: fixed;
  left: 50%;
  top: 40%;
  translate: -50% -50%;
  z-index: 6;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 16px 36px;
  border: 3px solid rgb(255 255 255 / 75%);
  border-radius: 16px;
  background: #f7c948;
  color: #1d2330;
  box-shadow: 0 10px 30px rgb(0 0 0 / 50%);
  pointer-events: none;
}
.gr-banner[hidden] { display: none; }
.gr-banner.is-mine { background: #7fd18b; }
.gr-banner.is-moving { animation: gr-banner 360ms ease-out; }
.gr-banner-title { font-size: 1.7em; font-weight: 800; }
@keyframes gr-banner { from { opacity: 0; scale: 0.6; } 70% { opacity: 1; scale: 1.08; } }
@media (max-width: 899px) {
  .gr { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'head' 'table' 'side'; padding: 8px; }
  .gr .gr-card { width: 64px; }
  .gr-status { font-size: 17px; }
}
@media (prefers-reduced-motion: reduce) { .gr-banner.is-moving { animation: none; } }
`;
