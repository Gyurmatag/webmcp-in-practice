// Review screenshots of the loan application (Demo 2). Each shot starts from the deterministic seed.
import type { Page } from '@playwright/test';
import { expect, test } from '../bank/fixtures';
import { shoot, waitForToolSubmit } from './shoot';

const STEP_INPUT: Record<string, Record<string, unknown>> = {
  loan_details: { amount: 3000000, term_months: 48, purpose: 'car' },
  personal_details: {
    full_name: 'Demo customer',
    date_of_birth: '1988-04-12',
    address: 'Example utca 12, 1111 Budapest',
    phone: '+36 30 000 0000',
    email: 'demo.customer@example.com',
  },
  income_details: { employer: 'Employer 1207', employment_type: 'permanent', net_monthly_income: 720000, monthly_obligations: 25000 },
};

/**
 * The assistant fills a step form and Next glows. The call stays pending until the customer clicks, so it comes back
 * wrapped: returning the bare promise from an async function would wait for it.
 */
async function agentFills(page: Page, tool: string) {
  await expect.poll(async () => (await page.webmcp.tools()).map((t) => t.name)).toContain(tool);
  const call = page.webmcp.callTool(tool, STEP_INPUT[tool]).catch(() => null);
  await waitForToolSubmit(page.getByTestId('next'));
  return { call };
}

/** The assistant fills a step and the customer clicks Next. */
async function agentStep(page: Page, tool: string) {
  const { call } = await agentFills(page, tool);
  await page.getByTestId('next').click();
  await call;
}

async function toReview(page: Page) {
  await page.goto('/loans/apply');
  await page.webmcp.callTool('calculate_installment', { amount: 3000000, term_months: 48, product: 'car' });
  for (const tool of ['loan_details', 'personal_details', 'income_details']) await agentStep(page, tool);
  await page.getByTestId('upload-payslips').setInputFiles({ name: 'payslips.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 demo') });
  await page.getByTestId('upload-vehicle_contract').setInputFiles({ name: 'dealer-quote.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 demo') });
  await page.getByTestId('to-review').click();
  await expect(page.getByTestId('review-step')).toBeVisible();
}

test('bank-overview: the accounts overview', async ({ page }) => {
  await page.goto('/accounts');
  await shoot(page, 'bank-overview');
});

test('bank-loan-start: the loan application, step 1 empty', async ({ page }) => {
  await page.goto('/loans/apply');
  await shoot(page, 'bank-loan-start');
});

test('bank-loan-step2: personal details filled by the assistant', async ({ page }) => {
  await page.goto('/loans/apply');
  await agentStep(page, 'loan_details');
  await agentFills(page, 'personal_details');
  await shoot(page, 'bank-loan-step2');
});

test('bank-loan-documents: step 4, the customer uploads what is missing', async ({ page }) => {
  await page.goto('/loans/apply');
  for (const tool of ['loan_details', 'personal_details', 'income_details']) await agentStep(page, tool);
  await expect(page.getByTestId('documents-step')).toBeVisible();
  await shoot(page, 'bank-loan-documents');
});

test('bank-loan-step1: the assistant calculated and filled step 1; Next waits for the customer', async ({ page }) => {
  await page.goto('/loans/apply');
  await page.webmcp.callTool('calculate_installment', { amount: 3000000, term_months: 48, product: 'car' });
  await expect(page.getByTestId('calculator')).toHaveAttribute('data-source', 'assistant');
  await agentFills(page, 'loan_details');
  await shoot(page, 'bank-loan-step1');
});

test('bank-loan-step3: income details filled by the assistant', async ({ page }) => {
  await page.goto('/loans/apply');
  await page.webmcp.callTool('calculate_installment', { amount: 3000000, term_months: 48, product: 'car' });
  await agentStep(page, 'loan_details');
  await agentStep(page, 'personal_details');
  await agentFills(page, 'income_details');
  await shoot(page, 'bank-loan-step3');
});

test('bank-loan-review: step 5, only the customer can sign', async ({ page }) => {
  await toReview(page);
  await expect(page.getByTestId('sign-and-submit'), 'Sign and submit without scrolling at 1440×900').toBeInViewport({ ratio: 1 });
  await shoot(page, 'bank-loan-review');
});

test('bank-sca: the one-time code dialog', async ({ page }) => {
  await toReview(page);
  await page.getByTestId('sign-and-submit').click();
  await expect(page.getByTestId('sca-code-hint')).toHaveText(/^\d{6}$/);
  await shoot(page, 'bank-sca');
});

// Next to DevTools in the 1440×900 demo window the page is about 885 px wide (live demo 2 with the WebMCP pane open).
test.describe('next to DevTools (885×900)', () => {
  test.use({ viewport: { width: 885, height: 900 } });

  test('bank-loan-step1-885: the calculator above the form, Next in view', async ({ page }) => {
    await page.goto('/loans/apply');
    await page.webmcp.callTool('calculate_installment', { amount: 3000000, term_months: 48, product: 'car' });
    await agentFills(page, 'loan_details');
    await expect(page.getByTestId('next')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollHeight), 'the whole step fits, no scrolling').toBeLessThanOrEqual(900);
    await shoot(page, 'bank-loan-step1-885');
  });

  test('bank-loan-step2-885: personal details filled, Next in view', async ({ page }) => {
    await page.goto('/loans/apply');
    await page.webmcp.callTool('calculate_installment', { amount: 3000000, term_months: 48, product: 'car' });
    await agentStep(page, 'loan_details');
    await agentFills(page, 'personal_details');
    await expect(page.getByTestId('next')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollHeight), 'the whole step fits, no scrolling').toBeLessThanOrEqual(900);
    await shoot(page, 'bank-loan-step2-885');
  });

  test('bank-loan-review-885: Sign and submit in reach', async ({ page }) => {
    await toReview(page);
    await page.getByTestId('sign-and-submit').scrollIntoViewIfNeeded();
    await shoot(page, 'bank-loan-review-885');
  });
});
