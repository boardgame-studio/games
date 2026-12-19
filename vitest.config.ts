import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

const browserTests = '*/client/*/test/browser/**/*.test.ts';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          include: ['*/core/test/**/*.test.ts', '*/client/*/test/**/*.test.ts'],
          exclude: [browserTests, '**/node_modules/**'],
        },
      },
      {
        // Found early, so that the page does not reload during the first run.
        optimizeDeps: { entries: ['*/client/*/src/**/*.ts'] },
        test: {
          name: 'browser',
          include: [browserTests],
          // The tests of a client run in a real browser, without a window.
          browser: {
            enabled: true,
            headless: true,
            screenshotFailures: false,
            provider: playwright({
              // Software drawing, so that WebGL works without a graphics card, as on a server.
              launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
            }),
            viewport: { width: 1280, height: 720 },
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
});
