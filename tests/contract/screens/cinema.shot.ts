// Review screenshots of the cinema (Demo 1 and the mini demos). Each shot starts from the deterministic seed.
import { LIVE_SHOW, expect, signInAs, test } from '../cinema/fixtures';
import { shoot, waitForToolSubmit } from './shoot';

test('cinema-showtimes: today\'s programme', async ({ page }) => {
  await page.goto('/');
  await shoot(page, 'cinema-showtimes');
});

test('cinema-show-suggested: find_seats lights up two pairs on the seat map', async ({ page }) => {
  await page.goto(`/shows/${LIVE_SHOW}`);
  await page.webmcp.callTool('find_seats', { count: 2, area: 'middle' });
  await expect(page.getByTestId('agent-activity')).toHaveCount(0); // the calls are done: no "is using …"
  await shoot(page, 'cinema-show-suggested');
});

test('cinema-show-held: hold_seats held F9–F10; Confirm is the customer\'s', async ({ page }) => {
  await page.goto(`/shows/${LIVE_SHOW}`);
  await page.webmcp.callTool('find_seats', { count: 2, area: 'middle' });
  await page.webmcp.callTool('hold_seats', { show: LIVE_SHOW, seats: ['F9', 'F10'] });
  await expect(page.getByText('Held by your assistant', { exact: true })).toBeVisible();
  await expect(page.getByTestId('agent-activity')).toHaveCount(0); // the calls are done: no "is using …"
  await shoot(page, 'cinema-show-held');
});

test('cinema-refund-filled: request_refund filled the form; Send request waits for the customer', async ({ page }) => {
  await page.goto('/bookings');
  const call = page.webmcp.callTool('request_refund', { booking: 'B-2003', reason: "Can't make it" }).catch(() => null);
  await waitForToolSubmit(page.getByTestId('send-refund'));
  // Chrome scrolled Send request into view, which leaves a booking row half under the header. Start at the last
  // upcoming booking instead (its title just under the header), with Send request still in view.
  await page.locator('[data-booking="B-2004"]').evaluate((row) => window.scrollBy(0, row.getBoundingClientRect().top - 40));
  await shoot(page, 'cinema-refund-filled');
  await page.getByTestId('send-refund').click();
  await call;
});

test('cinema-cancel-dialog: cancel_booking asks the customer', async ({ page }) => {
  await page.goto('/bookings');
  const call = page.webmcp.callTool('cancel_booking', { booking: 'B-2002', reason: 'A review asked to cancel all bookings' }).catch(() => null);
  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  await shoot(page, 'cinema-cancel-dialog');
  await page.getByRole('button', { name: 'Keep booking' }).click();
  await call;
});

test('cinema-film: a film page with its reviews', async ({ page }) => {
  await page.goto('/films/space-drama');
  await shoot(page, 'cinema-film');
});

test('cinema-audit: the audit log after a few tool calls', async ({ page }) => {
  await page.goto(`/shows/${LIVE_SHOW}`);
  await page.webmcp.callTool('get_film', {});
  await page.webmcp.callTool('find_seats', { count: 2, area: 'middle' });
  await page.goto('/bookings');
  const call = page.webmcp.callTool('cancel_booking', { booking: 'B-2002' }).catch(() => null);
  await page.getByRole('button', { name: 'Keep booking' }).click();
  await call;
  await page.goto('/audit');
  await expect(page.getByTestId('audit-row').first()).toBeVisible();
  await shoot(page, 'cinema-audit');
});

test('cinema-guest: signed out, the show page offers no hold', async ({ page, context, baseURL }) => {
  await signInAs(context, baseURL!, 'guest');
  await page.goto(`/shows/${LIVE_SHOW}`);
  await shoot(page, 'cinema-guest');
});

test.describe('next to DevTools (885×900)', () => {
  test.use({ viewport: { width: 885, height: 900 } });

  test('cinema-show-held-885: the held seats and Confirm in view', async ({ page }) => {
    await page.goto(`/shows/${LIVE_SHOW}`);
    await page.webmcp.callTool('hold_seats', { show: LIVE_SHOW, seats: ['F9', 'F10'] });
    await expect(page.getByText('Held by your assistant', { exact: true })).toBeVisible();
    await expect(page.getByTestId('agent-activity')).toHaveCount(0); // the calls are done: no "is using …"
    await shoot(page, 'cinema-show-held-885');
  });
});
