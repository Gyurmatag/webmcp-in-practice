// /accounts: get_accounts, list_payees, draft_transfer (agents draft, humans sign).
import { expect, json, test, text } from './fixtures';

test('get_accounts returns balances with masked IBANs and a HUF total', async ({ page, state }) => {
  await page.goto('/accounts');
  const result = json(await page.webmcp.callTool('get_accounts', {}));
  const db = await state();
  expect(result.accounts.map((a: any) => a.name)).toEqual(['Main account', 'Savings account', 'EUR account']);
  expect(result.total_in_huf).toBe(db.total_in_huf);
  for (const account of result.accounts) expect(account.iban).toMatch(/^HU00 •••• \d{4}$/);
  expect(text(await page.webmcp.callTool('get_accounts', {})).length).toBeLessThanOrEqual(1500);
});

test('list_payees lists only saved payees', async ({ page }) => {
  await page.goto('/accounts');
  const { payees } = json(await page.webmcp.callTool('list_payees', {}));
  expect(payees.map((p: any) => p.name)).toEqual(['Landlord', 'Electricity provider', 'Internet provider', 'Savings account']);
});

test('draft_transfer creates a plan, opens the review screen and moves no money', async ({ page, state }) => {
  await page.goto('/accounts');
  const before = await state();

  const plan = json(await page.webmcp.callTool('draft_transfer', { to: 'my landlord', amount: '25,000', reference: 'Rent' }));
  expect(plan).toMatchObject({ status: 'awaiting_confirmation', to: 'Landlord', from: 'Main account', amount: 25000, currency: 'HUF', reference: 'Rent' });
  expect(plan.plan_id).toMatch(/^tp_/);
  expect(plan.next_step).toContain('No money has moved');

  // UI: the review screen shows the exact values
  await expect(page).toHaveURL(new RegExp(`/transfers/${plan.plan_id}$`));
  await expect(page.getByTestId('review-amount')).toHaveText('25,000 HUF');
  await expect(page.getByTestId('review-to')).toContainText('Landlord');
  await expect(page.getByTestId('agent-banner')).toBeVisible();
  await expect(page.getByTestId('status')).toHaveText('Awaiting your confirmation');

  // DB: one plan with the exact values; balances and transactions untouched
  const after = await state();
  expect(after.plans).toHaveLength(1);
  expect(after.plans[0]).toMatchObject({
    id: plan.plan_id,
    status: 'awaiting_confirmation',
    from_account_id: 'acc_main',
    payee_id: 'pay_landlord',
    amount_minor: 2_500_000,
    currency: 'HUF',
    reference: 'Rent',
    created_by: 'agent',
    transaction_id: null,
  });
  expect(after.transaction_count).toBe(before.transaction_count);
  expect(after.accounts).toEqual(before.accounts);
});

test('same values give the same plan; changed values give a new plan and hash', async ({ page, state }) => {
  await page.goto('/accounts');
  const first = json(await page.webmcp.callTool('draft_transfer', { to: 'Landlord', amount: 25000, reference: 'Rent' }));
  await page.goto('/accounts');
  const again = json(await page.webmcp.callTool('draft_transfer', { to: 'Landlord', amount: 25000, reference: 'Rent' }));
  expect(again.plan_id).toBe(first.plan_id);

  await page.goto('/accounts');
  const changed = json(await page.webmcp.callTool('draft_transfer', { to: 'Landlord', amount: 25001, reference: 'Rent' }));
  expect(changed.plan_id).not.toBe(first.plan_id);
  expect(changed.hash).not.toBe(first.hash);
  expect((await state()).plans).toHaveLength(2);
});

test('draft_transfer refuses invalid input with errors the agent can fix', async ({ page, state }) => {
  await page.goto('/accounts');
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ amount: -5 }, /amount must be greater than 0, got -5.*|to is required/],
    [{ to: 'Landlord', amount: 'lots' }, /amount must be a number such as 25000/],
    [{ to: 'Mallory', amount: 1000 }, /not a saved payee\. Saved payees: Landlord/],
    [{ to: 'Landlord', amount: 1000, currency: 'EUR' }, /currency EUR does not match Main account/],
    [{ to: 'Landlord', amount: 4_999_999 }, /more than the available balance/],
    [{ to: 'Landlord', amount: 1000, from: 'acc_u2_main' }, /matches none of your accounts/], // another customer's account
  ];
  for (const [input, message] of cases) {
    const result = await page.webmcp.callTool('draft_transfer', input);
    expect(result.isError, JSON.stringify(input)).toBe(true);
    expect(text(result)).toMatch(message);
  }
  const slideError = text(await page.webmcp.callTool('draft_transfer', { amount: -5 }));
  expect(slideError).toContain('amount must be greater than 0, got -5');
  expect(slideError).toContain('to is required');
  expect((await state()).plans).toEqual([]);
  await expect(page).toHaveURL(/\/accounts$/);
});
