import { createTestMatch, getPlayerUpdates } from '@boardgame-studio/core-testkit';
import type { GameRenderer } from '@boardgame-studio/renderer-protocol';
import { startRenderer } from '@boardgame-studio/renderer-testkit';
import { SPECTATOR_ID, type GameDefinition } from '@boardgame-studio/sdk';
import { describe, expect, it, onTestFinished } from 'vitest';

type AnyGame = GameDefinition<unknown, { type: string }, { type: string }, unknown, unknown>;

declare global {
  interface ImportMeta {
    /** Vite replaces the call with one import for each file that matches. */
    glob<Module>(patterns: string | readonly string[]): Record<string, () => Promise<Module>>;
  }
}

/** A game that is added later is found by itself, with all its clients for the browser. */
const RULES = import.meta.glob<{ default: AnyGame }>('../../../*/core/src/rules/index.ts');
const CLIENTS = import.meta.glob<{ default: GameRenderer }>([
  '../../../*/client/*/src/index.ts',
  '!../../../*/client/{shared,terminal}/src/index.ts',
]);

const NAMES = { ana: 'Ana', boris: 'Boris', ceca: 'Ceca', dejan: 'Dejan' };
const IMAGE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 5 7"/>')}`;
/** Has a picture for every name. */
const ASSETS = new Proxy<Record<string, string>>(
  {},
  { get: (_target, name) => (typeof name === 'string' ? IMAGE : undefined), has: () => true },
);

/** What a spectator receives in a match between random players: its start, its middle and its end. */
function updatesOf(game: AnyGame) {
  const { min, max } = game.players;
  const players = Object.keys(NAMES).slice(0, Math.min(Math.max(min, 2), max));
  const match = createTestMatch(game, { players, seed: 'spectators' });
  const actions = () =>
    match.session.activePlayers.flatMap((id) =>
      match.session.getAvailableActions(id).map((command) => ({ id, command })),
    );
  for (let step = 0; step < 400 && match.session.status === 'active'; step++) {
    const choices = actions();
    // Not always the first one, or some games would never end.
    const choice = choices[(step * 7) % choices.length];
    if (!choice) throw new Error('Nobody can move.');
    match.send(choice.id, choice.command);
  }
  const updates = getPlayerUpdates(game, match.session.save(), SPECTATOR_ID, { names: NAMES });
  const middle = Math.floor(updates.length / 2);
  return [...updates.slice(0, 4), ...updates.slice(middle, middle + 4), ...updates.slice(-4)];
}

/** Everything that a person can read, or that a screen reader reads to them. */
function textsOf(element: HTMLElement): string[] {
  const roots: ParentNode[] = [element, ...(element.shadowRoot ? [element.shadowRoot] : [])];
  return roots.flatMap((root) => [
    ...(root === element ? [] : [root.textContent ?? '']),
    ...(root === element ? [element.innerText] : []),
    ...[...root.querySelectorAll('[aria-label], [title]')].flatMap((child) => [
      child.getAttribute('aria-label') ?? '',
      child.getAttribute('title') ?? '',
    ]),
  ]);
}

describe('someone who watches', () => {
  for (const [path, load] of Object.entries(CLIENTS)) {
    const [, name = '', client = ''] = /([^/]+)\/client\/([^/]+)\/src/.exec(path) ?? [];
    it(`sees ${name} (${client}) as nobody's opponent`, { timeout: 60_000 }, async () => {
      const [rules, renderer] = await Promise.all([
        RULES[`../../../${name}/core/src/rules/index.ts`]?.(),
        load(),
      ]);
      if (!rules) throw new Error(`There are no rules for ${name}.`);
      const harness = await startRenderer(renderer.default, {
        label: name,
        assets: ASSETS,
        animationSpeed: 1000,
        shownTimeout: 20_000,
      });
      onTestFinished(() => harness.stop());
      const wrong = new Set<string>();
      for (const update of updatesOf(rules.default)) {
        await harness.update(update);
        for (const text of textsOf(harness.element)) {
          for (const line of text.split('\n')) {
            if (/\byou(r|rs)?\b/i.test(line)) wrong.add(line.trim().slice(0, 160));
          }
        }
      }
      expect([...wrong]).toEqual([]);
      expect(harness.errors).toEqual([]);
      expect(harness.commands).toEqual([]);
    });
  }
});
