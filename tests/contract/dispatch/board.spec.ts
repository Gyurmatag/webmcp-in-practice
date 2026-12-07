// /board: get_schedule, find_free_slots, and the proposal tools (assign_job, reschedule_job).
// A proposal is a ghost block; only the dispatcher's Apply changes the schedule and tells the customer.
import { expect, signInAs, test, text } from './fixtures';

test('find_free_slots (slide 12): gas, 2 h, Thursday afternoon lights up three slots', async ({ page }) => {
  await page.goto('/board');
  const result = (await page.webmcp.callTool('find_free_slots', { skill: 'gas', hours: 2, when: 'Thursday afternoon' })) as any;
  expect(result.when).toBe('Thu 10 Dec, 12:00–18:00');
  expect(result.slots.map((s: any) => `${s.technician} ${s.day} ${s.from}–${s.to}`)).toEqual([
    'T-2 Thu 10 Dec 13:00–17:00',
    'T-3 Thu 10 Dec 14:00–18:00',
    'T-7 Thu 10 Dec 15:00–18:00',
  ]);
  await expect(page.getByTestId('free-slot')).toHaveCount(3);
  await expect(page.getByTestId('row-T-2').getByTestId('free-slot')).toBeVisible();
  await expect(page.getByTestId('slots-panel')).toContainText('Technician 3');
});

test('find_free_slots: invalid input returns an error the agent can act on', async ({ page }) => {
  await page.goto('/board');
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ skill: 'plumbing', hours: 2 }, /skill/i],
    [{ skill: 'gas', hours: 0 }, /hours/i],
    [{ skill: 'gas', hours: 2, when: 'Saturday' }, /Monday to Friday/],
    [{ skill: 'gas', hours: 2, when: 'whenever suits' }, /e\.g\.|for example|try/i],
  ];
  for (const [input, message] of cases) {
    const result = await page.webmcp.callTool('find_free_slots', input);
    expect(result.isError, JSON.stringify(input)).toBe(true);
    expect(text(result)).toMatch(message);
  }
});

test('get_schedule: one day, booked and free hours, paginated jobs', async ({ page }) => {
  await page.goto('/board');
  const first = (await page.webmcp.callTool('get_schedule', { when: 'Thursday' })) as any;
  expect(first.technicians).toHaveLength(8);
  const t6 = first.technicians.find((t: any) => t.technician === 'T-6');
  expect(t6.free_h).toBe(7);
  expect(Math.max(...first.technicians.map((t: any) => t.free_h))).toBe(7);
  expect(first.jobs.length).toBeLessThanOrEqual(15);
  expect(first.next_page_token).toBeTruthy();
  const second = (await page.webmcp.callTool('get_schedule', { when: 'Thursday', page_token: first.next_page_token })) as any;
  expect(second.jobs[0]).not.toEqual(first.jobs[0]);

  const bad = await page.webmcp.callTool('get_schedule', { when: 'Thursday', page_token: 'nope' });
  expect(bad.isError).toBe(true);
  expect(JSON.stringify(first).length).toBeLessThanOrEqual(3000);
});

test('assign_job creates a ghost block; nothing changes until the dispatcher clicks Apply', async ({ page, state }) => {
  await page.goto('/board');
  const proposal = (await page.webmcp.callTool('assign_job', { job: 'J-1042', technician: 'Technician 2', when: 'Thursday 13:00' })) as any;
  expect(proposal).toMatchObject({ status: 'open', kind: 'assign', job: 'J-1042', technician: 'T-2', date: '2026-12-10', start: '13:00', end: '15:00' });
  expect(proposal.hash).toMatch(/^[0-9a-f]{64}$/);

  const ghost = page.locator('[data-testid="ghost-block"][data-job="J-1042"]');
  await expect(ghost).toBeVisible();
  let s = await state();
  expect(s.jobs.find((j) => j.id === 'J-1042')).toMatchObject({ status: 'unassigned', technician_id: null });
  expect(s.proposals).toEqual([expect.objectContaining({ job_id: 'J-1042', status: 'open', created_by: expect.stringContaining('assistant') })]);
  expect(s.outbox).toEqual([]);

  await ghost.getByRole('button', { name: 'Apply' }).click();
  await expect(ghost).toHaveCount(0);
  await expect(page.locator('[data-testid="job-block"][data-job="J-1042"]')).toBeVisible();
  s = await state();
  expect(s.jobs.find((j) => j.id === 'J-1042')).toMatchObject({ status: 'scheduled', technician_id: 'T-2', date: '2026-12-10', start_hour: 13 });
  expect(s.proposals[0]!.status).toBe('applied');
  expect(s.outbox).toHaveLength(1);
  expect(s.audit.map((a) => a.action)).toEqual(expect.arrayContaining(['assign_job', 'proposal.created', 'proposal.applied']));
});

test('assign_job: "Thursday afternoon" takes the earliest fit; a second call replaces the open proposal', async ({ page, state }) => {
  await page.goto('/board');
  const first = (await page.webmcp.callTool('assign_job', { job: '1042', technician: 'T-3', when: 'Thursday afternoon' })) as any;
  expect(first).toMatchObject({ technician: 'T-3', date: '2026-12-10', start: '14:00' });
  const second = (await page.webmcp.callTool('assign_job', { job: 'J-1042', technician: 'T-2', when: 'Thursday afternoon' })) as any;
  expect(second).toMatchObject({ technician: 'T-2', start: '13:00' });
  await expect(page.locator('[data-testid="ghost-block"][data-job="J-1042"]')).toHaveCount(1);
  expect((await state()).proposals.map((p) => [p.technician_id, p.status])).toEqual([
    ['T-3', 'superseded'],
    ['T-2', 'open'],
  ]);
});

test('assign_job refuses what the dispatcher could not apply', async ({ page, state }) => {
  await page.goto('/board');
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ job: 'J-0000', technician: 'T-1' }, /No job J-0000/],
    [{ job: 'J-1042', technician: 'Technician 4', when: 'Thursday afternoon' }, /not gas-certified.*Technician 1/],
    [{ job: 'J-1042', technician: 'T-9' }, /Technician/],
    [{ job: 'J-1042', technician: 'T-2', when: 'Thursday 09:00' }, /busy|not free|overlap/i],
    [{ job: 'J-1042', technician: 'T-2', when: 'Saturday' }, /Monday to Friday/],
    [{ job: 'J-1042', technician: 'T-2', when: 'Monday 7 Dec 10:00' }, /past/i],
    [{ job: 'J-1077', technician: 'T-6' }, /already|scheduled|reschedule/i],
  ];
  for (const [input, message] of cases) {
    const result = await page.webmcp.callTool('assign_job', input);
    expect(result.isError, JSON.stringify(input)).toBe(true);
    expect(text(result), JSON.stringify(input)).toMatch(message);
  }
  expect((await state()).proposals).toEqual([]);
});

test("reschedule_job: Technician 4's Friday jobs to Monday, same times, one proposal each", async ({ page, state }) => {
  await page.goto('/board');
  for (const job of ['J-1095', 'J-1027']) {
    const result = (await page.webmcp.callTool('reschedule_job', { job, when: 'Monday next week, same time' })) as any;
    if (result.isError) {
      // Free text the parser does not take must say what to send instead; then send an exact time
      expect(text(result)).toMatch(/e\.g\.|for example|try/i);
    }
  }
  await page.webmcp.callTool('reschedule_job', { job: 'J-1095', when: 'Monday 14 Dec 08:00' });
  await page.webmcp.callTool('reschedule_job', { job: 'J-1027', when: '2026-12-14 13:00' });
  const open = (await state()).proposals.filter((p) => p.status === 'open');
  expect(open.map((p) => [p.job_id, p.technician_id, p.date, p.start_hour, p.end_hour])).toEqual([
    ['J-1095', 'T-4', '2026-12-14', 8, 10],
    ['J-1027', 'T-4', '2026-12-14', 13, 16],
  ]);
  // Next week's board shows the ghost blocks; the jobs stay on Friday until applied
  await page.goto('/board?week=next');
  await expect(page.getByTestId('ghost-block')).toHaveCount(2);
  expect((await state()).jobs.find((j) => j.id === 'J-1095')).toMatchObject({ date: '2026-12-11', start_hour: 8 });
});

test('Reject closes the proposal without touching the job', async ({ page, state }) => {
  await page.goto('/board');
  await page.webmcp.callTool('assign_job', { job: 'J-1042', technician: 'T-2', when: 'Thursday 13:00' });
  await page.locator('[data-testid="ghost-block"][data-job="J-1042"]').getByRole('button', { name: 'Reject' }).click();
  await expect(page.getByTestId('ghost-block')).toHaveCount(0);
  const s = await state();
  expect(s.proposals[0]!.status).toBe('rejected');
  expect(s.jobs.find((j) => j.id === 'J-1042')!.status).toBe('unassigned');
  expect(s.outbox).toEqual([]);
});

test('apply is bound to the proposal hash and to the dispatcher', async ({ page, request, state }) => {
  await page.goto('/board');
  const proposal = (await page.webmcp.callTool('assign_job', { job: 'J-1042', technician: 'T-2', when: 'Thursday 13:00' })) as any;
  const wrong = await request.post(`/api/proposals/${proposal.proposal}/apply`, { data: { hash: '0'.repeat(64) } });
  expect(wrong.status()).toBe(409);
  expect((await state()).proposals[0]!.status).toBe('open');

  const viewer = await request.post(`/api/proposals/${proposal.proposal}/apply`, {
    data: { hash: proposal.hash },
    headers: { cookie: 'dispatch_session=demo-viewer' },
  });
  expect(viewer.status()).toBe(403);
  expect((await state()).jobs.find((j) => j.id === 'J-1042')!.status).toBe('unassigned');
});

test('drag and drop from the backlog creates the same kind of proposal', async ({ page, state }) => {
  await page.goto('/board');
  const cell = page.locator('[data-testid="cell"][data-technician="T-2"][data-date="2026-12-10"]');
  const box = (await cell.boundingBox())!;
  // 08:00–18:00 across the cell: 55 % of the width is 13:xx, the drop snaps to 13:00
  await page.locator('[data-testid="backlog-job"][data-job="J-1042"]').dragTo(cell, { targetPosition: { x: box.width * 0.55, y: box.height / 2 } });
  await expect(page.locator('[data-testid="ghost-block"][data-job="J-1042"]')).toBeVisible();
  const [p] = (await state()).proposals;
  expect(p).toMatchObject({ job_id: 'J-1042', technician_id: 'T-2', date: '2026-12-10', start_hour: 13, status: 'open', created_by: 'Dispatcher 1' });
});

test('viewer: no write tools, and the server refuses writes', async ({ page, context, baseURL, request }) => {
  await signInAs(context, baseURL!, 'viewer');
  await page.goto('/board');
  await expect(page.webmcp.callTool('assign_job', { job: 'J-1042', technician: 'T-2' })).rejects.toThrow();
  const direct = await request.post('/api/proposals', {
    data: { kind: 'assign', job: 'J-1042', technician: 'T-2', when: 'Thursday 13:00' },
    headers: { cookie: 'dispatch_session=demo-viewer' },
  });
  expect(direct.status()).toBe(403);
  // Read-only tools still work
  const slots = (await page.webmcp.callTool('find_free_slots', { skill: 'gas', hours: 2, when: 'Thursday afternoon' })) as any;
  expect(slots.slots).toHaveLength(3);
});
