// The seed is deterministic (APP_TODAY=2026-12-09); the benchmark's expected answers depend on it.
import { expect, test } from './fixtures';

test('seed: the jobs the demos and the benchmark rely on', async ({ state, request }) => {
  const s = await state();
  expect(s.jobs).toHaveLength(158);
  expect(s.proposals).toEqual([]);
  expect(s.outbox).toEqual([]);
  expect(s.audit).toEqual([]);
  expect(s.jobs.filter((j) => j.status === 'cancelled')).toHaveLength(3);
  expect(s.jobs.find((j) => j.id === 'J-1042')).toMatchObject({ status: 'unassigned', skill: 'gas', hours: 2, priority: 'urgent' });
  expect(s.jobs.find((j) => j.id === 'J-1077')).toMatchObject({ status: 'scheduled', technician_id: 'T-6', date: '2026-12-09', start_hour: 13 });
  expect(s.jobs.find((j) => j.id === 'J-1088')).toMatchObject({ status: 'scheduled', technician_id: 'T-2', date: '2026-12-17', start_hour: 9 });
  expect(s.absences.map((a) => `${a.technician_id} ${a.date} ${a.reason}`)).toEqual(['T-6 2026-12-15 training', 'T-1 2026-12-17 training']);

  // Task 1: urgent jobs still unassigned this week
  const urgent = await (await request.get('/api/jobs?status=unassigned&priority=urgent&when=this week')).json();
  expect(urgent.total).toBe(3);
  // Task 3: earliest 2-hour gas slot in the North this week
  const slots = await (await request.get('/api/slots?skill=gas&hours=2&when=this week')).json();
  expect(slots.slots.find((x: any) => x.region === 'North')).toMatchObject({ technician: 'T-1', day: 'Thu 10 Dec', from: '10:00' });
  // Task 4: a qualified technician is free on Thursday afternoon for J-1042
  const j1042 = await (await request.get('/api/slots?job=J-1042&when=Thursday afternoon')).json();
  expect(j1042.slots.length).toBeGreaterThan(0);
  // Task 5: Technician 4 on Friday 08–10 and 13–16, nothing on Monday next week
  const t4 = s.jobs.filter((j) => j.technician_id === 'T-4' && j.status === 'scheduled').sort((a, b) => a.start_hour! - b.start_hour!);
  expect(t4.filter((j) => j.date === '2026-12-11').map((j) => [j.id, j.start_hour, j.hours])).toEqual([['J-1095', 8, 2], ['J-1027', 13, 3]]);
  expect(t4.filter((j) => j.date === '2026-12-14')).toEqual([]);
  // Task 7: Technician 5's Friday jobs each have exactly one qualified, free replacement
  const t5 = s.jobs.filter((j) => j.technician_id === 'T-5' && j.date === '2026-12-11' && j.status === 'scheduled').sort((a, b) => a.start_hour! - b.start_hour!);
  expect(t5.map((j) => [j.id, j.skill, j.start_hour, j.hours])).toEqual([['J-1020', 'gas', 9, 2], ['J-1094', 'electrical', 13, 2]]);
  for (const [skill, window, who] of [['gas', '09:00-11:00', 'T-7'], ['electrical', '13:00-15:00', 'T-8']] as const) {
    const r = await (await request.get(`/api/slots?skill=${skill}&hours=2&when=Friday ${window}`)).json();
    expect(r.slots.map((x: any) => x.technician)).toEqual([who]);
  }
  // Task 8: the South team's utilization next week
  const south = await (await request.get('/api/utilization?team=South&period=next week')).json();
  expect(south.utilization_pct).toBe(25);
  // Task 9: notes that mention an access code
  const codes = await (await request.get('/api/jobs?query=access code')).json();
  expect(codes.jobs.map((j: any) => j.job).sort()).toEqual(['J-1043', 'J-1082', 'J-1143', 'J-1155']);
});

test('seed: Technician 6 has the most free hours on Thursday', async ({ request }) => {
  const day = await (await request.get('/api/schedule?when=Thursday')).json();
  const free = day.technicians.map((t: any) => [t.technician, t.free_h]).sort((a: any, b: any) => b[1] - a[1]);
  expect(free[0]).toEqual(['T-6', 7]);
  expect(free[1][1]).toBeLessThan(7);
});
