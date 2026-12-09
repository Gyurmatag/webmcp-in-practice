// "Time travel" on the loan application (Chrome's eval guidance): the customer moves while the agent's call waits.
// An abandoned form call must end with an error, save nothing, and leave the next call working; going back a step
// lists that step's tool again, with what was saved. Deterministic: no model, calls go through page.webmcp.
import type { Page } from '@playwright/test';
import { expect, test, toolNames, toolsReady } from './fixtures';

const IMPERATIVE = ['calculate_installment', 'check_eligibility', 'compare_loan_offers', 'list_missing_documents'];
const DETAILS = { amount: 3000000, term_months: 48, purpose: 'car' };
const PERSONAL = { full_name: 'Demo customer', date_of_birth: '1988-04-12', address: 'Example utca 12, 1111 Budapest', phone: '+36 30 000 0000', email: 'demo.customer@example.com' };

async function expectTools(page: Page, expected: string[]) {
  await toolsReady(page);
  await expect.poll(() => toolNames(page)).toEqual([...expected].sort());
}

/** How a pending tool call ended, or 'still pending' after `ms`. */
async function settled(call: Promise<unknown>, ms = 10_000) {
  return Promise.race([
    call.then(
      (result) => ({ result, error: null as string | null }),
      (e: Error) => ({ result: null, error: e.message }),
    ),
    new Promise<'still pending'>((r) => setTimeout(() => r('still pending'), ms)),
  ]);
}

/** Starts the agent's fill and waits until it waits for Next. Wrapped, so awaiting this does not await the call. */
async function startFill(page: Page, tool: string, input: Record<string, unknown>): Promise<{ call: Promise<unknown> }> {
  const call = page.webmcp.callTool(tool, input);
  call.catch(() => undefined); // judged by settled()
  await expect.poll(() => page.getByTestId('next').evaluate((b) => b.matches(':tool-submit-active'))).toBe(true);
  return { call };
}

/** The agent fills, the customer clicks Next; returns the call's result. */
async function fillAndNext(page: Page, tool: string, input: Record<string, unknown>) {
  const { call } = await startFill(page, tool, input);
  await page.getByTestId('next').click();
  return call;
}

test('loan_details: the customer leaves the page before Next; the call ends with an error, nothing is saved', async ({ page, state }) => {
  await page.goto('/loans/apply');
  const { call } = await startFill(page, 'loan_details', DETAILS);
  await page.getByRole('link', { name: 'Overview' }).click();
  await expect(page).toHaveURL(/\/accounts$/);
  const outcome = await settled(call);
  expect(outcome, 'the call must not hang').not.toBe('still pending');
  if (outcome !== 'still pending') expect(outcome.error).toContain('AbortError: Tool execution aborted');
  expect((await state()).loan_applications).toEqual([]);

  // Back on the loan page, a new call works
  await page.getByRole('link', { name: 'Loans' }).click();
  await expectTools(page, [...IMPERATIVE, 'loan_details']);
  expect(JSON.stringify(await fillAndNext(page, 'loan_details', DETAILS))).toContain('Step 1 saved');
  expect((await state()).loan_applications[0]).toMatchObject({ step: 2, amount: 3000000, term_months: 48, product: 'car', filled_by: { 1: 'assistant' } });
});

test('personal_details: the customer clicks Back while the agent waits; the call ends, step 2 stays unsaved', async ({ page, state }) => {
  await page.goto('/loans/apply');
  await fillAndNext(page, 'loan_details', DETAILS);
  await expectTools(page, [...IMPERATIVE, 'personal_details']);

  const { call } = await startFill(page, 'personal_details', { ...PERSONAL, phone: '+36 30 111 1111' });
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByTestId('loan-details')).toBeVisible();
  const outcome = await settled(call);
  expect(outcome, 'the call must not hang').not.toBe('still pending');
  if (outcome !== 'still pending') expect(outcome.error).toMatch(/aborted|not found|no tool/i);
  const s = await state();
  expect(s.loan_applications[0]).toMatchObject({ step: 1, personal: null });

  // Step 1 is listed again; Next brings back step 2, where a new call works
  await expectTools(page, [...IMPERATIVE, 'loan_details']);
  await page.getByTestId('next').click();
  await expectTools(page, [...IMPERATIVE, 'personal_details']);
  expect(JSON.stringify(await fillAndNext(page, 'personal_details', PERSONAL))).toContain('Step 2 saved');
  expect((await state()).loan_applications[0]).toMatchObject({ step: 3, personal: PERSONAL });
});

test('rediscovery: step 3 → Back → Back lists each step tool again, with the saved values in its form', async ({ page }) => {
  await page.goto('/loans/apply');
  await fillAndNext(page, 'loan_details', DETAILS);
  await expectTools(page, [...IMPERATIVE, 'personal_details']);
  await fillAndNext(page, 'personal_details', PERSONAL);
  await expectTools(page, [...IMPERATIVE, 'income_details']);

  await page.getByRole('button', { name: 'Back' }).click();
  await expectTools(page, [...IMPERATIVE, 'personal_details']);
  const personal = page.getByTestId('personal-details');
  for (const [name, value] of Object.entries(PERSONAL)) await expect(personal.locator(`[name="${name}"]`)).toHaveValue(value);

  await page.getByRole('button', { name: 'Back' }).click();
  await expectTools(page, [...IMPERATIVE, 'loan_details']);
  const details = page.getByTestId('loan-details');
  await expect(details.locator('[name="amount"]')).toHaveValue('3000000');
  await expect(details.locator('[name="term_months"]')).toHaveValue('48');
  await expect(details.locator('[name="purpose"]')).toHaveValue('car');
  // The calculator beside it shows the saved offer, too
  await expect(page.getByTestId('installment')).toContainText('75,944');

  // The rediscovered tool works: a changed amount is saved and step 2 keeps what was saved there
  expect(JSON.stringify(await fillAndNext(page, 'loan_details', { ...DETAILS, amount: 2500000 }))).toContain('Step 1 saved');
  await expectTools(page, [...IMPERATIVE, 'personal_details']);
  await expect(personal.locator('[name="full_name"]')).toHaveValue(PERSONAL.full_name);
});
