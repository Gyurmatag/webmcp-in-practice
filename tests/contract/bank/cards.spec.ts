// /cards: freeze_card / unfreeze_card (reversible) and the report_lost_card declarative form.
import { expect, json, test, text } from './fixtures';

test('freeze_card freezes the debit card ending 4821, with an undo toast', async ({ page, state }) => {
  await page.goto('/cards');
  const result = json(await page.webmcp.callTool('freeze_card', { card: 'debit card ending 4821' }));
  expect(result).toMatchObject({ id: 'card_debit', status: 'frozen', changed: true });
  expect((await state()).cards.find((c) => c.last4 === '4821')?.status).toBe('frozen');
  await expect(page.getByTestId('toast').filter({ hasText: 'frozen by your assistant' })).toBeVisible();
  await expect(page.getByTestId('card-4821')).toContainText('Frozen');
});

test('unfreeze_card reactivates it', async ({ page, state }) => {
  await page.goto('/cards');
  await page.webmcp.callTool('freeze_card', { card: '4821' });
  const result = json(await page.webmcp.callTool('unfreeze_card', { card: '4821' }));
  expect(result).toMatchObject({ status: 'active', changed: true });
  expect((await state()).cards.find((c) => c.last4 === '4821')?.status).toBe('active');
});

test('card tools refuse cards that are not yours or not clear', async ({ page, state }) => {
  await page.goto('/cards');
  for (const card of ['9999', '1111' /* another customer's card */, 'my card']) {
    const result = await page.webmcp.callTool('freeze_card', { card });
    expect(result.isError, card).toBe(true);
    expect(text(result)).toMatch(/matches none of your cards: debit card ending 4821, credit card ending 7356/);
  }
  const missing = await page.webmcp.callTool('freeze_card', {});
  expect(missing.isError).toBe(true);
  expect(text(missing)).toContain('card is required');
  expect((await state()).cards.every((c) => c.status === 'active')).toBe(true);
});

test('report_lost_card: the agent fills the form, the user clicks Block', async ({ page, state }) => {
  await page.goto('/cards');
  const call = page.webmcp.callTool('report_lost_card', { card_id: 'card_credit', reason: 'stolen' });

  const form = page.getByTestId('report-lost-card');
  await expect(form.locator('select[name="card_id"]')).toHaveValue('card_credit');
  await expect(form.locator('input[value="stolen"]')).toBeChecked();
  const block = form.getByRole('button', { name: 'Block card' });
  await expect.poll(() => block.evaluate((b) => b.matches(':tool-submit-active'))).toBe(true);

  // No toolautosubmit: nothing happens until the user clicks
  await page.waitForTimeout(500);
  expect((await state()).cards.find((c) => c.id === 'card_credit')?.status).toBe('active');

  await block.click();
  expect(text(await call)).toContain('Credit card •• 7356 is blocked (stolen)');
  expect((await state()).cards.find((c) => c.id === 'card_credit')).toMatchObject({ status: 'blocked', block_reason: 'stolen' });
  await expect(page.getByTestId('card-7356')).toBeVisible();
});

test('report_lost_card rejects values that are not in the form', async ({ page }) => {
  await page.goto('/cards');
  await expect(page.webmcp.callTool('report_lost_card', { card_id: 'card_u2_debit', reason: 'stolen' })).rejects.toThrow();
});
