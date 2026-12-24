import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

const browserTests = '*/client/*/test/browser/**/*.test.ts';

// The tests of a client run in a real browser, without a window.
const browser = () => ({
  enabled: true,
  headless: true,
  screenshotFailures: false,
  provider: playwright({
    // Software drawing, so that WebGL works without a graphics card, as on a server.
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  }),
  viewport: { width: 1280, height: 720 },
  instances: [{ browser: 'chromium' as const }],
});
// Found early, so that the page does not reload during the first run.
const optimizeDeps = { entries: ['*/client/*/src/**/*.ts'] };

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          include: ['*/core/test/**/*.test.ts', '*/client/*/test/**/*.test.ts'],
          exclude: [browserTests, '**/node_modules/**'],
          // The generated matches of `checkGame` run beside the browser tests, so they get more time
          // than the default on a busy machine.
          testTimeout: 30_000,
        },
      },
      {
        optimizeDeps,
        test: {
          name: 'browser',
          include: [browserTests],
          // All clients draw with software WebGL at the same time. The checks of the protocol start
          // and stop Pixi several times, and take about 10 s on a calm machine (#258).
          testTimeout: 30_000,
          browser: browser(),
        },
      },
      {
        // Every client of every game once more. It runs after the others, because all of them draw
        // without a graphics card, and a long match with the mouse would run out of time.
        optimizeDeps,
        test: {
          name: 'spectators',
          include: ['tooling/test/browser/**/*.test.ts'],
          sequence: { groupOrder: 1 },
          browser: browser(),
        },
      },
    ],
  },
});
