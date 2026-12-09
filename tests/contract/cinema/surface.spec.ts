// One app-level tool set, the same on every page (Chrome's best practices: static registration). Only state changes
// it: the role (a guest gets the read-only tools only) and the refund form on /bookings.
import { LIVE_SHOW, expect, signInAs, test, toolNames, toolsReady } from './fixtures';

/** Chrome's recommendations (packages/webmcp-kit/src/budgets.ts). */
const BUDGETS = { name: 30, description: 500, paramDescription: 150 };

const CUSTOMER_TOOLS = ['cancel_booking', 'find_seats', 'find_showtimes', 'get_film', 'hold_seats', 'list_bookings'];
const GUEST_TOOLS = ['find_seats', 'find_showtimes', 'get_film', 'list_bookings'];
const SIGNED_IN = {
  '/': CUSTOMER_TOOLS,
  [`/shows/${LIVE_SHOW}`]: CUSTOMER_TOOLS,
  '/bookings': [...CUSTOMER_TOOLS, 'request_refund'].sort(),
  '/films/space-drama': CUSTOMER_TOOLS,
};
const GUEST = {
  '/': GUEST_TOOLS,
  [`/shows/${LIVE_SHOW}`]: GUEST_TOOLS,
  '/bookings': GUEST_TOOLS,
  '/films/space-drama': GUEST_TOOLS,
};

/** Counts toolchange events and records the tool list each one leaves behind. */
async function watchToolChanges(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __changes: string[] };
    w.__changes = [];
    const mc = (document as unknown as { modelContext?: EventTarget & { getTools(): Promise<{ name: string }[]> } }).modelContext;
    mc?.addEventListener('toolchange', async () => {
      w.__changes.push((await mc.getTools()).map((t) => t.name).sort().join(','));
    });
  });
  return () => page.evaluate(() => (window as unknown as { __changes: string[] }).__changes);
}

test('signed in: the same tools on every page; /bookings adds its refund form', async ({ page }) => {
  for (const [path, names] of Object.entries(SIGNED_IN)) {
    await page.goto(path);
    expect(await toolNames(page), path).toEqual(names);
  }
});

test('guest: read-only tools only, and the server refuses writes too', async ({ page, context, baseURL }) => {
  await signInAs(context, baseURL!, 'guest');
  for (const [path, names] of Object.entries(GUEST)) {
    await page.goto(path);
    expect(await toolNames(page), path).toEqual(names);
  }
  for (const [url, body] of [
    ['/api/holds', { show: LIVE_SHOW, seats: ['F9', 'F10'] }],
    ['/api/bookings/B-2002/cancel', {}],
    ['/api/refunds', { booking: 'B-2003', reason: "Can't make it" }],
  ] as const) {
    const response = await page.request.post(url, { data: body });
    expect(response.status(), url).toBe(403);
    expect((await response.json()).error.message).toBe('Guests can browse but not hold, cancel or refund. Sign in first.');
  }
});

test('every page registers the same definitions: nothing page-specific in them', async ({ page }) => {
  const definitions = async (path: string) => {
    await page.goto(path);
    await toolsReady(page);
    return JSON.stringify((await page.webmcp.tools()).filter((t) => t.name !== 'request_refund'));
  };
  const home = await definitions('/');
  for (const path of [`/shows/${LIVE_SHOW}`, '/shows/S-1058', '/bookings', '/films/space-drama']) expect(await definitions(path), path).toBe(home);
});

test('switching to guest in the header unregisters hold_seats and cancel_booking, as one change', async ({ page }) => {
  const changes = await watchToolChanges(page);
  await page.goto(`/shows/${LIVE_SHOW}`);
  await toolsReady(page);
  expect(await toolNames(page)).toEqual(CUSTOMER_TOOLS);
  const before = (await changes()).length;
  await page.getByTestId('role-switch').getByRole('button', { name: 'Sign out' }).click();
  await expect.poll(() => toolNames(page)).toEqual(GUEST_TOOLS);
  await page.getByTestId('role-switch').getByRole('button', { name: 'Sign in' }).click();
  await expect.poll(() => toolNames(page)).toEqual(CUSTOMER_TOOLS);
  // Each role change swaps only the write tools, in one batch: every list an observer saw is a whole set; the
  // read-only tools never left
  await expect.poll(async () => (await changes()).slice(before).at(-1)).toBe(CUSTOMER_TOOLS.join(','));
  for (const seen of (await changes()).slice(before)) expect([GUEST_TOOLS.join(','), CUSTOMER_TOOLS.join(',')], seen).toContain(seen);
});

test('a full page load shows the whole surface at once, the refund form included', async ({ page }) => {
  const changes = await watchToolChanges(page);
  await page.goto('/bookings');
  await toolsReady(page);
  await expect.poll(() => toolNames(page)).toEqual(SIGNED_IN['/bookings']);
  await page.waitForTimeout(300);
  for (const seen of await changes()) expect(seen, 'a half surface was visible').toBe(SIGNED_IN['/bookings'].join(','));
});

test('annotations and Chrome\'s size budgets', async ({ page }) => {
  const seen = new Map<string, any>();
  for (const path of Object.keys(SIGNED_IN)) {
    await page.goto(path);
    for (const t of await page.webmcp.tools()) seen.set(t.name, t);
  }
  for (const name of ['find_showtimes', 'find_seats', 'list_bookings', 'get_film']) expect(seen.get(name).annotations?.readOnly, name).toBe(true);
  expect(seen.get('get_film').annotations?.untrustedContent).toBe(true);
  expect(seen.get('cancel_booking').annotations?.consequential).toBe(true);
  expect(seen.get('hold_seats').annotations?.readOnly ?? false).toBe(false);
  // A hold is a proposal the customer confirms, not a consequential change
  expect(seen.get('hold_seats').annotations?.consequential ?? false).toBe(false);
  const refund = seen.get('request_refund');
  const refundSchema = typeof refund.inputSchema === 'string' ? JSON.parse(refund.inputSchema) : refund.inputSchema;
  expect(refundSchema.required?.slice().sort()).toEqual(['booking', 'reason']);
  expect(refundSchema.properties.reason.enum).toEqual(["Can't make it", 'Seat problem', 'Other']);
  // The placeholder options ("Choose a booking") are not values an agent can pick
  expect(refundSchema.properties.reason.enum).not.toContain('');
  expect([...refundSchema.properties.booking.enum].sort()).toEqual(['B-1998', 'B-2001', 'B-2002', 'B-2003', 'B-2004']);
  for (const [name, t] of seen) {
    expect(name.length, name).toBeLessThanOrEqual(BUDGETS.name);
    expect((t.description ?? '').length, name).toBeLessThanOrEqual(BUDGETS.description);
    const schema = typeof t.inputSchema === 'string' ? JSON.parse(t.inputSchema) : t.inputSchema;
    for (const [param, def] of Object.entries<any>(schema?.properties ?? {})) {
      expect(param.length, `${name}.${param}`).toBeLessThanOrEqual(BUDGETS.name);
      expect((def.description ?? '').length, `${name}.${param}`).toBeLessThanOrEqual(BUDGETS.paramDescription);
    }
  }
});

test('the audit log turns page tools off with Permissions-Policy: tools=()', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const response = await page.goto('/audit');
  expect(response?.headers()['permissions-policy']).toBe('tools=()');
  await expect(page.webmcp.tools()).rejects.toThrow(/disallowed by permissions policy/);
  await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
  // The app sees the policy and doesn't try to register (no rejected registrations, no rollback errors)
  await page.waitForTimeout(300);
  expect(errors).toEqual([]);
});

test('the header link to the audit log loads it afresh, so its policy applies', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Audit log' }).click();
  await page.waitForURL((u) => u.pathname === '/audit');
  await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
  await expect(page.webmcp.tools()).rejects.toThrow(/disallowed by permissions policy/);
});

test('leaving the audit log is a full page load too: the next page has its tools', async ({ page }) => {
  await page.goto('/audit');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Showtimes' }).click();
  await page.waitForURL((u) => u.pathname === '/');
  await toolsReady(page);
  expect(await toolNames(page)).toEqual(SIGNED_IN['/']);
});

test('a client-side route change keeps the tools: / to a show page, no toolchange', async ({ page }) => {
  const changes = await watchToolChanges(page);
  await page.goto('/?day=2026-12-11');
  await toolsReady(page);
  await page.waitForTimeout(300);
  await page.evaluate(() => ((window as unknown as { sameDocument: boolean }).sameDocument = true));
  const before = (await changes()).length;
  await page.locator(`a[href="/shows/${LIVE_SHOW}"]`).first().click();
  await page.waitForURL((u) => u.pathname === `/shows/${LIVE_SHOW}`);
  await expect(page.getByTestId('seat-map')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await toolNames(page)).toEqual(SIGNED_IN[`/shows/${LIVE_SHOW}`]);
  expect(await changes(), 'the tool list changed on a route change').toHaveLength(before);
  // Still the same document: a client-side navigation, not a page load
  expect(await page.evaluate(() => (window as unknown as { sameDocument?: boolean }).sameDocument)).toBe(true);
});

test('a write without the session cookie is a guest, and a POST must be JSON', async ({ playwright, baseURL }) => {
  const anonymous = await playwright.request.newContext({ baseURL });
  const noCookie = await anonymous.post('/api/bookings/B-2002/cancel', { data: {} });
  expect(noCookie.status()).toBe(403);
  const asForm = await anonymous.post('/api/holds', {
    headers: { 'content-type': 'text/plain', cookie: 'cinema_session=demo-customer' },
    data: JSON.stringify({ show: LIVE_SHOW, seats: ['F9', 'F10'] }),
  });
  expect(asForm.status()).toBe(415);
  const releaseAsForm = await anonymous.post('/api/holds/H-1/release', { headers: { cookie: 'cinema_session=demo-customer' }, form: {} });
  expect(releaseAsForm.status()).toBe(415);
  await anonymous.dispose();
});

test("a write from another origin's page is refused, even with the session cookie and JSON", async ({ playwright, baseURL }) => {
  const other = await playwright.request.newContext({ baseURL });
  const headers = { origin: 'http://localhost:3001', cookie: 'cinema_session=demo-customer' };
  for (const url of ['/api/holds', '/api/holds/H-1/release', '/api/audit', '/api/dev/reset']) {
    const response = await other.post(url, { headers, data: {} });
    expect(response.status(), url).toBe(403);
    expect((await response.json()).error.code, url).toBe('cross_site');
  }
  await other.dispose();
});

test('the app opened as 127.0.0.1 may still write: the origin check uses the Host the browser used', async ({ playwright, baseURL }) => {
  const ip = baseURL!.replace('localhost', '127.0.0.1');
  const context = await playwright.request.newContext({ baseURL: ip });
  const response = await context.post('/api/holds', {
    headers: { origin: ip, cookie: 'cinema_session=demo-customer' },
    data: { show: LIVE_SHOW, seats: ['F9', 'F10'] },
  });
  expect(response.status()).toBe(200);
  const foreign = await context.post('/api/holds', { headers: { origin: baseURL!, cookie: 'cinema_session=demo-customer' }, data: { show: LIVE_SHOW, seats: ['F11'] } });
  expect(foreign.status()).toBe(403);
  await context.dispose();
});
