// Tool surface per route and role: exact names, annotations, schemas and Chrome's budgets.
import { expect, signInAs, test, toolNames } from './fixtures';

const DISPATCHER: Record<string, string[]> = {
  '/board': ['assign_job', 'find_free_slots', 'get_schedule', 'reschedule_job'],
  '/jobs': ['search_jobs'],
  '/jobs/1042': ['cancel_job', 'find_free_slots', 'get_job'],
  '/team': ['get_utilization', 'report_absence'],
  '/audit': [],
};

// The viewer role: read-only tools only; write tools are not registered at all.
const VIEWER: Record<string, string[]> = {
  '/board': ['find_free_slots', 'get_schedule'],
  '/jobs': ['search_jobs'],
  '/jobs/1042': ['find_free_slots', 'get_job'],
  '/team': ['get_utilization'],
  '/audit': [],
};

const READ_ONLY = ['get_schedule', 'find_free_slots', 'search_jobs', 'get_job', 'get_utilization'];
const UNTRUSTED = ['search_jobs', 'get_job'];

for (const [route, expected] of Object.entries(DISPATCHER)) {
  test(`dispatcher: ${route} exposes exactly ${expected.join(', ') || 'no tools'}`, async ({ page }) => {
    await page.goto(route);
    expect(await toolNames(page)).toEqual(expected);
  });
}

for (const [route, expected] of Object.entries(VIEWER)) {
  test(`viewer: ${route} exposes exactly ${expected.join(', ') || 'no tools'}`, async ({ page, context, baseURL }) => {
    await signInAs(context, baseURL!, 'viewer');
    await page.goto(route);
    expect(await toolNames(page)).toEqual(expected);
  });
}

test('annotations: read-only, untrusted content, consequential', async ({ page }) => {
  const seen = new Map<string, { readOnly?: boolean; consequential?: boolean; untrustedContent?: boolean } | undefined>();
  for (const route of ['/board', '/jobs', '/jobs/1042', '/team']) {
    await page.goto(route);
    for (const tool of await page.webmcp.tools()) seen.set(tool.name, tool.annotations);
  }
  for (const name of READ_ONLY) {
    expect(seen.get(name)?.readOnly, `${name} readOnly`).toBe(true);
    expect(seen.get(name)?.consequential ?? false, `${name} consequential`).toBe(false);
  }
  for (const name of UNTRUSTED) expect(seen.get(name)?.untrustedContent, `${name} untrustedContent`).toBe(true);
  expect(seen.get('find_free_slots')?.untrustedContent ?? false).toBe(false);
  // Proposals change nothing until the dispatcher applies them: no annotation
  for (const name of ['assign_job', 'reschedule_job']) {
    expect(seen.get(name)?.readOnly ?? false, `${name} readOnly`).toBe(false);
    expect(seen.get(name)?.consequential ?? false, `${name} consequential`).toBe(false);
  }
  expect(seen.get('cancel_job')?.consequential).toBe(true);
  expect(seen.get('cancel_job')?.readOnly ?? false).toBe(false);
});

test('schemas: find_free_slots as on slide 11, required fields and enums', async ({ page }) => {
  await page.goto('/board');
  const board = Object.fromEntries((await page.webmcp.tools()).map((t) => [t.name, t]));
  const slots = board.find_free_slots!;
  expect(slots.description).toBe('Find open technician slots for a job.');
  expect(slots.inputSchema).toEqual({
    type: 'object',
    properties: {
      skill: { type: 'string', enum: ['electrical', 'gas', 'hvac'] },
      hours: { type: 'number', description: 'Job length in hours' },
      when: { type: 'string', description: 'e.g. "Thursday afternoon"' },
    },
    required: ['skill', 'hours'],
  });
  expect([...(board.assign_job!.inputSchema as any).required].sort()).toEqual(['job', 'technician']);
  expect([...(board.reschedule_job!.inputSchema as any).required].sort()).toEqual(['job', 'when']);

  await page.goto('/jobs/1042');
  const job = Object.fromEntries((await page.webmcp.tools()).map((t) => [t.name, t.inputSchema as any]));
  expect([...job.cancel_job.required].sort()).toEqual(['job', 'reason']);

  await page.goto('/team');
  const team = Object.fromEntries((await page.webmcp.tools()).map((t) => [t.name, t.inputSchema as any]));
  // Declarative form: the browser builds the schema from the form
  expect(Object.keys(team.report_absence.properties).sort()).toEqual(['date', 'reason', 'technician']);
  expect(team.report_absence.properties.reason.enum ?? team.report_absence.properties.reason.oneOf?.map((o: any) => o.const)).toEqual(['sick', 'training']);
  expect(team.report_absence.properties.reason.description).toBe('Why the technician is out');
});

test("budgets: names ≤ 30, tool descriptions ≤ 500, parameter descriptions ≤ 150 (Chrome's recommendations)", async ({ page }) => {
  for (const route of ['/board', '/jobs', '/jobs/1042', '/team']) {
    await page.goto(route);
    for (const tool of await page.webmcp.tools()) {
      expect(tool.name.length, tool.name).toBeLessThanOrEqual(30);
      expect(tool.name, tool.name).toMatch(/^[a-z]+_[a-z_]+$/);
      expect((tool.description ?? '').length, `${tool.name} description`).toBeLessThanOrEqual(500);
      for (const [param, schema] of Object.entries(((tool.inputSchema as any)?.properties ?? {}) as Record<string, any>)) {
        expect(param.length, `${tool.name}.${param}`).toBeLessThanOrEqual(30);
        expect((schema.description ?? '').length, `${tool.name}.${param} description`).toBeLessThanOrEqual(150);
      }
    }
  }
});

test('slide 17: tools follow the page and the role', async ({ page }) => {
  await page.goto('/board');
  await expect(page.getByTestId('tool-badge')).toContainText('4 tools');
  await page.getByRole('link', { name: 'Jobs', exact: true }).click();
  await page.waitForURL('**/jobs');
  await expect.poll(() => toolNames(page)).toEqual(['search_jobs']);
  await page.goto('/jobs/1042');
  await expect(page.getByTestId('tool-badge')).toContainText('3 tools');

  // Switching to viewer re-registers: only read-only tools are left
  await page.getByRole('radio', { name: 'viewer' }).click();
  await expect.poll(() => toolNames(page)).toEqual(['find_free_slots', 'get_job']);
  await expect(page.getByTestId('tool-badge')).toContainText('2 tools');
  await page.getByRole('radio', { name: 'dispatcher' }).click();
  await expect.poll(() => toolNames(page)).toEqual(['cancel_job', 'find_free_slots', 'get_job']);
});
