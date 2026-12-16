import {defineConfig, devices} from '@playwright/test';
import {ADMIN_SESSION} from './test/playwright/helpers';
import {buildE2eExtensions} from './test/playwright/fixtures/extensions/build';

// The e2e extension is TypeScript, like a real one: type-check and transpile it before the server loads it.
// Only in the runner: the workers load this config too.
if (!process.env.TEST_WORKER_INDEX) {
  buildE2eExtensions();
}

// E2E_PORT: run several e2e servers side by side (e.g.: one per git worktree)
const port = Number(process.env['E2E_PORT'] ?? 8080);

/**
 * E2E tests. They need a frontend build in dist (e.g.: npm run build).
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './test/playwright',
  fullyParallel: true,
  // Fail the build on CI if you accidentally left test.only in the source code.
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: [
    ['list'],
    ['html', {open: 'never'}],
    // on CI: annotations of the failures, and results.json for the job summary (see ci.yml)
    ...(process.env.CI ? [['github'], ['json', {outputFile: 'test-results/results.json'}]] as const : []),
  ],
  use: {
    baseURL: 'http://localhost:' + port,
    // Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer
    trace: 'on-first-retry',
    // logged in as admin, see global-setup.ts
    storageState: ADMIN_SESSION,
  },

  globalSetup: './test/playwright/global-setup.ts',
  projects: [
    {name: 'chromium', use: {...devices['Desktop Chrome']}, testIgnore: /admin-config\.spec\.ts/},
    // the journeys that work differently on a phone (touch, small screen), with real touch events (#1316)
    {name: 'mobile', use: {...devices['Pixel 7']}, testMatch: /(lightbox|navigation)\.spec\.ts/},
    // the "... should look right" sanity test of every screen (tagged @sanity) on a phone too (#1316)
    {name: 'mobile-sanity', use: {...devices['Pixel 7']}, testIgnore: /admin-config\.spec\.ts/, grep: /@sanity/},
    // tests that change the server config or run jobs: after all the others, so they don't change the server under them (#1315)
    {name: 'admin-config', use: {...devices['Desktop Chrome']}, testMatch: /admin-config\.spec\.ts/, dependencies: ['chromium', 'mobile', 'mobile-sanity']},
  ],

  // Starts the e2e server with an empty DB (test/e2e is reset) on the test/playwright/media folder,
  // with the e2e extension of test/playwright/fixtures/extensions.
  webServer: {
    command: (process.env.DOCS_SCREENSHOTS ? 'npm run start-docs-e2e-server -- ' : 'npm run e2e-server -- --Media-folder=test/playwright/media --Extensions-folder=test/playwright/fixtures/extensions ') +
      '--Server-port=' + port,
    url: 'http://localhost:' + port,
    reuseExistingServer: !process.env.CI,
  },
});
