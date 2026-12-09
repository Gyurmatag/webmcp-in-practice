import { defineConfig } from '@playwright/test';

const BANK_PORT = Number(process.env.BANK_PORT ?? 3100);
const CINEMA_PORT = Number(process.env.CINEMA_PORT ?? 3210);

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
    browserName: 'chromium',
    launchOptions: { args: ['--enable-features=WebMCP'] },
  },
  projects: [
    { name: 'bank', testMatch: 'bank.shot.ts', use: { baseURL: `http://localhost:${BANK_PORT}` } },
    { name: 'cinema', testMatch: 'cinema.shot.ts', use: { baseURL: `http://localhost:${CINEMA_PORT}` } },
  ],
  webServer: [
    {
      command: 'pnpm --filter bank build:test && pnpm --filter bank start:test',
      cwd: '../..',
      url: `http://localhost:${BANK_PORT}/accounts`,
      reuseExistingServer: true,
      timeout: 240_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: 'pnpm --filter cinema build:test && pnpm --filter cinema start:test',
      cwd: '../..',
      url: `http://localhost:${CINEMA_PORT}/`,
      reuseExistingServer: true,
      timeout: 240_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
