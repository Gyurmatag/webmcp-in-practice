import { defineConfig } from '@playwright/test';

const DISPATCH_PORT = Number(process.env.DISPATCH_PORT ?? 3200);
const BANK_PORT = Number(process.env.BANK_PORT ?? 3100);

/**
 * Review screenshots of both demo apps (not a test suite): `pnpm screens` writes 1440×900 PNGs at device scale 2
 * into .cowork/screens/. Same servers and seed as the contract tests, so the pictures are reproducible.
 */
export default defineConfig({
  testDir: './screens',
  testMatch: '**/*.shot.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    // Day-month order, like the app's own dates ("Thu 10 Dec"), so native date inputs read 10/12/2026
    locale: 'en-GB',
    browserName: 'chromium',
    launchOptions: { args: ['--enable-features=WebMCP'] },
  },
  projects: [
    { name: 'dispatch', testMatch: 'dispatch.shot.ts', use: { baseURL: `http://localhost:${DISPATCH_PORT}` } },
    { name: 'bank', testMatch: 'bank.shot.ts', use: { baseURL: `http://localhost:${BANK_PORT}` } },
  ],
  webServer: [
    {
      command: 'pnpm --filter dispatch build && pnpm --filter dispatch start:test',
      cwd: '../..',
      url: `http://localhost:${DISPATCH_PORT}/board`,
      reuseExistingServer: true,
      timeout: 240_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: 'pnpm --filter bank build && pnpm --filter bank start:test',
      cwd: '../..',
      url: `http://localhost:${BANK_PORT}/accounts`,
      reuseExistingServer: true,
      timeout: 240_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
