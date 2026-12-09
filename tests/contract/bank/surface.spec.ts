// Tool surface per route: exact names, annotations, required fields and budgets.
import { expect, test, toolNames, toolsReady } from './fixtures';

const ROUTES: Record<string, string[]> = {
  '/accounts': ['draft_transfer', 'get_accounts', 'list_payees'],
  '/transactions': ['get_spending_summary', 'search_transactions'],
  '/cards': ['freeze_card', 'report_lost_card', 'unfreeze_card'],
  '/statements': ['get_statement'],
  '/payees': [],
  '/transfers/new': [],
};

const READ_ONLY = ['get_accounts', 'list_payees', 'search_transactions', 'get_spending_summary', 'get_statement', 'get_transfer_status'];
const CONSEQUENTIAL = ['draft_transfer', 'freeze_card', 'unfreeze_card'];

for (const [route, expected] of Object.entries(ROUTES)) {
  test(`${route} exposes exactly ${expected.join(', ') || 'no tools'}`, async ({ page }) => {
    await page.goto(route);
    expect(await toolNames(page)).toEqual(expected);
  });
}

test('/transfers/[plan_id] exposes exactly get_transfer_status', async ({ page }) => {
  await page.goto('/accounts');
  const draft = await page.request.post('/api/transfers', { data: { to: 'Landlord', amount: 1000 } });
  const { plan_id } = await draft.json();
  await page.goto(`/transfers/${plan_id}`);
  expect(await toolNames(page)).toEqual(['get_transfer_status']);
});

test('annotations: read-only, consequential and untrusted content', async ({ page }) => {
  const seen = new Map<string, { readOnly?: boolean; consequential?: boolean; untrustedContent?: boolean } | undefined>();
  for (const route of ['/accounts', '/transactions', '/cards', '/statements']) {
    await page.goto(route);
    for (const tool of await page.webmcp.tools()) seen.set(tool.name, tool.annotations);
  }
  for (const name of READ_ONLY.filter((n) => seen.has(n))) {
    expect(seen.get(name)?.readOnly, `${name} readOnly`).toBe(true);
    expect(seen.get(name)?.consequential ?? false, `${name} consequential`).toBe(false);
  }
  for (const name of CONSEQUENTIAL) {
    expect(seen.get(name)?.consequential, `${name} consequential`).toBe(true);
    expect(seen.get(name)?.readOnly ?? false, `${name} readOnly`).toBe(false);
  }
  // Merchant names are third-party text
  expect(seen.get('search_transactions')?.untrustedContent).toBe(true);
});

test('required fields and enums', async ({ page }) => {
  await page.goto('/accounts');
  const accounts = Object.fromEntries((await page.webmcp.tools()).map((t) => [t.name, t.inputSchema as any]));
  expect([...accounts.draft_transfer.required].sort()).toEqual(['amount', 'to']);
  expect(Object.keys(accounts.draft_transfer.properties).sort()).toEqual(['amount', 'currency', 'from', 'reference', 'to']);
  expect(accounts.draft_transfer.properties.currency.enum).toEqual(['HUF', 'EUR']);

  await page.goto('/transactions');
  const tx = Object.fromEntries((await page.webmcp.tools()).map((t) => [t.name, t.inputSchema as any]));
  expect(tx.search_transactions.required ?? []).toEqual([]);
  expect(tx.search_transactions.properties.sort.enum).toEqual(['newest', 'largest']);
  expect(tx.get_spending_summary.properties.group_by.enum).toEqual(['category', 'month']);

  await page.goto('/cards');
  const cards = Object.fromEntries((await page.webmcp.tools()).map((t) => [t.name, t.inputSchema as any]));
  expect(cards.freeze_card.required).toEqual(['card']);
  expect(cards.report_lost_card.required).toContain('card_id');
  expect(cards.report_lost_card.properties.card_id.enum).toEqual(expect.arrayContaining(['card_debit', 'card_credit']));
  expect(cards.report_lost_card.properties.reason.enum).toEqual(['lost', 'stolen']);
  expect(cards.report_lost_card.properties.reason.description).toBe('Why it is blocked');

  await page.goto('/statements');
  const statements = Object.fromEntries((await page.webmcp.tools()).map((t) => [t.name, t.inputSchema as any]));
  expect(statements.get_statement.required).toEqual(['month']);
});

test('budgets and naming: verb_noun ≤ 30, description ≤ 500, param description ≤ 150', async ({ page }) => {
  for (const route of ['/accounts', '/transactions', '/cards', '/statements']) {
    await page.goto(route);
    for (const tool of await page.webmcp.tools()) {
      expect(tool.name, route).toMatch(/^[a-z]+(_[a-z]+)+$/);
      expect(tool.name.length, tool.name).toBeLessThanOrEqual(30);
      expect(tool.description.length, `${tool.name} description`).toBeLessThanOrEqual(500);
      for (const [key, prop] of Object.entries(((tool.inputSchema as any)?.properties ?? {}) as Record<string, { description?: string }>)) {
        expect(prop.description?.length ?? 0, `${tool.name}.${key} description`).toBeLessThanOrEqual(150);
      }
    }
  }
});

test('no tool can move money: nothing confirms, sends or executes a transfer', async ({ page }) => {
  const all: string[] = [];
  for (const route of Object.keys(ROUTES)) {
    await page.goto(route);
    all.push(...(await toolNames(page)));
  }
  expect(all.filter((n) => /(^|_)(confirm|send|execute|pay|approve)(_|$)/.test(n))).toEqual([]);
});

test('tools follow the route: navigating unregisters the old ones', async ({ page }) => {
  await page.goto('/accounts');
  expect(await toolNames(page)).toEqual(['draft_transfer', 'get_accounts', 'list_payees']);
  await page.getByRole('link', { name: 'Loans' }).click(); // client-side navigation, no reload
  await expect(page).toHaveURL(/\/loans\/apply$/);
  await expect.poll(() => toolNames(page)).toEqual(['calculate_installment', 'check_eligibility', 'compare_loan_offers', 'list_missing_documents', 'loan_details']);
  await page.getByRole('link', { name: 'Overview' }).click();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect.poll(() => toolNames(page)).toEqual(ROUTES['/accounts']);
  await toolsReady(page);
});

test('the navigation has two items: Overview and Loans', async ({ page }) => {
  await page.goto('/accounts');
  await expect(page.locator('aside nav a')).toHaveText(['Overview', 'Loans']);
});

test('tool calls that re-render the page keep its tools registered once (tools arrays stay stable)', async ({ page }) => {
  // useWebMCPTools re-registers when its tools array changes: count registerTool calls per tool name.
  await page.addInitScript(() => {
    const w = window as unknown as { __registered: Record<string, number> };
    const modelContext = (document as unknown as { modelContext: { registerTool: (t: { name: string }, o: unknown) => unknown } }).modelContext;
    const register = modelContext.registerTool.bind(modelContext);
    w.__registered = {};
    modelContext.registerTool = (tool, options) => {
      w.__registered[tool.name] = (w.__registered[tool.name] ?? 0) + 1;
      return register(tool, options);
    };
  });
  const registered = () => page.evaluate(() => (window as unknown as { __registered: Record<string, number> }).__registered);
  const calls: [string, string, Record<string, unknown>, () => Promise<void>][] = [
    // a toast and router.refresh()
    ['/cards', 'freeze_card', { card: '4821' }, () => expect(page.getByTestId('card-4821')).toContainText('Frozen')],
    // router.replace() with new search params
    ['/transactions', 'search_transactions', { query: 'restaurants', period: 'last month' }, () => expect(page).toHaveURL(/query=restaurants/)],
    // setState: the calculator shows the result
    ['/loans/apply', 'calculate_installment', { amount: '3 million', term_months: '4 years', product: 'car' }, () =>
      expect(page.getByTestId('calculator')).toHaveAttribute('data-source', 'assistant')],
  ];
  for (const [route, tool, input, rendered] of calls) {
    await page.goto(route);
    await toolsReady(page);
    await page.webmcp.callTool(tool, input);
    await rendered();
    await page.waitForTimeout(300); // effects of the re-render have run
    await toolsReady(page);
    const counts = await registered();
    expect(Object.keys(counts), route).toContain(tool);
    expect(Object.entries(counts).filter(([, n]) => n !== 1), route).toEqual([]);
  }
});
