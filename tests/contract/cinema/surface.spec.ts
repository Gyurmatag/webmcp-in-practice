// Mini demo 3: the tools follow the page and the role. A guest gets the read-only tools only.
import { LIVE_SHOW, expect, signInAs, test, toolNames, toolsReady } from './fixtures';

/** Chrome's recommendations (packages/webmcp-kit/src/budgets.ts). */
const BUDGETS = { name: 30, description: 500, paramDescription: 150 };

const SIGNED_IN = {
  '/': ['find_seats', 'find_showtimes', 'list_bookings'],
  [`/shows/${LIVE_SHOW}`]: ['find_seats', 'get_film', 'hold_seats'],
  '/bookings': ['cancel_booking', 'list_bookings', 'request_refund'],
  '/films/space-drama': ['get_film'],
};
const GUEST = {
  '/': ['find_seats', 'find_showtimes', 'list_bookings'],
  [`/shows/${LIVE_SHOW}`]: ['find_seats', 'get_film'],
  '/bookings': ['list_bookings'],
};

test('signed in: each page registers its own tools', async ({ page }) => {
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

test('switching to guest in the header unregisters hold_seats', async ({ page }) => {
  await page.goto(`/shows/${LIVE_SHOW}`);
  expect(await toolNames(page)).toContain('hold_seats');
  await page.getByTestId('role-switch').getByRole('button', { name: 'Sign out' }).click();
  await expect.poll(() => toolNames(page)).toEqual(['find_seats', 'get_film']);
  await page.getByTestId('role-switch').getByRole('button', { name: 'Sign in' }).click();
  await expect.poll(() => toolNames(page)).toEqual(['find_seats', 'get_film', 'hold_seats']);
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
  const response = await page.goto('/audit');
  expect(response?.headers()['permissions-policy']).toBe('tools=()');
  await expect(page.webmcp.tools()).rejects.toThrow(/disallowed by permissions policy/);
  await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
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

test('a client-side route change swaps the tools: / to a show page', async ({ page }) => {
  await page.goto('/?day=2026-12-11');
  await page.evaluate(() => ((window as unknown as { sameDocument: boolean }).sameDocument = true));
  await page.locator(`a[href="/shows/${LIVE_SHOW}"]`).first().click();
  await page.waitForURL((u) => u.pathname === `/shows/${LIVE_SHOW}`);
  await expect.poll(() => toolNames(page)).toEqual(SIGNED_IN[`/shows/${LIVE_SHOW}`]);
  // Still the same document: the old route's tools were unregistered by their AbortSignal, not by a page load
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
