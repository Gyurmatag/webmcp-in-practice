// The test from slide 38 ("Contract tests in CI"), as written on the slide.
import { expect, test } from './fixtures';

test('dispatch tools contract', async ({ page }) => {
  await page.goto('/board');
  const tools = await page.webmcp.tools();
  expect(tools.map((t) => t.name).sort())
    .toEqual(['assign_job', 'find_free_slots', 'get_schedule', 'reschedule_job']);

  const slots = tools.find((t) => t.name === 'find_free_slots');
  expect(slots?.annotations?.readOnly).toBe(true);

  const bad = await page.webmcp.callTool('assign_job',
    { job: 'J-0000', technician: 'T-1' });
  expect(bad.isError).toBe(true);
});
