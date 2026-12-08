import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.CINEMA_PORT ?? 3210);

/**
 * Contract tests for the cinema app's WebMCP tools (Demo 1 and the mini demos). The bank app and the old dispatch
 * board have their own configs (playwright.bank.config.ts, playwright.dispatch.config.ts). A dedicated project
 * launches Chromium with --enable-features=WebMCP. Tests share one SQLite file, so they run serially and reset the
 * seed before each test.
 */
export default defineConfig({
  testDir: './cinema',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'webmcp',
      use: { browserName: 'chromium', launchOptions: { args: ['--enable-features=WebMCP'] } },
    },
  ],
  webServer: {
    command: 'pnpm --filter cinema build:test && pnpm --filter cinema start:test',
    cwd: '../..',
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
