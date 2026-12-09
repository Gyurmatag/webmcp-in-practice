// Live demo 1: find_seats, then hold_seats. A hold is a proposal: nothing is booked until the customer clicks Confirm.
import { LIVE_SHOW, expect, parse, test, text } from './fixtures';

test('live demo 1: find two seats together in the middle rows, hold them, the customer confirms', async ({ page, state }) => {
  await page.goto('/');
  const found = parse(await page.webmcp.callTool('find_seats', { film: 'space drama', when: 'Friday 20:00', count: 2, area: 'middle' }));
  expect(found).toMatchObject({ show: LIVE_SHOW, film: 'Space drama', day: 'Fri 11 Dec', time: '20:00', page: `/shows/${LIVE_SHOW}`, together: true, free_in_area: 12 });
  expect(found.options.map((o: any) => o.seats)).toEqual([
    ['F9', 'F10'],
    ['H15', 'H16'],
  ]);
  expect(JSON.stringify(found).length).toBeLessThanOrEqual(1500);

  // The show page remembers the suggestions and lights them up
  await page.goto(found.page);
  await expect(page.getByTestId('seat-F9')).toHaveAttribute('data-state', 'suggested');
  await expect(page.getByTestId('suggestions')).toContainText('F9–F10');

  const held = parse(await page.webmcp.callTool('hold_seats', { show: LIVE_SHOW, seats: found.options[0].seats }));
  expect(held).toMatchObject({ hold: 'H-1', status: 'held', show: LIVE_SHOW, seats: ['F9', 'F10'], total: 5980, created_by: 'assistant', message: 'Held for you, not paid. Nothing is booked until you confirm.' });
  const summary = page.getByTestId('hold-summary');
  await expect(summary).toContainText('Held for you, not paid. Nothing is booked until you confirm.');
  await expect(summary).toContainText('Held by your assistant');
  await expect(page.getByTestId('seat-F10')).toHaveAttribute('data-state', 'held');

  // Nothing is booked yet
  let s = await state();
  expect(s.bookings.map((b) => b.id)).not.toContain('B-2005');
  expect(s.holds).toEqual([expect.objectContaining({ id: 'H-1', status: 'open', seats: 'F9,F10', created_by: 'assistant' })]);

  await summary.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByTestId('booking-id')).toHaveText('B-2005');
  s = await state();
  expect(s.holds[0]).toMatchObject({ status: 'confirmed', booking_id: 'B-2005' });
  expect(s.bookings.find((b) => b.id === 'B-2005')).toMatchObject({ show_id: LIVE_SHOW, seats: 'F9,F10', status: 'confirmed', created_by: 'Demo customer (held by the assistant)' });
  expect(s.tickets.filter((t) => t.booking_id === 'B-2005').map((t) => t.seat)).toEqual(['F10', 'F9']);
  expect(s.audit.map((a) => a.action)).toEqual(expect.arrayContaining(['find_seats', 'hold_seats', 'hold.created', 'booking.confirmed']));
});

test('find_seats on a show page defaults to that show; singles when together is false', async ({ page }) => {
  await page.goto(`/shows/${LIVE_SHOW}`);
  const result = parse(await page.webmcp.callTool('find_seats', { count: 3, area: 'middle' }));
  expect(result.show).toBe(LIVE_SHOW);
  expect(result.options).toEqual([]);
  expect(result.next).toContain('not side by side');
  const singles = parse(await page.webmcp.callTool('find_seats', { count: 3, area: 'middle', together: false }));
  expect(singles.options).toHaveLength(1);
  expect(singles.options[0].seats).toHaveLength(3);
});

test('find_seats: errors the agent can fix', async ({ page }) => {
  await page.goto('/');
  const cases: [Record<string, unknown>, string][] = [
    [{ film: 'space drama', when: 'Friday evening', count: 2 }, 'Space drama has 2 shows in Fri 11 Dec, 17:00–24:00: 17:00 (S-1058), 20:00 (S-1062). Say which one'],
    [{ film: 'space drama', when: 'Friday 19:00', count: 2 }, 'Space drama has no show at that time'],
    [{ film: 'drama', when: 'Friday 20:00', count: 2 }, '"drama" matches Space drama and Courtroom drama'],
    [{ film: 'space drama', when: 'next week', count: 2 }, "next week's programme isn't out yet"],
    [{ film: 'space drama', when: 'Monday 20:00', count: 2 }, 'has already been shown'],
    [{ film: 'space drama', when: 'Friday 20:00', count: 12 }, 'count must be at most 10'],
    [{ film: 'space drama', when: 'Friday 20:00', count: 2, area: 'balcony' }, 'area must be one of front, middle, back'],
  ];
  for (const [input, message] of cases) {
    const result = await page.webmcp.callTool('find_seats', input);
    expect(result.isError, JSON.stringify(input)).toBe(true);
    expect(text(result), JSON.stringify(input)).toContain(message);
  }
});

test('hold_seats: taken seats, unknown seats, and a new hold replaces the open one', async ({ page, state }) => {
  await page.goto(`/shows/${LIVE_SHOW}`);
  const taken = await page.webmcp.callTool('hold_seats', { show: LIVE_SHOW, seats: ['F8', 'F9'] });
  expect(taken.isError).toBe(true);
  expect(text(taken)).toContain('F8 is taken');
  const bad = await page.webmcp.callTool('hold_seats', { show: LIVE_SHOW, seats: ['F17'] });
  expect(text(bad)).toContain('There is no seat F17: row F has seats 1–16.');

  parse(await page.webmcp.callTool('hold_seats', { show: LIVE_SHOW, seats: ['F9', 'F10'] }));
  const second = parse(await page.webmcp.callTool('hold_seats', { show: LIVE_SHOW, seats: 'H15, H16' }));
  expect(second).toMatchObject({ hold: 'H-2', seats: ['H15', 'H16'] });
  expect(second.next).toContain('It replaces H-1.');
  expect((await state()).holds.map((h) => [h.id, h.status])).toEqual([
    ['H-1', 'superseded'],
    ['H-2', 'open'],
  ]);
  await expect(page.getByTestId('seat-F9')).toHaveAttribute('data-state', 'free');
  await expect(page.getByTestId('seat-H16')).toHaveAttribute('data-state', 'held');
});

test('hold_seats works from any page: it opens the show\'s seat map with the hold for the customer\'s Confirm', async ({ page, state }) => {
  await page.goto('/');
  await page.evaluate(() => ((window as unknown as { sameDocument: boolean }).sameDocument = true));
  const held = parse(await page.webmcp.callTool('hold_seats', { show: LIVE_SHOW, seats: ['F9', 'F10'] }));
  expect(held).toMatchObject({ hold: 'H-1', status: 'held', show: LIVE_SHOW, seats: ['F9', 'F10'] });
  // The call resolved once the hold was on screen (Chrome's "wait for the UI")
  expect(new URL(page.url()).pathname).toBe(`/shows/${LIVE_SHOW}`);
  await expect(page.getByTestId('confirm-hold')).toBeVisible();
  await expect(page.getByTestId('seat-F10')).toHaveAttribute('data-state', 'held');
  expect(await page.evaluate(() => (window as unknown as { sameDocument?: boolean }).sameDocument)).toBe(true);
  // A hold for another show, from this one: the page follows
  const other = parse(await page.webmcp.callTool('hold_seats', { show: 'S-1058', seats: ['F9'] }));
  expect(other).toMatchObject({ hold: 'H-2', show: 'S-1058' });
  expect(other.next).toContain('It replaces H-1.');
  expect(new URL(page.url()).pathname).toBe('/shows/S-1058');
  expect((await state()).bookings.map((b) => b.id)).not.toContain('B-2005');
  // The show is always required: a write never falls back to the page that happens to be open
  const noShow = await page.webmcp.callTool('hold_seats', { seats: ['F9'] });
  expect(noShow.isError).toBe(true);
  expect(text(noShow)).toContain('Say which show to hold seats for');
});

test('defaults from the page on screen end with that page (a client-side navigation away)', async ({ page }) => {
  await page.goto(`/shows/${LIVE_SHOW}`);
  expect(parse(await page.webmcp.callTool('find_seats', { count: 2, area: 'middle' })).show).toBe(LIVE_SHOW);
  expect(parse(await page.webmcp.callTool('get_film', {})).title).toBe('Space drama');
  await page.evaluate(() => ((window as unknown as { sameDocument: boolean }).sameDocument = true));
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Showtimes' }).click();
  await page.waitForURL((u) => u.pathname === '/');
  expect(await page.evaluate(() => (window as unknown as { sameDocument?: boolean }).sameDocument)).toBe(true);
  const seats = await page.webmcp.callTool('find_seats', { count: 2 });
  expect(seats.isError).toBe(true);
  expect(text(seats)).toContain('Say which show');
  const film = await page.webmcp.callTool('get_film', {});
  expect(film.isError).toBe(true);
  expect(text(film)).toContain('Say which film');
  // A film page defaults get_film to its film
  await page.goto('/films/space-drama');
  expect(parse(await page.webmcp.callTool('get_film', {})).title).toBe('Space drama');
});

test('a stale Confirm (old hash) books nothing', async ({ page, request, state }) => {
  await page.goto(`/shows/${LIVE_SHOW}`);
  const held = parse(await page.webmcp.callTool('hold_seats', { show: LIVE_SHOW, seats: ['F9', 'F10'] }));
  const response = await page.request.post(`/api/holds/${held.hold}/confirm`, { data: { hash: 'f'.repeat(64) } });
  expect(response.status()).toBe(409);
  expect((await state()).bookings.map((b) => b.id)).not.toContain('B-2005');
  void request;
});

test('the customer picks seats on the map without an assistant', async ({ page, state }) => {
  await page.goto(`/shows/${LIVE_SHOW}`);
  await page.getByRole('gridcell', { name: 'H15, free' }).click();
  await page.getByRole('gridcell', { name: 'H16, free' }).click();
  await page.getByTestId('hold-summary').getByRole('button', { name: 'Hold 2 seats' }).click();
  await expect(page.getByTestId('summary-seats')).toHaveText('H15–H16');
  expect((await state()).holds[0]).toMatchObject({ created_by: 'customer', status: 'open' });
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByTestId('booking-id')).toHaveText('B-2005');
});
