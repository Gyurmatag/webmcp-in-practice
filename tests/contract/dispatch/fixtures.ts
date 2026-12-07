import { type BrowserContext, type Page, test as base, expect } from '@playwright/test';

export interface DispatchState {
  jobs: {
    id: string;
    status: 'unassigned' | 'scheduled' | 'done' | 'cancelled';
    technician_id: string | null;
    date: string | null;
    start_hour: number | null;
    hours: number;
    skill: string;
    priority: string;
    cancel_reason: string | null;
  }[];
  proposals: {
    id: string;
    kind: 'assign' | 'reschedule';
    job_id: string;
    technician_id: string;
    date: string;
    start_hour: number;
    end_hour: number;
    hash: string;
    status: 'open' | 'applied' | 'rejected' | 'superseded';
    created_by: string;
  }[];
  absences: { technician_id: string; date: string; reason: string; created_by: string }[];
  outbox: { job_id: string; customer: string; message: string }[];
  audit: { actor: string; source: string; action: string; job_id: string | null; ok: number; detail: string | null }[];
}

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

/** Mirrors apps/dispatch/src/domain/session.ts. */
export const SESSION_COOKIE = 'dispatch_session';
export async function signInAs(context: BrowserContext, baseURL: string, role: 'dispatcher' | 'viewer') {
  await context.addCookies([{ name: SESSION_COOKIE, value: `demo-${role}`, url: baseURL }]);
}

export const test = base.extend<{ resetDb: void; state: () => Promise<DispatchState> }>({
  // Every test starts from the deterministic seed, in a fresh browser context.
  resetDb: [
    async ({ request }, use) => {
      const response = await request.post('/api/dev/reset');
      expect(response.ok(), 'POST /api/dev/reset (is DISPATCH_DEV_ENDPOINTS=1 set?)').toBe(true);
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
