// /transfers/[plan_id]: get_transfer_status, and the human-only confirmation with a one-time code.
import { OTHER_SESSION } from './sessions';
import { expect, json, test, text } from './fixtures';

async function draft(page: import('@playwright/test').Page, data: Record<string, unknown>) {
  const response = await page.request.post('/api/transfers', { data });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { plan_id: string; review_url: string };
}

test('get_transfer_status reports a plan awaiting the user', async ({ page }) => {
  await page.goto('/accounts');
  const plan = await draft(page, { to: 'Landlord', amount: 25000, reference: 'Rent' });
  await page.goto(plan.review_url);
  const status = json(await page.webmcp.callTool('get_transfer_status', { plan_id: plan.plan_id }));
  expect(status).toMatchObject({ plan_id: plan.plan_id, status: 'awaiting_confirmation', to: 'Landlord', amount: 25000, currency: 'HUF' });
});

test('get_transfer_status refuses unknown plans and plans of other customers', async ({ page, browser, baseURL }) => {
  // A plan that belongs to another customer
  const other = await browser.newContext({ baseURL });
  await other.addCookies([{ name: 'bank_session', value: OTHER_SESSION, url: baseURL! }]);
  const foreign = (await (await other.request.post('/api/transfers', { data: { to: 'Landlord', amount: 1000 } })).json()) as { plan_id: string };
  await other.close();

  await page.goto('/accounts');
  const mine = await draft(page, { to: 'Landlord', amount: 1000 });
  await page.goto(mine.review_url);
  for (const plan_id of ['tp_doesnotexist', foreign.plan_id]) {
    const result = await page.webmcp.callTool('get_transfer_status', { plan_id });
    expect(result.isError, plan_id).toBe(true);
    expect(text(result)).toContain('Use the plan_id that draft_transfer returned');
  }
});

test('only the user moves money: confirm with the one-time code', async ({ page, state }) => {
  await page.goto('/accounts');
  const before = await state();
  const plan = await draft(page, { to: 'Landlord', amount: 25000, reference: 'Rent' });
  await page.goto(plan.review_url);

  // A wrong code moves nothing
  await page.getByTestId('confirm-transfer').click();
  await expect(page.getByTestId('sca-code-hint')).toHaveText(/^\d{6}$/);
  const code = (await page.getByTestId('sca-code-hint').textContent())!;
  await page.getByLabel('One-time code').fill(code === '000000' ? '111111' : '000000');
  await page.getByRole('button', { name: 'Confirm and send' }).click();
  await expect(page.locator('dialog').getByRole('alert')).toContainText('The code does not match');
  expect((await state()).transaction_count).toBe(before.transaction_count);

  // The right code sends exactly the reviewed values
  await page.getByLabel('One-time code').fill(code);
  await page.getByRole('button', { name: 'Confirm and send' }).click();
  await expect(page.getByTestId('status')).toHaveText('Completed');

  const after = await state();
  expect(after.plans[0]).toMatchObject({ id: plan.plan_id, status: 'completed' });
  expect(after.transaction_count).toBe(before.transaction_count + 1);
  const main = (s: typeof before) => s.accounts.find((a) => a.id === 'acc_main')!.balance;
  expect(main(after)).toBe(main(before) - 25000);

  const status = json(await page.webmcp.callTool('get_transfer_status', { plan_id: plan.plan_id }));
  expect(status.status).toBe('completed');
});
