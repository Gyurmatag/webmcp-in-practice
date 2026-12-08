import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.BANK_PORT ?? 3100);

/**
 * Contract tests for the bank app's WebMCP tools (Demo 2). Run with `pnpm test:contract:bank`. A dedicated project launches Chromium with
 * --enable-features=WebMCP, so flag changes cannot break other suites.
 * Tests share one SQLite file, so they run serially and reset the seed before each test.
 */
export default defineConfig({
  testDir: './bank',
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
    acceptDownloads: true,
  },
  projects: [
    {
      name: 'webmcp',
      use: { browserName: 'chromium', launchOptions: { args: ['--enable-features=WebMCP'] } },
    },
  ],
  webServer: {
    command: 'pnpm --filter bank build:test && pnpm --filter bank start:test',
    cwd: '../..',
    url: `http://localhost:${PORT}/accounts`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
