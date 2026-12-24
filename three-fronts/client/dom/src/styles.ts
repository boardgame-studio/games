/**
 * The look of the table. The fronts are columns, with the other commander's stacks above each front
 * and the player's below. The panels are at the side on a wide screen, and below on a phone.
 */
export const STYLES = `
.tf {
  --duration: 350ms;
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: 10px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(240px, 320px);
  grid-template-areas: 'head side' 'other side' 'field side' 'hand side';
  grid-template-rows: auto auto 1fr auto;
  gap: 10px;
  /* Felt, lit in the middle and darker at the edges. */
  background:
    radial-gradient(ellipse at 50% 40%, #3b5040 0%, #2c3a2e 60%, #18211a 100%) fixed;
  color: #f4f1ea;
  font: 15px/1.4 system-ui, sans-serif;
}
.tf *, .tf *::before, .tf *::after { box-sizing: inherit; }
.tf button { font: inherit; color: inherit; }
.tf-head { grid-area: head; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
.tf-status { margin: 0; font-size: 1.1em; font-weight: 600; flex-basis: 100%; }
.tf-alert { margin: 0; color: #ffb3a7; flex-basis: 100%; }
.tf-info { margin: 0; color: #b9c2b4; font-size: 0.9em; flex-basis: 100%; min-height: 1.4em; }
.tf-alert:empty, .tf-controls:empty { display: none; }
.tf-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex-basis: 100%; }
.tf-button {
  min-height: 40px;
  padding: 4px 14px;
  border: 0;
  border-radius: 8px;
  background: #e3ddd0;
  color: #1f2430 !important;
  cursor: pointer;
}
.tf-button.is-primary { background: #f7c948; font-weight: 700; }
.tf-face[aria-pressed='true'] { background: #7fd18b; font-weight: 700; }
.tf-confirm { margin: 0; flex-basis: 100%; }
.tf-names { display: flex; flex-direction: column; gap: 4px; flex-basis: 100%; }
.tf-name-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.tf-name-front { min-width: 70px; font-weight: 600; }
.tf-name { min-width: 40px; padding: 4px 8px; }
.tf-other { grid-area: other; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
.tf-who { font-weight: 600; padding: 2px 8px; border: 2px solid transparent; border-radius: 8px; }
.tf-who.is-active { border-color: #f7c948; }
.tf-backs { display: flex; flex-wrap: wrap; gap: 3px; }
.tf-small { display: block; width: 30px; aspect-ratio: 96 / 134; border-radius: 3px; overflow: hidden; }
.tf-small img, .tf-card img, .tf-board img { display: block; width: 100%; height: 100%; }
.tf-field {
  grid-area: field;
  display: grid;
  grid-template-columns: repeat(var(--fronts, 3), minmax(0, 1fr));
  grid-template-rows: 1fr auto 1fr;
  gap: 6px 8px;
  container-type: inline-size;
  --card-w: clamp(40px, calc(100cqi / var(--fronts, 3) - 24px), 96px);
}
.tf-front {
  grid-row: span 3;
  display: grid;
  grid-template-rows: subgrid;
  justify-items: center;
  padding: 4px;
  border: 2px solid transparent;
  border-radius: 14px;
  min-width: 0;
}
.tf-front.is-target { border-color: #f7c948; background: rgb(247 201 72 / 10%); }
.tf-stack { display: flex; align-items: center; min-height: calc(var(--card-w) * 134 / 96); }
.tf-stack.is-mine { flex-direction: column; justify-content: flex-start; }
.tf-stack.is-theirs { flex-direction: column-reverse; justify-content: flex-start; }
.tf-stack.is-mine > .tf-card + .tf-card { margin-top: calc(var(--card-w) * -1.05); }
.tf-stack.is-theirs > .tf-card + .tf-card { margin-bottom: calc(var(--card-w) * -1.05); }
.tf-card {
  position: relative;
  display: block;
  flex: none;
  width: var(--card-w);
  aspect-ratio: 96 / 134;
  padding: 0;
  border: 0;
  border-radius: 6px;
  overflow: hidden;
  background: #d8d2c4;
  box-shadow: 0 2px 5px rgb(0 0 0 / 45%);
  transition: transform 120ms, box-shadow 120ms;
}
button.tf-card { cursor: pointer; }
.tf-card.is-usable { box-shadow: 0 0 0 4px #f7c948; z-index: 1; }
.tf-card[data-place].is-target { box-shadow: 0 0 0 4px #f7c948; z-index: 1; }
.tf-card.is-picked { box-shadow: 0 0 0 4px #7fd18b; z-index: 2; }
.tf-note {
  position: absolute;
  inset: 6px 4px auto;
  padding: 1px 2px;
  border-radius: 4px;
  background: rgb(0 0 0 / 60%);
  color: #f7c948;
  font-size: 0.75em;
  font-weight: 700;
  text-align: center;
  overflow-wrap: anywhere;
}
.tf-strength {
  position: absolute;
  right: 3px;
  bottom: 3px;
  min-width: 1.6em;
  padding: 0 4px;
  border-radius: 999px;
  background: #f7c948;
  color: #1f2430;
  font-weight: 800;
  text-align: center;
}
/* Copies of cards that leave, over the page while they go. */
.tf-fx { position: fixed; inset: 0; pointer-events: none; z-index: 5; perspective: 900px; }
.tf-ghost { position: fixed; box-shadow: 0 8px 18px rgb(0 0 0 / 40%); }
.tf-field, .tf-hand-cards { perspective: 900px; }
.tf-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  width: 100%;
  max-width: 180px;
  padding: 4px;
  border: 2px solid rgb(255 255 255 / 20%);
  border-radius: 10px;
  background: rgb(0 0 0 / 20%);
  cursor: pointer;
}
.tf-tile.is-held-mine { border-color: rgb(127 209 139 / 60%); background: rgb(127 209 139 / 12%); }
.tf-tile.is-held-theirs { border-color: rgb(240 138 126 / 60%); background: rgb(240 138 126 / 12%); }
.tf-tile.is-usable { border-color: #f7c948; box-shadow: 0 0 0 3px #f7c948; }
.tf-tile.is-captured-mine { animation: tf-capture-mine calc(var(--duration) * 1.6) ease-out; }
.tf-tile.is-captured-theirs { animation: tf-capture-theirs calc(var(--duration) * 1.6) ease-out; }
@keyframes tf-capture-mine { from { box-shadow: 0 0 0 0 #7fd18b, 0 0 24px 6px #7fd18b; } to { box-shadow: 0 0 0 18px transparent; } }
@keyframes tf-capture-theirs { from { box-shadow: 0 0 0 0 #f08a7e, 0 0 24px 6px #f08a7e; } to { box-shadow: 0 0 0 18px transparent; } }
/* The strengths of a front as a tug of war: theirs from the top, mine from the bottom. */
.tf-bar {
  position: absolute;
  top: 26px;
  bottom: 26px;
  right: 3px;
  width: 5px;
  border-radius: 3px;
  background: #f08a7e;
  overflow: hidden;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 35%);
}
.tf-bar-mine {
  position: absolute;
  inset: auto 0 0;
  height: calc(var(--share, 0.5) * 100%);
  background: #7fd18b;
  transition: height var(--duration) ease-in-out;
}
.tf-board { display: block; width: 100%; aspect-ratio: 140 / 84; border-radius: 6px; overflow: hidden; }
.tf-board img { object-fit: contain; }
.tf-board .bgs-missing-asset { display: grid; place-items: center; width: 100%; height: 100%; font-weight: 700; }
.tf-side-strength { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; font-size: 0.9em; }
.tf-side-strength.is-mine { color: #7fd18b; }
.tf-side-strength.is-theirs { color: #f08a7e; }
.tf-supplies { display: inline-flex; align-items: center; gap: 1px; font-weight: 600; }
.tf-supplies img { width: 1.1em; height: 1.1em; }
.tf-hand { grid-area: hand; min-width: 0; border-radius: 18px; transition: background var(--duration); }
/* A soft glow under the hand when it is the player's turn. */
.tf-hand.is-active { background: radial-gradient(ellipse at 50% 60%, rgb(127 209 139 / 22%), transparent 70%); }
/* The cards measure the row, not the grid item: a grid item that is a container would hide its
   height from the grid, and the hand would lie over what comes after it. */
.tf-hand-cards {
  display: flex;
  /* Cards keep their own height, and a hand wider than the screen scrolls from its first card. */
  align-items: flex-start;
  justify-content: safe center;
  gap: 6px;
  padding: 14px 6px 6px;
  overflow-x: auto;
  container-type: inline-size;
}
/* The hand of the near commander, for someone who watches. */
.tf-hand.is-closed { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding: 8px 0; }
.tf-hand .tf-card { --card-w: clamp(48px, calc((100cqi - 12px) / var(--count) - 6px), 96px); }
.tf-hand .tf-card[aria-disabled='true'] { filter: brightness(0.75); cursor: default; }
.tf-hand .tf-card.is-legal { cursor: grab; transform: translateY(-6px); }
.tf-hand .tf-card.is-legal:hover, .tf-hand .tf-card.is-picked { transform: translateY(-14px); }
/* Who won a battle, over the table for a while. */
.tf-banner {
  position: fixed;
  left: 50%;
  top: 40%;
  translate: -50% -50%;
  z-index: 6;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 16px 32px;
  border: 3px solid rgb(255 255 255 / 70%);
  border-radius: 16px;
  background: #f08a7e;
  color: #1f2430;
  box-shadow: 0 10px 30px rgb(0 0 0 / 45%);
  pointer-events: none;
  text-align: center;
}
.tf-banner[hidden] { display: none; }
.tf-banner.is-mine { background: #7fd18b; }
.tf-banner.is-moving { animation: tf-banner 320ms ease-out; }
.tf-banner-title { font-size: 1.6em; font-weight: 800; }
@keyframes tf-banner { from { opacity: 0; scale: 0.6; } 70% { opacity: 1; scale: 1.08; } }
.tf-side { grid-area: side; display: flex; flex-direction: column; gap: 10px; }
.tf-side .bgs-panel > summary { font-weight: 600; padding: 4px 0; }
.tf-table { width: 100%; border-collapse: collapse; margin: 4px 0; }
.tf-table th, .tf-table td { padding: 3px 6px; text-align: left; border-bottom: 1px solid rgb(255 255 255 / 15%); }
.tf-table td:last-child, .tf-table th:last-child { text-align: right; }
.tf-table tr.is-winner td, .tf-table tr.is-now td { color: #f7c948; font-weight: 700; }
.tf-note-line { margin: 6px 0; font-size: 0.85em; color: #b9c2b4; }
.tf-log { margin: 0; padding-left: 20px; max-height: 260px; overflow-y: auto; font-size: 0.85em; }
@media (max-width: 999px) {
  .tf {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'head' 'other' 'field' 'hand' 'side';
    grid-template-rows: auto auto auto auto auto;
  }
}
@media (prefers-reduced-motion: reduce) { .tf { --duration: 0ms; } }
`;
