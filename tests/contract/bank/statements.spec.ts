// /statements: get_statement resolves a raw month and downloads the PDF in the page.
import { expect, json, test, text } from './fixtures';

test('get_statement downloads the October statement of the main account', async ({ page, state }) => {
  await page.goto('/statements');
  const download = page.waitForEvent('download');
  const result = json(await page.webmcp.callTool('get_statement', { month: 'October', account: 'main' }));
  expect(result).toMatchObject({ file: 'statement-main-account-2026-10.pdf', account: 'Main account', month: '2026-10', download: 'started' });

  const file = await download;
  expect(file.suggestedFilename()).toBe('statement-main-account-2026-10.pdf');
  const bytes = await (await file.createReadStream()).toArray();
  expect(Buffer.concat(bytes).subarray(0, 5).toString()).toBe('%PDF-');
  await expect.poll(async () => (await state()).statement_downloads).toEqual([expect.objectContaining({ account_id: 'acc_main', month: '2026-10' })]);
});

test('get_statement refuses months without a statement', async ({ page, state }) => {
  await page.goto('/statements');
  const current = await page.webmcp.callTool('get_statement', { month: 'this month' });
  expect(current.isError).toBe(true);
  expect(text(current)).toMatch(/No statement for December 2026: statements are issued after a month ends\. Available for Main account: June 2026 to November 2026/);

  const nonsense = await page.webmcp.callTool('get_statement', { month: 'someday' });
  expect(nonsense.isError).toBe(true);
  expect(text(nonsense)).toContain('could not understand period');

  const missing = await page.webmcp.callTool('get_statement', {});
  expect(missing.isError).toBe(true);
  expect(text(missing)).toContain('month is required');
  expect((await state()).statement_downloads).toEqual([]);
});
