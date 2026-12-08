import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.DISPATCH_PORT ?? 3200);

/**
 * Contract tests for the old dispatch board (Demo 1 until 8 Dec; cinema replaced it). The bank app has its own config,
 * playwright.bank.config.ts. A dedicated project launches Chromium with --enable-features=WebMCP.
 * Tests share one SQLite file, so they run serially and reset the seed before each test.
 */
export default defineConfig({
  testDir: './dispatch',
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
    command: 'pnpm --filter dispatch build && pnpm --filter dispatch start:test',
    cwd: '../..',
    url: `http://localhost:${PORT}/board`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
