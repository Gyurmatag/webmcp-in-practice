// The public demo (#30): HTTPS, noindex, the made-up-data notice, WebMCP tools on the public origin, and separate
// data per visitor (two browser contexts = two visitors).
import { type Browser, type Page, expect, test } from '@playwright/test';

const CINEMA = process.env.PUBLIC_CINEMA_URL ?? 'https://webmcp-cinema.shiwa.io';
const BANK = process.env.PUBLIC_BANK_URL ?? 'https://webmcp-bank.shiwa.io';

async function toolsReady(page: Page) {
  await page.waitForFunction(() => {
    const d = document.documentElement.dataset;
    return d.webmcpHydrated === '1' && d.webmcpPending === '0';
  });
}

async function visitor(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL });
  return { context, page: await context.newPage() };
}

const parse = (result: unknown) => (typeof result === 'string' ? JSON.parse(result) : result) as any;

test('cinema: public headers, the notice, and the page tools', async ({ browser }) => {
  const { page, context } = await visitor(browser, CINEMA);
  const response = await page.goto('/');
  expect(response?.url()).toMatch(/^https:/);
  expect(response?.headers()['x-robots-tag']).toBe('noindex, nofollow');
  await expect(page.getByTestId('demo-notice')).toContainText("Please don't enter real personal data");
  expect(response?.headers()['origin-trial']).toBeTruthy();
  await toolsReady(page);
  expect((await page.webmcp.tools()).map((t) => t.name)).toContain('find_showtimes');
  expect(JSON.stringify(await page.webmcp.callTool('find_showtimes', { film: 'Space drama', when: 'Friday evening' }))).toContain('S-1062');
  await context.close();
});

test('cinema: a booking by one visitor is not in another visitor\'s data', async ({ browser }) => {
  const a = await visitor(browser, CINEMA);
  const b = await visitor(browser, CINEMA);
  await b.page.goto('/');
  await a.page.goto('/shows/S-1062');
  await toolsReady(a.page);
  const held = parse(await a.page.webmcp.callTool('hold_seats', { show: 'S-1062', seats: ['F9', 'F10'] }));
  expect(held.status).toBe('held');
  await a.page.getByTestId('confirm-hold').click(); // the customer's click books
  const ids = async (v: typeof a) => ((await (await v.context.request.get('/api/bookings')).json()).bookings as { booking: string; seats: string }[]).map((x) => `${x.booking} ${x.seats}`);
  await expect.poll(() => ids(a)).toContain('B-2005 F9–F10');
  expect(await ids(b)).not.toContain('B-2005 F9–F10');
  // B can still hold the same seats: they are free in B's copy
  const bHold = await b.context.request.post('/api/holds', { data: { show: 'S-1062', seats: ['F9', 'F10'] }, headers: { origin: CINEMA } });
  expect((await bHold.json()).status).toBe('held');
  await a.context.close();
  await b.context.close();
});

test('bank: the notice, the page tools, and separate data per visitor', async ({ browser }) => {
  const a = await visitor(browser, BANK);
  const b = await visitor(browser, BANK);
  const response = await a.page.goto('/accounts');
  expect(response?.headers()['x-robots-tag']).toBe('noindex, nofollow');
  await expect(a.page.getByTestId('demo-notice')).toContainText("Please don't enter real personal or card data");
  expect(response?.headers()['origin-trial']).toBeTruthy();
  await toolsReady(a.page);
  expect((await a.page.webmcp.tools()).map((t) => t.name)).toContain('get_accounts');
  await b.page.goto('/cards');
  await a.page.goto('/cards');
  await toolsReady(a.page);
  const frozen = parse(await a.page.webmcp.callTool('freeze_card', { card: 'debit' }));
  expect(frozen.status).toBe('frozen');
  const status = async (v: typeof a) => ((await (await v.context.request.get('/api/cards')).json()).cards as { id: string; status: string }[]).find((c) => c.id === 'card_debit')?.status;
  expect(await status(a)).toBe('frozen');
  expect(await status(b)).toBe('active');
  await a.context.close();
  await b.context.close();
});

for (const [app, base] of [
  ['cinema', CINEMA],
  ['bank', BANK],
] as const) {
  test(`${app}: without the visitor cookie the Worker answers itself; robots.txt disallows all`, async ({ playwright }) => {
    // A fresh request context per check: a context keeps the cookie a 307 sets, and these must go without one
    const fresh = () => playwright.request.newContext({ baseURL: base });
    const http = await fresh();
    const page = await http.get('/', { maxRedirects: 0 });
    expect(page.status()).toBe(307);
    expect(page.headers()['location']).toBe(`${base}/`);
    expect(page.headers()['set-cookie']).toMatch(/^__Host-demo_visitor=[0-9a-f-]{36}; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
    expect(page.headers()['x-robots-tag']).toBe('noindex, nofollow');
    const poster = await fresh();
    const post = await poster.post('/api/holds', { data: {}, maxRedirects: 0 });
    expect(post.status()).toBe(403);
    expect(post.headers()['set-cookie']).toBeUndefined();
    // The zone may prepend Cloudflare's managed robots.txt; ours is the last group
    const robots = await http.get('/robots.txt', { maxRedirects: 0 });
    expect(robots.status()).toBe(200);
    expect((await robots.text()).trimEnd()).toMatch(/User-agent: \*\nDisallow: \/$/);
    await http.dispose();
    await poster.dispose();
  });
}

for (const [app, url, tool] of [
  ['cinema', `${CINEMA}/`, 'find_showtimes'],
  ['bank', `${BANK}/accounts`, 'get_accounts'],
] as const) {
  test(`${app}: stock Chrome without the WebMCP flag gets the page tools (origin trial) @stock`, async ({ browser }) => {
    const { page, context } = await visitor(browser, url);
    await page.goto(url);
    await toolsReady(page);
    const names = await page.evaluate(async () => {
      const mc = (document as unknown as { modelContext?: { getTools(): Promise<{ name: string }[]> } }).modelContext;
      return mc ? (await mc.getTools()).map((t) => t.name) : null;
    });
    expect(names).toContain(tool);
    await context.close();
  });
}
