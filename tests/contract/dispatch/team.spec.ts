// /team: get_utilization, and report_absence, a declarative form without toolautosubmit (slides 13 and 14).
import { expect, test, text } from './fixtures';

const parse = (result: unknown) => (typeof result === 'string' ? JSON.parse(result) : result) as any;

test('get_utilization: the South team next week', async ({ page }) => {
  await page.goto('/team');
  const result = (await page.webmcp.callTool('get_utilization', { team: 'South', period: 'next week' })) as any;
  expect(result).toMatchObject({ team: 'South team', period: 'Mon 14 Dec – Fri 18 Dec', utilization_pct: 25, booked_h: 25, available_h: 100 });
  expect(result.technicians.map((t: any) => t.technician)).toEqual(['T-3', 'T-4']);
  const all = (await page.webmcp.callTool('get_utilization', {})) as any;
  expect(all.technicians).toHaveLength(8);
  expect(all.period).toBe('Mon 7 Dec – Fri 11 Dec');
  for (const input of [{ team: 'Central' }, { period: 'last year' }]) {
    const bad = await page.webmcp.callTool('get_utilization', input);
    expect(bad.isError, JSON.stringify(input)).toBe(true);
  }
});

test('slide 14: report_absence fills the form, waits for Save, and resolves with the respondWith result', async ({ page, state }) => {
  await page.goto('/team');
  const before = (await state()).absences.length;
  const call = page.webmcp.callTool('report_absence', { technician: 'Technician 3', date: '2026-12-10', reason: 'sick' });

  const form = page.getByTestId('report-absence');
  await expect(form.locator('select[name="technician"]')).toHaveValue('Technician 3');
  await expect(form.locator('input[name="date"]')).toHaveValue('2026-12-10');
  await expect(form.locator('select[name="reason"]')).toHaveValue('sick');
  const save = form.getByRole('button', { name: 'Save absence' });
  await expect.poll(() => save.evaluate((b) => b.matches(':tool-submit-active'))).toBe(true);

  // No toolautosubmit: nothing is saved until the user clicks
  await page.waitForTimeout(500);
  expect((await state()).absences).toHaveLength(before);

  // The user clicks Save: the submit event is still agent-invoked, and the call resolves with respondWith's result
  await save.click();
  const result = parse(await call);
  expect(await form.getAttribute('data-last-submit-agent-invoked')).toBe('true');
  expect(result).toMatchObject({ technician: 'T-3', date: '2026-12-10', reason: 'sick' });
  expect(result.affected_jobs.length).toBeGreaterThan(0);
  expect(result.message).toContain('Technician 3 is marked absent on Thu 10 Dec (sick).');

  const s = await state();
  expect(s.absences).toContainEqual(expect.objectContaining({ technician_id: 'T-3', date: '2026-12-10', reason: 'sick', created_by: 'Dispatcher 1 (filled by the assistant)' }));
  await expect(page.getByTestId('team-T-3').locator('[data-testid="day"][data-date="2026-12-10"]')).toHaveAttribute('data-absent', 'sick');

  // The board greys out the day
  await page.goto('/board');
  await expect(page.locator('[data-testid="cell"][data-technician="T-3"][data-date="2026-12-10"]').getByTestId('absent')).toBeVisible();
});

test('report_absence: a server error comes back to the agent as isError', async ({ page }) => {
  await page.goto('/team');
  // Technician 6 is already out for training on 15 Dec in the seed
  const call = page.webmcp.callTool('report_absence', { technician: 'Technician 6', date: '2026-12-15', reason: 'sick' });
  await page.getByTestId('report-absence').getByRole('button', { name: 'Save absence' }).click();
  const result = await call;
  expect(result.isError).toBe(true);
  expect(text(result)).toContain('already marked absent');
});

test('report_absence rejects values that are not in the form', async ({ page }) => {
  await page.goto('/team');
  await expect(page.webmcp.callTool('report_absence', { technician: 'Technician 9', date: '2026-12-10', reason: 'sick' })).rejects.toThrow();
});

test('the dispatcher can use the form by hand (not agent-invoked)', async ({ page, state }) => {
  await page.goto('/team');
  const form = page.getByTestId('report-absence');
  await form.locator('select[name="technician"]').selectOption('Technician 2');
  await form.locator('input[name="date"]').fill('2026-12-10');
  await form.getByRole('button', { name: 'Save absence' }).click();
  await expect(page.getByTestId('absence-message')).toContainText('Technician 2 is marked absent');
  expect(await form.getAttribute('data-last-submit-agent-invoked')).toBe('false');
  expect((await state()).absences).toContainEqual(expect.objectContaining({ technician_id: 'T-2', date: '2026-12-10', created_by: 'Dispatcher 1' }));
});
