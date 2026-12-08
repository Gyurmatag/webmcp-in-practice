// Mini demo 3: the tools follow the page and the role. A guest gets the read-only tools only.
import { LIVE_SHOW, expect, signInAs, test, toolNames } from './fixtures';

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
