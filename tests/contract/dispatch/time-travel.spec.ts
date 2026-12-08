// "Time travel" (Chrome's eval guidance): the world moves between an agent's tool call and the human's click.
// Stale proposals, undo, abandoned form calls, a double Apply, and tools that follow browser back and forward.
// All deterministic: no model, the calls go through page.webmcp like an agent's would.
import type { Page } from '@playwright/test';
import { expect, test, text, toolNames, toolsReady } from './fixtures';

const BOARD_TOOLS = ['assign_job', 'find_free_slots', 'get_schedule', 'reschedule_job'];
const TEAM_TOOLS = ['get_utilization', 'report_absence'];

const ghost = (page: Page, job: string) => page.locator(`[data-testid="ghost-block"][data-job="${job}"]`);
const block = (page: Page, job: string) => page.locator(`[data-testid="job-block"][data-job="${job}"]`);
const parse = (result: unknown) => (typeof result === 'string' ? JSON.parse(result) : result) as any;

/** How a pending tool call ended, or 'still pending' after `ms`: an abandoned call must not hang. */
async function settled(call: Promise<unknown>, ms = 10_000) {
  return Promise.race([
    call.then(
      (result) => ({ result, error: null as string | null }),
      (e: Error) => ({ result: null, error: e.message }),
    ),
    new Promise<'still pending'>((r) => setTimeout(() => r('still pending'), ms)),
  ]);
}

/** Drag a backlog job onto a technician's day; `fraction` of the 08:00–18:00 width picks the hour. */
async function drag(page: Page, job: string, technician: string, date: string, fraction: number) {
  const cell = page.locator(`[data-testid="cell"][data-technician="${technician}"][data-date="${date}"]`);
  const box = (await cell.boundingBox())!;
  await page.locator(`[data-testid="backlog-job"][data-job="${job}"]`).dragTo(cell, { targetPosition: { x: box.width * fraction, y: box.height / 2 } });
}

test.describe('stale state: the job changes between the proposal and Apply', () => {
  test('booked from another tab: the stale ghost is refused and says what happened', async ({ page, context, state }) => {
    await page.goto('/board');
    const p1 = parse(await page.webmcp.callTool('assign_job', { job: 'J-1042', technician: 'Technician 2', when: 'Thursday 13:00' }));
    await expect(ghost(page, 'J-1042')).toBeVisible();

    // The dispatcher's second tab drags J-1042 to Technician 3 at 14:00 and applies that. The first tab is not told.
    const other = await context.newPage();
    await other.goto('/board');
    await drag(other, 'J-1042', 'T-3', '2026-12-10', 0.62);
    await ghost(other, 'J-1042').getByRole('button', { name: 'Apply' }).click();
    await expect(block(other, 'J-1042')).toBeVisible();

    // Back in the first tab, P-1's ghost is stale. Its Apply is refused with what changed.
    await ghost(page, 'J-1042').getByRole('button', { name: 'Apply' }).click();
    const toast = page.getByTestId('toast').filter({ hasText: `Could not apply ${p1.proposal}` });
    await expect(toast).toContainText(`${p1.proposal} was replaced by P-2 (applied)`);
    await expect(toast).toContainText('J-1042 is booked for Technician 3 on Thu 10 Dec, 14:00–16:00');

    const s = await state();
    expect(s.jobs.find((j) => j.id === 'J-1042')).toMatchObject({ status: 'scheduled', technician_id: 'T-3', date: '2026-12-10', start_hour: 14 });
    expect(s.proposals.map((p) => [p.id, p.status])).toEqual([
      [p1.proposal, 'superseded'],
      ['P-2', 'applied'],
    ]);
    expect(s.outbox).toHaveLength(1);
    expect(s.audit.filter((a) => a.action === 'proposal.applied')).toHaveLength(1);
  });

  test('the technician is reported absent: Apply is refused', async ({ page, request, state }) => {
    await page.goto('/board');
    const p1 = parse(await page.webmcp.callTool('assign_job', { job: 'J-1042', technician: 'Technician 2', when: 'Thursday 13:00' }));
    expect((await request.post('/api/absences', { data: { technician: 'Technician 2', date: '2026-12-10', reason: 'sick' } })).ok()).toBe(true);
    const apply = await request.post(`/api/proposals/${p1.proposal}/apply`, { data: { hash: p1.hash } });
    expect(apply.status()).toBe(409);
    expect((await apply.json()).error.message).toContain('Technician 2 is absent on Thu 10 Dec now');
    const s = await state();
    expect(s.jobs.find((j) => j.id === 'J-1042')!.status).toBe('unassigned');
    expect(s.outbox).toEqual([]);
  });

  test('the job is cancelled: Apply is refused', async ({ page, request, state }) => {
    await page.goto('/board');
    const p1 = parse(await page.webmcp.callTool('assign_job', { job: 'J-1042', technician: 'Technician 2', when: 'Thursday 13:00' }));
    expect((await request.post('/api/jobs/J-1042/cancel', { data: { reason: 'Customer called it off' } })).ok()).toBe(true);
    const apply = await request.post(`/api/proposals/${p1.proposal}/apply`, { data: { hash: p1.hash } });
    expect(apply.status()).toBe(409);
    expect((await apply.json()).error.message).toBe(`Proposal ${p1.proposal} was closed because J-1042 was cancelled.`);
    const s = await state();
    expect(s.jobs.find((j) => j.id === 'J-1042')!.status).toBe('cancelled');
    // The customer heard about the cancellation only, never about a booking
    expect(s.outbox.map((o) => o.message)).toEqual(['Your boiler repair (J-1042) is cancelled.']);
  });
});

test('undo: apply a move, then move the job back; board, tool results and audit log agree', async ({ page, state }) => {
  await page.goto('/jobs/1095');
  const before = parse(await page.webmcp.callTool('get_job', {}));
  expect(before.scheduled).toMatchObject({ technician: 'T-4', day: 'Fri 11 Dec', time: '08:00–10:00' });

  await page.goto('/board?week=next');
  const move = parse(await page.webmcp.callTool('reschedule_job', { job: 'J-1095', when: 'Monday 14 Dec 08:00' }));
  await ghost(page, 'J-1095').getByRole('button', { name: 'Apply' }).click();
  await expect(block(page, 'J-1095')).toBeVisible();

  await page.goto('/board');
  const back = parse(await page.webmcp.callTool('reschedule_job', { job: 'J-1095', when: 'Friday 11 Dec 08:00' }));
  expect(back).toMatchObject({ technician: 'T-4', date: '2026-12-11', start: '08:00', end: '10:00', from: { date: '2026-12-14', start: '08:00' } });
  await ghost(page, 'J-1095').getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('[data-testid="cell"][data-technician="T-4"][data-date="2026-12-11"]').locator('[data-testid="job-block"][data-job="J-1095"]')).toBeVisible();

  // The tools read the same state the board shows
  const schedule = parse(await page.webmcp.callTool('get_schedule', { when: 'Friday', technician: 'T-4' }));
  expect(JSON.stringify(schedule)).toContain('J-1095');
  await page.goto('/jobs/1095');
  expect(parse(await page.webmcp.callTool('get_job', {})).scheduled).toEqual(before.scheduled);

  const s = await state();
  expect(s.jobs.find((j) => j.id === 'J-1095')).toMatchObject({ status: 'scheduled', technician_id: 'T-4', date: '2026-12-11', start_hour: 8 });
  expect(s.proposals.map((p) => [p.id, p.status])).toEqual([
    [move.proposal, 'applied'],
    [back.proposal, 'applied'],
  ]);
  // One audit entry per step, in order; the customer heard about both changes, the last one is the current booking
  const applied = s.audit.filter((a) => a.action === 'proposal.applied').map((a) => a.detail);
  expect(applied).toEqual([expect.stringContaining(`${move.proposal}: Move J-1095`), expect.stringContaining(`${back.proposal}: Move J-1095`)]);
  expect(applied[0]).toContain('Mon 14 Dec, 08:00–10:00');
  expect(applied[1]).toContain('Fri 11 Dec, 08:00–10:00');
  expect(s.outbox.map((o) => o.message)).toEqual([expect.stringContaining('Mon 14 Dec, 08:00–10:00'), expect.stringContaining('Fri 11 Dec, 08:00–10:00')]);
});

test.describe('abandoned call: report_absence is filled, then the user does not click Save', () => {
  const INPUT = { technician: 'Technician 3', date: '2026-12-10', reason: 'sick' };

  /** Wrapped in an object: an async function returning the bare promise would wait for the call itself. */
  async function startCall(page: Page): Promise<{ call: Promise<unknown> }> {
    await page.goto('/team');
    const call = page.webmcp.callTool('report_absence', INPUT);
    call.catch(() => undefined); // judged by settled()
    const save = page.getByTestId('report-absence').getByRole('button', { name: 'Save absence' });
    await expect.poll(() => save.evaluate((b) => b.matches(':tool-submit-active'))).toBe(true);
    return { call };
  }

  /** After an abandoned call, the next one works: fill, Save, result. */
  async function nextCallWorks(page: Page, state: () => Promise<any>) {
    await page.goto('/team');
    const call = page.webmcp.callTool('report_absence', INPUT);
    const save = page.getByTestId('report-absence').getByRole('button', { name: 'Save absence' });
    await expect.poll(() => save.evaluate((b) => b.matches(':tool-submit-active'))).toBe(true);
    await save.click();
    expect(parse(await call)).toMatchObject({ technician: 'T-3', date: '2026-12-10', reason: 'sick' });
    expect((await state()).absences.filter((a: any) => a.technician_id === 'T-3' && a.date === '2026-12-10')).toHaveLength(1);
  }

  test('the user goes to another page: the call ends with an error, nothing is saved', async ({ page, state }) => {
    const before = (await state()).absences.length;
    const { call } = await startCall(page);
    await page.getByRole('link', { name: 'Board', exact: true }).click();
    await expect(page).toHaveURL(/\/board$/);
    const outcome = await settled(call);
    expect(outcome, 'the call must not hang').not.toBe('still pending');
    if (outcome !== 'still pending') expect(outcome.error).toContain('AbortError: Tool execution aborted');
    expect((await state()).absences).toHaveLength(before);
    await nextCallWorks(page, state);
  });

  test('the user reloads the page: the call ends with an error, nothing is saved', async ({ page, state }) => {
    const before = (await state()).absences.length;
    const { call } = await startCall(page);
    await page.reload();
    const outcome = await settled(call);
    expect(outcome, 'the call must not hang').not.toBe('still pending');
    // The page that held the call is gone; Playwright reports it as a destroyed execution context
    if (outcome !== 'still pending') expect(outcome.error).toMatch(/aborted|context was destroyed/i);
    expect((await state()).absences).toHaveLength(before);
    await nextCallWorks(page, state);
  });

  test('the user clicks Cancel: the call ends with an error, the form is empty, nothing is saved', async ({ page, state }) => {
    const before = (await state()).absences.length;
    const { call } = await startCall(page);
    const form = page.getByTestId('report-absence');
    await form.getByRole('button', { name: 'Cancel' }).click();
    const outcome = await settled(call);
    expect(outcome, 'the call must not hang').not.toBe('still pending');
    if (outcome !== 'still pending') expect(outcome.error).toContain('AbortError: Tool execution aborted');
    await expect(form.locator('select[name="technician"]')).toHaveValue('');
    await expect(form.getByRole('button', { name: 'Cancel' })).toBeHidden();
    expect((await state()).absences).toHaveLength(before);
    // The audit log and a toast show the cancel (the page reports it: Chrome 159 fires no toolcancel on a reset)
    await expect(page.getByTestId('toast').filter({ hasText: 'report_absence cancelled' })).toContainText('Nothing was saved.');
    await expect.poll(async () => (await state()).audit.filter((a) => a.action === 'report_absence · cancel')).toHaveLength(1);
    await nextCallWorks(page, state);
  });
});

test.describe('double apply: one proposal, two clicks', () => {
  test('two concurrent Apply requests: applied once, the other says "already applied"', async ({ page, request, state }) => {
    await page.goto('/board');
    const p1 = parse(await page.webmcp.callTool('assign_job', { job: 'J-1042', technician: 'Technician 2', when: 'Thursday 13:00' }));
    const responses = await Promise.all([1, 2, 3].map(() => request.post(`/api/proposals/${p1.proposal}/apply`, { data: { hash: p1.hash } })));
    expect(responses.map((r) => r.status()).sort()).toEqual([200, 409, 409]);
    for (const r of responses.filter((x) => x.status() === 409))
      expect((await r.json()).error.message).toBe(`Proposal ${p1.proposal} is already applied: J-1042 is booked for Technician 2 on Thu 10 Dec, 13:00–15:00. Nothing changed.`);
    // A late retry gets the same answer
    const again = await request.post(`/api/proposals/${p1.proposal}/apply`, { data: { hash: p1.hash } });
    expect(again.status()).toBe(409);
    const s = await state();
    expect(s.proposals.map((p) => p.status)).toEqual(['applied']);
    expect(s.outbox).toHaveLength(1);
    expect(s.audit.filter((a) => a.action === 'proposal.applied')).toHaveLength(1);
  });

  test('a double click on Apply books once', async ({ page, state }) => {
    await page.goto('/board');
    await page.webmcp.callTool('assign_job', { job: 'J-1042', technician: 'Technician 2', when: 'Thursday 13:00' });
    await ghost(page, 'J-1042').getByRole('button', { name: 'Apply' }).dblclick();
    await expect(block(page, 'J-1042')).toBeVisible();
    await expect(page.getByTestId('toast').filter({ hasText: 'Applied P-1' })).toHaveCount(1);
    const s = await state();
    expect(s.outbox).toHaveLength(1);
    expect(s.audit.filter((a) => a.action === 'proposal.applied')).toHaveLength(1);
  });

  test('Reject after Apply changes nothing', async ({ page, request, state }) => {
    await page.goto('/board');
    const p1 = parse(await page.webmcp.callTool('assign_job', { job: 'J-1042', technician: 'Technician 2', when: 'Thursday 13:00' }));
    expect((await request.post(`/api/proposals/${p1.proposal}/apply`, { data: { hash: p1.hash } })).status()).toBe(200);
    const reject = await request.post(`/api/proposals/${p1.proposal}/reject`);
    expect(reject.status()).toBe(409);
    expect((await reject.json()).error.message).toContain('already applied');
    expect((await state()).proposals[0]!.status).toBe('applied');
  });
});

test('rediscovery: browser back and forward re-register the page tools, and toolchange fires', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __toolchanges: number };
    w.__toolchanges = 0;
    (document as unknown as { modelContext?: EventTarget }).modelContext?.addEventListener('toolchange', () => w.__toolchanges++);
  });
  const changes = () => page.evaluate(() => (window as unknown as { __toolchanges: number }).__toolchanges);
  const expectTools = async (expected: string[]) => {
    await toolsReady(page);
    await expect.poll(() => toolNames(page)).toEqual(expected);
  };

  await page.goto('/board');
  await expectTools(BOARD_TOOLS);
  // Client-side navigation (the header link), as a dispatcher moves around
  let seen = await changes();
  await page.getByRole('link', { name: 'Team', exact: true }).click();
  await expect(page).toHaveURL(/\/team$/);
  await expectTools(TEAM_TOOLS);
  await expect.poll(changes).toBeGreaterThan(seen);

  seen = await changes();
  await page.goBack();
  await expect(page).toHaveURL(/\/board$/);
  await expectTools(BOARD_TOOLS);
  await expect.poll(changes).toBeGreaterThan(seen);
  // The tools work after the round trip
  expect(parse(await page.webmcp.callTool('find_free_slots', { skill: 'gas', hours: 2, when: 'Thursday afternoon' })).slots).toHaveLength(3);

  seen = await changes();
  await page.goForward();
  await expect(page).toHaveURL(/\/team$/);
  await expectTools(TEAM_TOOLS);
  await expect.poll(changes).toBeGreaterThan(seen);
  const util = await page.webmcp.callTool('get_utilization', { team: 'South', period: 'next week' });
  expect(text(util)).toContain('25');
});
