// find_showtimes and the seed: the same seed always gives the same answers (the benchmark relies on that).
import { expect, parse, test, text } from './fixtures';

test('find_showtimes: Friday evening, with free-seat counts', async ({ page }) => {
  await page.goto('/');
  const result = parse(await page.webmcp.callTool('find_showtimes', { when: 'Friday evening' }));
  expect(result).toMatchObject({ when: 'Fri 11 Dec, 17:00–24:00', found: 8 });
  expect(result.showtimes.map((s: any) => [s.show, s.film, s.time, s.free])).toEqual([
    ['S-1058', 'Space drama', '17:00', 49],
    ['S-1059', 'Courtroom drama', '18:00', 91],
    ['S-1060', 'Concert film', '18:30', 84],
    ['S-1061', 'Nordic thriller', '19:15', 76],
    ['S-1062', 'Space drama', '20:00', 27],
    ['S-1063', 'Courtroom drama', '20:45', 70],
    ['S-1064', 'Nordic thriller', '21:00', 53],
    ['S-1065', 'Courtroom drama', '21:30', 70],
  ]);
  await expect(page.locator('[data-show="S-1062"]')).toHaveCount(0); // the page shows today; the tool doesn't navigate
});

test('find_showtimes: no input means today to Sunday, at most 12 rows', async ({ page }) => {
  await page.goto('/');
  const result = parse(await page.webmcp.callTool('find_showtimes', {}));
  expect(result.when).toBe('Wed 9 Dec – Sun 13 Dec');
  expect(result.showtimes).toHaveLength(12);
  expect(result.more).toContain('more');
  expect(JSON.stringify(result).length).toBeLessThanOrEqual(1500);
});

test('find_showtimes: errors the agent can fix', async ({ page }) => {
  await page.goto('/');
  for (const [input, message] of [
    [{ film: 'Romantic comedy' }, 'No film called "Romantic comedy" this week. Films: Space drama, Family animation, Nordic thriller, Concert film, Courtroom drama.'],
    [{ when: 'next week' }, "next week's programme isn't out yet"],
    [{ when: 'someday' }, 'Could not read "someday"'],
  ] as const) {
    const result = await page.webmcp.callTool('find_showtimes', input);
    expect(result.isError, JSON.stringify(input)).toBe(true);
    expect(text(result)).toContain(message);
  }
});

test('find_showtimes: a range of days includes the days in between', async ({ page }) => {
  await page.goto('/');
  for (const when of ['Friday to Sunday evening', 'Fri 11 Dec to Sun 13 Dec evening', 'between Friday and Sunday evening']) {
    const result = parse(await page.webmcp.callTool('find_showtimes', { when, film: 'Nordic thriller' }));
    expect(result.when, when).toBe('Fri 11 Dec – Sun 13 Dec, 17:00–24:00');
    expect([...new Set(result.showtimes.map((s: any) => s.day))], when).toEqual(['Fri 11 Dec', 'Sat 12 Dec', 'Sun 13 Dec']);
  }
  const gap = parse(await page.webmcp.callTool('find_showtimes', { when: 'Thursday and Saturday evening', film: 'Nordic thriller' }));
  expect(gap.when).toBe('Thu 10 Dec and Sat 12 Dec, 17:00–24:00');
  const backwards = await page.webmcp.callTool('find_showtimes', { when: 'Sunday to Friday' });
  expect(backwards.isError).toBe(true);
  expect(text(backwards)).toContain('ends before it starts');
});

test('find_showtimes: ranges in mixed phrasings, and ranges outside the programme', async ({ page }) => {
  await page.goto('/');
  const ranges: [string, string][] = [
    ['tomorrow through the weekend', 'Thu 10 Dec – Sun 13 Dec'],
    ['between tomorrow and Saturday', 'Thu 10 Dec – Sat 12 Dec'],
    ['Fri 11 Dec to Sunday', 'Fri 11 Dec – Sun 13 Dec'],
    ['from Friday to Sunday', 'Fri 11 Dec – Sun 13 Dec'],
    ['Friday — Sunday', 'Fri 11 Dec – Sun 13 Dec'],
    ['11-13 Dec', 'Fri 11 Dec – Sun 13 Dec'],
    ['December 11-13', 'Fri 11 Dec – Sun 13 Dec'],
    ['Friday evening to Sunday evening', 'Fri 11 Dec – Sun 13 Dec, 17:00–24:00'],
    ['Friday onwards', 'Fri 11 Dec – Sun 13 Dec'],
  ];
  for (const [when, label] of ranges) expect(parse(await page.webmcp.callTool('find_showtimes', { when })).when, when).toBe(label);
  // A far end date is refused at once: the range never walks past the programme.
  const started = Date.now();
  const far = await page.webmcp.callTool('find_showtimes', { when: '2026-12-11 to 9999-12-31' });
  expect(far.isError).toBe(true);
  expect(text(far)).toContain('outside the programme');
  expect(Date.now() - started).toBeLessThan(2000);
  const times = await page.webmcp.callTool('find_showtimes', { when: 'Friday 18:00 to Sunday 21:00' });
  expect(times.isError).toBe(true);
  expect(text(times)).toContain('Give the days and the time window separately');
});
