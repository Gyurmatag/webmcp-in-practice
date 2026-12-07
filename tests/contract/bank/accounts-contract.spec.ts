// The contract test from an earlier version of the deck (accounts and transfers; no longer on a slide).
import { expect, test } from './fixtures';

test('banking tools contract', async ({ page }) => {
  await page.goto('/accounts');
  const tools = await page.webmcp.tools();
  expect(tools.map((t) => t.name).sort())
    .toEqual(['draft_transfer', 'get_accounts', 'list_payees']);

  const accounts = tools.find((t) => t.name === 'get_accounts');
  expect(accounts?.annotations?.readOnly).toBe(true);

  const bad = await page.webmcp.callTool('draft_transfer',
    { amount: -5 });
  expect(bad.isError).toBe(true);
});
