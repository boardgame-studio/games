/** The look of the table. The scores are at the side on a wide screen, and below on a phone. */
export const STYLES = `
.tb {
  --duration: 350ms;
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: 12px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(220px, 300px);
  grid-template-areas: 'head side' 'others side' 'felt side' 'hand side';
  /* No row is lower than what is in it: a low screen scrolls. */
  grid-template-rows: auto auto minmax(max-content, 1fr) max-content;
  gap: 10px;
  background: #3b2f2a;
  color: #f7f5ef;
  font: 15px/1.4 system-ui, sans-serif;
}
.tb *, .tb *::before, .tb *::after { box-sizing: inherit; }
.tb button { font: inherit; }
.tb-head { grid-area: head; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; }
.tb-status { margin: 0; font-size: 1.1em; font-weight: 600; flex-basis: 100%; }
.tb-last { margin: 0; color: #e3d9cf; }
.tb-last:empty, .tb-alert:empty, .tb-choices:empty { display: none; }
.tb-alert { margin: 0; color: #ffb3a7; }
.tb-choices { display: flex; flex-wrap: wrap; gap: 8px; flex-basis: 100%; }
.tb-set, .tb-finish {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 44px;
  padding: 4px 10px;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
}
.tb-set { background: #f7c948; color: #1f2933; font-weight: 700; }
.tb-set .pc-card { --card-width: 30px; box-shadow: none; }
.tb-finish { background: #e3d9cf; color: #1f2933; }
.tb-others { grid-area: others; display: flex; justify-content: space-around; gap: 8px; flex-wrap: wrap; }
.tb-seat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 10px;
  border: 2px solid transparent;
  border-radius: 12px;
  text-align: center;
}
.tb-seat.is-active { border-color: #f7c948; }
.tb-backs { display: flex; min-height: 42px; }
.tb-backs .pc-back { --card-width: 30px; }
.tb-backs .pc-back + .pc-back { margin-left: -20px; }
.tb-name { font-weight: 600; overflow-wrap: anywhere; }
.tb-count { font-size: 0.85em; color: #e3d9cf; }
.tb-felt {
  grid-area: felt;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  border-radius: 20px;
  background: #54423a;
}
.tb-play { display: flex; gap: 6px; justify-content: center; }
.tb-play .pc-card { --card-width: clamp(48px, 9vmin, 72px); }
.tb-play .pc-card.is-played { box-shadow: 0 0 0 4px #7fc4e8; }
.tb-open {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  align-content: center;
  justify-content: center;
  gap: 10px;
  min-height: 140px;
  padding: 10px;
  border: 2px dashed rgb(255 255 255 / 20%);
  border-radius: 16px;
}
.tb-open.is-target { border-color: #f7c948; background: rgb(247 201 72 / 10%); }
.tb-open[data-empty='true']::before { content: 'The table is empty'; color: #c9b9ab; }
.tb-open .pc-card {
  --card-width: clamp(48px, 10vmin, 76px);
  transition: transform var(--duration), opacity var(--duration), box-shadow var(--duration);
}
.tb-open .pc-card.is-unusable { opacity: 0.45; }
.tb-open .pc-card.is-usable { box-shadow: 0 0 0 2px #f7c948; }
.tb-open .pc-card.is-hinted { box-shadow: 0 0 0 5px #f7c948; transform: translateY(-8px); }
.tb-open .pc-card.is-left { box-shadow: 0 0 0 4px #7fc4e8; }
.tb-open .pc-card.is-taken { opacity: 0; transform: scale(0.6); }
.tb-felt .pc-card.is-new { animation: tb-arrive var(--duration) ease-out; }
@keyframes tb-arrive { from { opacity: 0; transform: translateY(30px); } }
.tb-hand {
  grid-area: hand;
  display: flex;
  /* A hand wider than the screen scrolls from its first card. */
  justify-content: safe center;
  gap: 6px;
  padding: 16px 8px 6px;
  overflow-x: auto;
  container-type: inline-size;
}
.tb-hand .pc-card {
  --card-width: clamp(48px, calc((100cqi - 16px) / var(--count) - 6px), 84px);
  cursor: default;
  transition: transform 120ms;
}
.tb-hand .pc-card[aria-disabled='true'] { filter: brightness(0.8); }
.tb-hand .pc-card.is-legal { cursor: grab; transform: translateY(-8px); }
.tb-hand .pc-card.is-legal:hover, .tb-hand .pc-card.is-picked { transform: translateY(-18px); }
.tb-side { grid-area: side; }
.tb-side .bgs-panel > summary { font-weight: 600; padding: 4px 0; }
.tb-scores { width: 100%; border-collapse: collapse; }
.tb-scores th, .tb-scores td { padding: 4px 6px; text-align: left; border-bottom: 1px solid rgb(255 255 255 / 15%); }
.tb-scores td + td, .tb-scores th + th { text-align: right; }
.tb-scores tr.is-winner td { color: #f7c948; font-weight: 700; }
.tb-note { margin: 8px 0 4px; font-size: 0.85em; color: #e3d9cf; }
.tb-deal { margin: 0; padding-left: 18px; font-size: 0.85em; }
@media (max-width: 899px) {
  .tb {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'head' 'others' 'felt' 'hand' 'side';
    grid-template-rows: auto auto max-content max-content auto;
  }
}
@media (prefers-reduced-motion: reduce) { .tb { --duration: 0ms; } }
`;
