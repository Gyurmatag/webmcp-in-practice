import { type BrowserContext, type Page, test as base, expect } from '@playwright/test';

export interface CinemaState {
  bookings: { id: string; show_id: string; seats: string; total: number; status: 'confirmed' | 'cancelled'; created_by: string; cancel_reason: string | null }[];
  holds: { id: string; show_id: string; seats: string; total: number; hash: string; status: 'open' | 'superseded' | 'confirmed' | 'released'; created_by: string; booking_id: string | null }[];
  refunds: { id: string; booking_id: string; reason: string; note: string | null; status: string; created_by: string }[];
  tickets: { show_id: string; seat: string; booking_id: string }[];
  audit: { actor: string; source: string; action: string; ref: string | null; ok: number; detail: string | null }[];
}

/** Space drama, Friday 11 Dec at 20:00: the live demo 1 show. */
export const LIVE_SHOW = 'S-1062';

/** Wait until the page hydrated and every pending registerTool() settled. */
export async function toolsReady(page: Page) {
  await page.waitForFunction(() => {
    const d = document.documentElement.dataset;
    return d.webmcpHydrated === '1' && d.webmcpPending === '0';
  });
}

export async function toolNames(page: Page) {
  return (await page.webmcp.tools()).map((t) => t.name).sort();
}

/** The text of an MCP-style result (errors), or the JSON of a plain result. */
export function text(result: unknown): string {
  if (typeof result === 'string') return result;
  const content = (result as { content?: { text?: string }[] })?.content;
  return content?.[0]?.text ?? JSON.stringify(result);
}

export const parse = (result: unknown) => (typeof result === 'string' ? JSON.parse(result) : result) as any;

/** Mirrors apps/cinema/src/domain/session.ts. */
export const SESSION_COOKIE = 'cinema_session';
export async function signInAs(context: BrowserContext, baseURL: string, role: 'customer' | 'guest') {
  await context.addCookies([{ name: SESSION_COOKIE, value: `demo-${role}`, url: baseURL }]);
}

export const test = base.extend<{ resetDb: void; state: () => Promise<CinemaState> }>({
  // Every test starts from the deterministic seed, in a fresh browser context.
  resetDb: [
    async ({ request }, use) => {
      const response = await request.post('/api/dev/reset');
      expect(response.ok(), 'POST /api/dev/reset (is CINEMA_DEV_ENDPOINTS=1 set?)').toBe(true);
      await use();
    },
    { auto: true },
  ],
  state: async ({ request }, use) => {
    await use(async () => (await request.get('/api/dev/state')).json());
  },
  // page.goto resolves on "load"; tools register a moment later, after hydration.
  page: async ({ page }, use) => {
    const goto = page.goto.bind(page);
    page.goto = async (url, options) => {
      const response = await goto(url, options);
      await toolsReady(page);
      return response;
    };
    await use(page);
  },
});

export { expect };
