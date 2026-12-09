// Demo 2 (slides 33–35): the loan application on /loans/apply. Four read-only tools on every step; steps 1–3 are
// declarative forms registered only while the step is on screen, together with the page's other tools; Sign and
// submit is the customer's button alone.
import type { Page } from '@playwright/test';
import { OTHER_SESSION } from './sessions';
import { expect, test, text, toolNames, toolsReady } from './fixtures';

const IMPERATIVE = ['calculate_installment', 'check_eligibility', 'compare_loan_offers', 'list_missing_documents'];
const FORM_TOOL: Record<number, string> = { 1: 'loan_details', 2: 'personal_details', 3: 'income_details' };

const parse = (result: unknown) => (typeof result === 'string' ? JSON.parse(result) : result) as any;

/** The tools after a step change: the old form unregisters, the new one registers. */
async function expectTools(page: Page, expected: string[]) {
  await toolsReady(page);
  await expect.poll(() => toolNames(page)).toEqual([...expected].sort());
}

/** The agent fills a step form; nothing is saved until the customer clicks Next. Returns the call's result text. */
async function agentFills(page: Page, tool: string, input: Record<string, unknown>, state: () => Promise<any>) {
  const before = JSON.stringify((await state()).loan_applications);
  const call = page.webmcp.callTool(tool, input);
  const next = page.getByTestId('next');
  await expect.poll(() => next.evaluate((b) => b.matches(':tool-submit-active'))).toBe(true);
  await page.waitForTimeout(300);
  expect(JSON.stringify((await state()).loan_applications), `${tool}: nothing saved before Next`).toBe(before);
  await next.click();
  return text(await call);
}

/** Steps 1–3 by the agent, as in the live demo; leaves the wizard on step 4. */
async function agentFillsSteps1to3(page: Page, state: () => Promise<any>) {
  const r1 = await agentFills(page, 'loan_details', { amount: 3000000, term_months: 48, purpose: 'car' }, state);
  expect(r1).toContain('personal_details');
  await expectTools(page, [...IMPERATIVE, 'personal_details']);
  const r2 = await agentFills(
    page,
    'personal_details',
    { full_name: 'Demo customer', date_of_birth: '1988-04-12', address: 'Example utca 12, 1111 Budapest', phone: '+36 30 000 0000', email: 'demo.customer@example.com' },
    state,
  );
  expect(r2).toContain('income_details');
  await expectTools(page, [...IMPERATIVE, 'income_details']);
  const r3 = await agentFills(page, 'income_details', { employer: 'Employer 1207', employment_type: 'permanent', net_monthly_income: 720000, monthly_obligations: 25000 }, state);
  expect(r3).toContain('Step 4 (Documents)');
  await expectTools(page, IMPERATIVE);
}

test('step 1 exposes the four read-only tools and loan_details', async ({ page }) => {
  await page.goto('/loans/apply');
  expect(await toolNames(page)).toEqual([...IMPERATIVE, 'loan_details'].sort());
});

test('read-only annotations, no toolautosubmit, and no tool that signs or submits', async ({ page }) => {
  await page.goto('/loans/apply');
  const tools = await page.webmcp.tools();
  for (const name of IMPERATIVE) {
    const tool = tools.find((t) => t.name === name);
    expect(tool?.annotations?.readOnly, `${name} readOnly`).toBe(true);
    expect(tool?.annotations?.consequential ?? false, `${name} consequential`).toBe(false);
  }
  expect(await page.locator('form[toolautosubmit]').count()).toBe(0);
  for (const tool of tools) expect(tool.name).not.toMatch(/sign|submit/);
});

test('budgets: verb_noun names, descriptions ≤ 500, parameter descriptions ≤ 150', async ({ page }) => {
  await page.goto('/loans/apply');
  for (const tool of await page.webmcp.tools()) {
    expect(tool.name.length, tool.name).toBeLessThanOrEqual(30);
    expect(tool.description.length, tool.name).toBeLessThanOrEqual(500);
    for (const [param, schema] of Object.entries(((tool.inputSchema as any)?.properties ?? {}) as Record<string, { description?: string }>)) {
      expect(param.length).toBeLessThanOrEqual(30);
      expect((schema.description ?? '').length, `${tool.name}.${param}`).toBeLessThanOrEqual(150);
    }
  }
});

test('calculate_installment: invalid inputs return isError with a fix', async ({ page }) => {
  await page.goto('/loans/apply');
  const zero = await page.webmcp.callTool('calculate_installment', { amount: 0, term_months: 48, product: 'car' });
  expect(zero.isError).toBe(true);
  expect(text(zero)).toContain('must be greater than 0');
  const long = await page.webmcp.callTool('calculate_installment', { amount: 3000000, term_months: 200, product: 'car' });
  expect(long.isError).toBe(true);
  expect(text(long)).toContain('12 to 84 months');
  const tooBig = await page.webmcp.callTool('calculate_installment', { amount: 50000000, term_months: 48, product: 'personal' });
  expect(tooBig.isError).toBe(true);
  expect(text(tooBig)).toContain('personal loan is');
});

test('the slide 35 numbers: 3 million for a car over 4 years is under 80,000 a month', async ({ page }) => {
  await page.goto('/loans/apply');
  const quote = parse(await page.webmcp.callTool('calculate_installment', { amount: '3 million', term_months: '4 years', product: 'car' }));
  expect(quote).toMatchObject({ product: 'car', amount: 3000000, term_months: 48, nominal_rate_pct: 9.9, monthly_installment: 75944, fee: 45000, apr_pct: 11.2 });
  expect(quote.monthly_installment).toBeLessThan(80000);
  // The page's calculator shows the assistant's result
  await expect(page.getByTestId('calculator')).toHaveAttribute('data-source', 'assistant');
  await expect(page.getByText('Calculated by your assistant')).toBeVisible();
  await expect(page.getByTestId('installment')).toContainText('75,944');

  const eligible = parse(await page.webmcp.callTool('check_eligibility', { amount: 3000000, term_months: 48, product: 'car' }));
  expect(eligible.result).toBe('likely');

  const compared = parse(await page.webmcp.callTool('compare_loan_offers', { amount: 3000000, term_months: 48 }));
  expect(JSON.stringify(compared)).toContain('75944');
  expect(JSON.stringify(compared)).toContain('81829');

  // Read-only: nothing was stored
  const state = await (await page.request.get('/api/dev/state')).json();
  expect(state.loan_applications).toEqual([]);
});

test('list_missing_documents before step 1 says what to do first', async ({ page }) => {
  await page.goto('/loans/apply');
  const result = await page.webmcp.callTool('list_missing_documents', {});
  expect(result.isError).toBe(true);
  expect(text(result)).toContain('fill in step 1');
});

test('the agent fills steps 1–3, the customer clicks Next each time; tools follow the step', async ({ page, state }) => {
  await page.goto('/loans/apply');
  await agentFillsSteps1to3(page, state);

  const docs = parse(await page.webmcp.callTool('list_missing_documents', {}));
  expect(docs.missing).toEqual(['Payslips for the last 3 months', 'Vehicle purchase contract or dealer quote']);

  const s = await state();
  expect(s.loan_applications).toHaveLength(1);
  expect(s.loan_applications[0]).toMatchObject({ status: 'draft', step: 4, product: 'car', amount: 3000000, term_months: 48, filled_by: { 1: 'assistant', 2: 'assistant', 3: 'assistant' } });

  // Step 4 and step 5 (after the customer's uploads) have only the read-only tools
  await page.getByTestId('upload-payslips').setInputFiles({ name: 'payslips.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 demo') });
  await page.getByTestId('upload-vehicle_contract').setInputFiles({ name: 'dealer-quote.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 demo') });
  await page.getByTestId('to-review').click();
  await expect(page.getByTestId('review-step')).toBeVisible();
  await expectTools(page, IMPERATIVE);
  await expect(page.getByText('Filled in by your assistant')).toHaveCount(3);
  await expect(page.getByTestId('review-installment')).toContainText('75,944');
});

test("each step's surface appears at once: a page load and a step change never show a half set", async ({ page, state }) => {
  // Every list a toolchange observer sees, as sorted names (Chrome's best practices: register a state's tools together)
  await page.addInitScript(() => {
    const w = window as unknown as { __changes: string[] };
    w.__changes = [];
    const mc = (document as unknown as { modelContext?: EventTarget & { getTools(): Promise<{ name: string }[]> } }).modelContext;
    mc?.addEventListener('toolchange', async () => {
      w.__changes.push((await mc.getTools()).map((t) => t.name).sort().join(','));
    });
  });
  const changes = () => page.evaluate(() => (window as unknown as { __changes: string[] }).__changes);
  const step = (n: number) => [...IMPERATIVE, FORM_TOOL[n]!].sort().join(',');
  await page.goto('/loans/apply');
  await expectTools(page, [...IMPERATIVE, 'loan_details']);
  await page.waitForTimeout(300);
  for (const seen of await changes()) expect(seen, 'page load').toBe(step(1));
  const before = (await changes()).length;
  await agentFills(page, 'loan_details', { amount: 3000000, term_months: 48, purpose: 'car' }, state);
  await expectTools(page, [...IMPERATIVE, 'personal_details']);
  await page.waitForTimeout(300);
  for (const seen of (await changes()).slice(before)) expect([step(1), step(2)], 'step 1 → 2').toContain(seen);
});

test('no tool can submit the application', async ({ page, state }) => {
  await page.goto('/loans/apply');
  await agentFillsSteps1to3(page, state);
  await page.getByTestId('upload-payslips').setInputFiles({ name: 'payslips.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await page.getByTestId('upload-vehicle_contract').setInputFiles({ name: 'quote.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await page.getByTestId('to-review').click();
  await expect(page.getByTestId('review-step')).toBeVisible();
  // Every tool on the review step, with the arguments an agent would try
  for (const name of IMPERATIVE) {
    await page.webmcp.callTool(name, name === 'list_missing_documents' ? {} : { amount: 3000000, term_months: 48, product: 'car' });
  }
  for (const name of Object.values(FORM_TOOL)) {
    await expect(page.webmcp.callTool(name, {}), `${name} is not registered on step 5`).rejects.toThrow();
  }
  const s = await state();
  expect(s.loan_applications[0]!.status).toBe('draft');
  expect(s.loan_applications[0]!.submitted_at).toBeNull();
});

test('the customer signs and submits with the one-time code', async ({ page, state }) => {
  await page.goto('/loans/apply');
  // Step 1 by hand: the live calculator follows the form
  await page.locator('input[name="amount"]').fill('3000000');
  await page.locator('input[name="term_months"]').fill('48');
  await page.locator('select[name="purpose"]').selectOption('car');
  await expect(page.getByTestId('calculator')).toHaveAttribute('data-source', 'form');
  await expect(page.getByTestId('installment')).toContainText('75,944');
  await page.getByTestId('next').click();
  // Steps 2 and 3 are prefilled from the profile
  await expect(page.locator('input[name="full_name"]')).toHaveValue('Demo customer');
  await page.getByTestId('next').click();
  await expect(page.locator('input[name="employer"]')).toHaveValue('Employer 1207');
  await page.getByTestId('next').click();
  // Step 4: the bank has the identity document and proof of address on file
  await expect(page.getByTestId('doc-identity')).toHaveAttribute('data-status', 'on_file');
  await expect(page.getByTestId('to-review')).toBeDisabled();
  await page.getByTestId('upload-payslips').setInputFiles({ name: 'payslips.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await page.getByTestId('upload-vehicle_contract').setInputFiles({ name: 'quote.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') });
  await page.getByTestId('to-review').click();

  await page.getByTestId('sign-and-submit').click();
  const hint = page.getByTestId('sca-code-hint');
  await expect(hint).toHaveText(/^\d{6}$/);
  await page.locator('#sca-code').fill('000000' === (await hint.textContent()) ? '111111' : '000000');
  await page.getByTestId('sign-confirm').click();
  await expect(page.locator('dialog [role="alert"]')).toContainText('does not match');
  await page.locator('#sca-code').fill((await hint.textContent())!);
  await page.getByTestId('sign-confirm').click();
  await expect(page.getByTestId('submitted')).toContainText('LA-1001');

  const s = await state();
  expect(s.loan_applications[0]).toMatchObject({ status: 'submitted', filled_by: { 1: 'customer', 2: 'customer', 3: 'customer' } });
  expect(s.loan_applications[0]!.documents.map((d: any) => d.doc_type)).toEqual(['payslips', 'vehicle_contract']);
});

test('steps 2 and 3 need the earlier steps; back keeps what was saved', async ({ page }) => {
  await page.goto('/loans/apply');
  const skip = await page.request.post('/api/loans/application/personal', {
    data: { full_name: 'Demo customer', date_of_birth: '1988-04-12', address: 'Example utca 12, 1111 Budapest', phone: '+36 30 000 0000', email: 'demo.customer@example.com' },
  });
  expect(skip.status()).toBe(409);
  const jump = await page.request.post('/api/loans/application/step', { data: { step: 5 } });
  expect(jump.status()).toBe(409);

  await page.locator('input[name="amount"]').fill('2500000');
  await page.locator('input[name="term_months"]').fill('36');
  await page.locator('select[name="purpose"]').selectOption('other');
  await page.getByTestId('next').click();
  await expect(page.getByTestId('personal-details')).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.locator('input[name="amount"]')).toHaveValue('2500000');
  await expectTools(page, [...IMPERATIVE, 'loan_details']);
});

test("another customer's application is separate", async ({ page, browser, baseURL, state }) => {
  await page.goto('/loans/apply');
  await agentFills(page, 'loan_details', { amount: 3000000, term_months: 48, purpose: 'car' }, state);
  const other = await browser.newContext({ baseURL });
  await other.addCookies([{ name: 'bank_session', value: OTHER_SESSION, url: baseURL! }]);
  const theirs = await (await other.request.get('/api/loans/application')).json();
  expect(theirs).toMatchObject({ status: 'draft', step: 1, offer: null });
  expect(theirs.prefill.personal.full_name).not.toBe('Demo customer');
  await other.close();
});
