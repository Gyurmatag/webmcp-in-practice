import { type Page, test as base, expect } from '@playwright/test';

export interface DemoState {
  accounts: { id: string; name: string; currency: string; balance: number; iban: string }[];
  total_in_huf: number;
  cards: { id: string; last4: string; status: string; block_reason: string | null }[];
  plans: {
    id: string;
    status: string;
    from_account_id: string;
    payee_id: string;
    amount_minor: number;
    currency: string;
    reference: string;
    hash: string;
    created_by: string;
    transaction_id: string | null;
  }[];
  transaction_count: number;
  statement_downloads: { account_id: string; month: string }[];
  tool_audit: { tool: string; ok: number; message: string | null }[];
  loan_applications: {
    id: string;
    status: 'draft' | 'submitted';
    step: number;
    product: string | null;
    amount: number | null;
    term_months: number | null;
    personal: Record<string, string> | null;
    income: Record<string, string | number> | null;
    filled_by: Record<string, 'assistant' | 'customer'>;
    documents: { doc_type: string; file_name: string }[];
    submitted_at: string | null;
  }[];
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

/** The text of a tool result: plain strings, or the first text block of an MCP-style result. */
export function text(result: unknown): string {
  if (typeof result === 'string') return result;
  const content = (result as { content?: { text?: string }[] })?.content;
  return content?.[0]?.text ?? JSON.stringify(result);
}

export function json<T = Record<string, any>>(result: unknown): T {
  return JSON.parse(text(result)) as T;
}

export const test = base.extend<{ resetDb: void; state: () => Promise<DemoState> }>({
  // Every test starts from the deterministic seed, in a fresh browser context.
  resetDb: [
    async ({ request }, use) => {
      const response = await request.post('/api/dev/reset');
      expect(response.ok(), 'POST /api/dev/reset (is BANK_DEV_ENDPOINTS=1 set?)').toBe(true);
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
