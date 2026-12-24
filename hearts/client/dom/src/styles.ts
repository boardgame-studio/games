/** The look of the table. The scores are at the side on a wide screen, and below on a phone. */
export const STYLES = `
.ht {
  --duration: 350ms;
  --felt: #1e5b3a;
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: 12px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(220px, 300px);
  grid-template-areas: 'head side' 'felt side' 'hand side';
  /* No row is lower than what is in it: a low screen scrolls. */
  grid-template-rows: auto minmax(max-content, 1fr) max-content;
  gap: 10px;
  background: #143d27;
  color: #f4f1ea;
  font: 15px/1.4 system-ui, sans-serif;
}
.ht *, .ht *::before, .ht *::after { box-sizing: inherit; }
.ht button { font: inherit; }
.ht-head { grid-area: head; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; }
.ht-status { margin: 0; font-size: 1.1em; font-weight: 600; }
.ht-alert { margin: 0; color: #ffb3a7; }
.ht-alert:empty { display: none; }
.ht-pass {
  margin-left: auto;
  min-height: 40px;
  padding: 6px 14px;
  border: 0;
  border-radius: 6px;
  background: #f7c948;
  color: #1f2933;
  font-weight: 700;
  cursor: pointer;
}
.ht-pass:disabled { opacity: 0.5; cursor: default; }
.ht-felt {
  grid-area: felt;
  display: grid;
  grid-template-columns: minmax(70px, 1fr) minmax(200px, 2fr) minmax(70px, 1fr);
  grid-template-rows: auto 1fr;
  grid-template-areas: '. top .' 'left trick right';
  gap: 8px;
  padding: 10px;
  border-radius: 20px;
  background: var(--felt);
}
.ht-seat {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 6px;
  border: 2px solid transparent;
  border-radius: 12px;
  text-align: center;
}
.ht-seat.is-active { border-color: #f7c948; }
.ht-top { grid-area: top; }
.ht-left { grid-area: left; }
.ht-right { grid-area: right; }
.ht-back .pc-back { --card-width: 36px; }
.ht-name { font-weight: 600; overflow-wrap: anywhere; }
.ht-count { font-size: 0.85em; color: #cfe3d6; }
.ht-trick {
  grid-area: trick;
  position: relative;
  min-height: 220px;
  border: 2px dashed rgb(255 255 255 / 20%);
  border-radius: 16px;
}
.ht-trick.is-target { border-color: #f7c948; background: rgb(247 201 72 / 10%); }
.ht-slot { position: absolute; display: grid; place-items: center; }
.ht-slot-bottom { left: 50%; bottom: 6%; transform: translateX(-50%); }
.ht-slot-top { left: 50%; top: 6%; transform: translateX(-50%); }
.ht-slot-left { left: 6%; top: 50%; transform: translateY(-50%); }
.ht-slot-right { right: 6%; top: 50%; transform: translateY(-50%); }
.ht-slot .pc-card { --card-width: clamp(48px, 9vmin, 72px); transition: transform var(--duration), opacity var(--duration); }
.ht-slot .pc-card.is-new { animation: ht-arrive var(--duration) ease-out; }
.ht-slot-bottom .pc-card.is-new { --from: 0, 80px; }
.ht-slot-top .pc-card.is-new { --from: 0, -80px; }
.ht-slot-left .pc-card.is-new { --from: -80px, 0; }
.ht-slot-right .pc-card.is-new { --from: 80px, 0; }
@keyframes ht-arrive { from { transform: translate(var(--from, 0, 40px)); opacity: 0; } }
.ht-trick.is-taken .pc-card { opacity: 0; }
.ht-trick.is-taken[data-taken-by='bottom'] .pc-card { transform: translateY(140px); }
.ht-trick.is-taken[data-taken-by='top'] .pc-card { transform: translateY(-140px); }
.ht-trick.is-taken[data-taken-by='left'] .pc-card { transform: translateX(-160px); }
.ht-trick.is-taken[data-taken-by='right'] .pc-card { transform: translateX(160px); }
.ht-hand {
  grid-area: hand;
  display: flex;
  /* A hand wider than the screen scrolls from its first card. */
  justify-content: safe center;
  padding: 18px 8px 6px;
  overflow-x: auto;
  container-type: inline-size;
}
.ht-hand .pc-card {
  /* The cards overlap, so a hand of n cards is 0.58 × n + 0.42 cards wide. */
  --card-width: clamp(40px, calc((100cqi - 16px) / (var(--count) * 0.58 + 0.42)), 84px);
  cursor: default;
  transition: transform 120ms;
}
.ht-hand .pc-card + .pc-card { margin-left: calc(var(--card-width) * -0.42); }
.ht-hand .pc-card[aria-disabled='true'] { filter: brightness(0.75); }
.ht-hand .pc-card.is-legal { cursor: grab; transform: translateY(-10px); }
.ht-hand .pc-card.is-legal:hover, .ht-hand .pc-card.is-picked { transform: translateY(-20px); }
.ht-hand .pc-card[aria-pressed] { cursor: pointer; }
.ht-hand .pc-card.is-marked { transform: translateY(-22px); box-shadow: 0 0 0 3px #f7c948; }
.ht-hand .pc-card.is-received::after {
  content: 'new';
  position: absolute;
  bottom: 4%;
  right: 6%;
  font-size: 0.45em;
  color: #2f6f4e;
}
.ht-hand .pc-card:focus-visible { z-index: 1; }
.ht-side { grid-area: side; }
.ht-side .bgs-panel > summary { font-weight: 600; padding: 4px 0; }
.ht-scores { width: 100%; border-collapse: collapse; }
.ht-scores th, .ht-scores td { padding: 4px 6px; text-align: left; border-bottom: 1px solid rgb(255 255 255 / 15%); }
.ht-scores td + td, .ht-scores th + th { text-align: right; }
.ht-scores tr.is-winner td { color: #f7c948; font-weight: 700; }
.ht-note { font-size: 0.85em; color: #cfe3d6; }
@media (max-width: 899px) {
  .ht {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'head' 'felt' 'hand' 'side';
    grid-template-rows: auto max-content max-content auto;
  }
  .ht-felt { grid-template-columns: minmax(56px, 1fr) minmax(150px, 2fr) minmax(56px, 1fr); }
}
@media (prefers-reduced-motion: reduce) { .ht { --duration: 0ms; } }
`;
