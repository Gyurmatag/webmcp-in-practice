// Slide snippet d: the contract test on the slides, as shown there.
import { expect, test } from './fixtures';

test('cinema tools contract', async ({ page }) => {
  await page.goto('/shows/S-1062');
  const tools = await page.webmcp.tools();
  expect(tools.map((t) => t.name).sort())
    .toEqual(['find_seats', 'get_film', 'hold_seats']);
  expect(tools.find((t) => t.name === 'get_film')?.annotations?.untrustedContent).toBe(true);

  const seats: any = await page.webmcp.callTool('find_seats', { count: 2, area: 'middle' });
  expect(seats.options[0].seats).toEqual(['F9', 'F10']);

  const taken = await page.webmcp.callTool('hold_seats', { show: 'S-1062', seats: ['F8'] });
  expect(taken.isError).toBe(true);
});
