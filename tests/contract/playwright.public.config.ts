import { defineConfig } from '@playwright/test';

/**
 * A short smoke run against the public demo on Cloudflare Workers (#30): pnpm --filter contract-tests test:public.
 * No local server: it reads the deployed URLs (PUBLIC_CINEMA_URL, PUBLIC_BANK_URL). Each test opens fresh browser
 * contexts, so each is a new visitor with their own data: the tests change nothing other visitors see.
 */
export default defineConfig({
  testDir: './public',
  testMatch: '**/*.spec.ts',
  workers: 2,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: { viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure' },
  projects: [
    { name: 'webmcp', grepInvert: /@stock/, use: { browserName: 'chromium', launchOptions: { args: ['--enable-features=WebMCP'] } } },
    // The installed Chrome, no flag: WebMCP comes from the shiwa.io origin-trial token (the Origin-Trial header).
    // Playwright's page.webmcp needs the flag, so these tests ask document.modelContext itself.
    { name: 'stock-chrome', grep: /@stock/, use: { browserName: 'chromium', channel: 'chrome' } },
  ],
});
