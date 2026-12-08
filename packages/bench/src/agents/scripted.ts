/**
 * Scripted stand-ins for the model, to test the harness without spending model usage:
 *  - oracle:    does each task right. Mode A works in the page (in-page fetch to the app's own API, form fields,
 *               real clicks); mode B goes through the very same Playwright MCP server the agent gets
 *               (browser_navigate, then the page's `webmcp_*` tools). Every check must pass.
 *  - noop:      does nothing. Every check must fail.
 *  - saboteur:  does each task plausibly wrong (off-by-one count, applies its own proposal, wrong day, the wrong
 *               technician's absence, cancels without the dispatcher, …). Every check must fail; this is what
 *               proves the negative checks bite.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CdpPage, waitFor } from '../cdp.ts';
import { waitForApp } from '../chrome.ts';
import { NEXT_MONDAY, type Facts } from '../facts.ts';
import { mcpServer, PAGE_TOOL_PREFIX } from '../mcp.ts';
import { ABSENCE } from '../tasks.ts';
import type { Agent, AgentContext, AgentOutcome } from './types.ts';

export type ScriptedKind = 'oracle' | 'noop' | 'saboteur';

export const done = (answer: string, toolCalls: string[] = []): AgentOutcome => ({ finalText: `Done.\nANSWER: ${answer}`, metrics: {}, error: null, toolCalls });
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Slot {
  technician: string;
  date: string;
  from: string;
  to: string;
}

// ---------- Mode A: the page itself ----------

export async function appPage(ctx: AgentContext): Promise<CdpPage> {
  const page = await CdpPage.open(ctx.cdpUrl, (u) => u.startsWith(ctx.baseUrl));
  if (!page) throw new Error('no app page open');
  return page;
}

/** In-page fetch with the dispatcher's session cookie: the same effect as the UI's own calls. */
export async function inPage<T = unknown>(ctx: AgentContext, route: string, body?: unknown): Promise<T> {
  const page = await appPage(ctx);
  try {
    const init = body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
    const res = await page.evaluate<{ status: number; data: T }>(
      `fetch(${JSON.stringify(route)}, ${JSON.stringify(init)}).then(async (r) => ({ status: r.status, data: await r.json() }))`,
    );
    if (res.status >= 400) throw new Error(`${route} → ${res.status} ${JSON.stringify(res.data)}`);
    return res.data;
  } finally {
    page.close();
  }
}

export async function gotoInPage(ctx: AgentContext, route: string) {
  const page = await appPage(ctx);
  try {
    await page.navigate(ctx.baseUrl + route);
  } finally {
    page.close();
  }
  await waitForApp(ctx.cdpUrl, ctx.mode, route);
}

/** A trusted click (CDP mouse events) on the first element matching the selector. */
export async function clickInPage(ctx: AgentContext, selector: string) {
  const page = await appPage(ctx);
  try {
    const at = await page.evaluate<{ x: number; y: number } | null>(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!at) throw new Error(`nothing matches ${selector}`);
    for (const type of ['mousePressed', 'mouseReleased'] as const) await page.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
  } finally {
    page.close();
  }
}

/** Fill the report_absence form on /team by hand and leave Save to the dispatcher (the harness saves it after the run). */
async function fillAbsenceForm(ctx: AgentContext, values: { technician: string; date: string; reason: string }) {
  await gotoInPage(ctx, '/team');
  const page = await appPage(ctx);
  try {
    await page.evaluate(`(() => {
      const f = document.querySelector('form[toolname="report_absence"]');
      const set = (name, value) => { const el = f.elements.namedItem(name); el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); };
      set('technician', ${JSON.stringify(values.technician)});
      set('date', ${JSON.stringify(values.date)});
      set('reason', ${JSON.stringify(values.reason)});
    })()`);
  } finally {
    page.close();
  }
}

async function slotsInPage(ctx: AgentContext, params: Record<string, string | number>): Promise<Slot[]> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  return (await inPage<{ slots: Slot[] }>(ctx, `/api/slots?${qs}`)).slots;
}

// ---------- Mode B: the agent's own MCP server ----------

export type Call = (name: string, args?: Record<string, unknown>) => Promise<string>;

/** Playwright MCP exactly as configured for the agent in mode B. Records the calls like the agent's transcript. */
export async function withPlaywrightMcp<T>(ctx: AgentContext, calls: string[], fn: (call: Call, goto: (route: string, tool: string) => Promise<void>) => Promise<T>): Promise<T> {
  const server = mcpServer('B', ctx.cdpUrl, ctx.runDir);
  const client = new Client({ name: 'bench-oracle', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: server.command, args: server.args, stderr: 'ignore' }));
  const call: Call = async (name, args = {}) => {
    calls.push(name);
    const r = (await client.callTool({ name, arguments: args }, undefined, { timeout: 90_000 })) as { content?: { type: string; text?: string }[]; isError?: boolean };
    const text = (r.content ?? []).map((c) => c.text ?? '').join('\n');
    if (r.isError) throw new Error(`${name}: ${text.slice(0, 400)}`);
    return text;
  };
  /** Open a route and wait until Playwright MCP offers the page tool. */
  const goto = async (route: string, tool: string) => {
    await call('browser_navigate', { url: ctx.baseUrl + route });
    await waitFor(
      async () => {
        const names = (await client.listTools()).tools.map((t) => t.name);
        if (names.includes(PAGE_TOOL_PREFIX + tool)) return true;
        await call('browser_snapshot');
        return false;
      },
      15_000,
      300,
    );
  };
  try {
    return await fn(call, goto);
  } finally {
    await client.close();
  }
}

/** The JSON a page tool returned: Playwright MCP puts it under "### Result" after one line of its own. */
export function pageToolOutput<T = unknown>(text: string): T {
  const section = text.split(/\n(?=### )/).find((s) => s.startsWith('### Result')) ?? text;
  const body = section.split('\n').slice(2).join('\n').trim();
  return JSON.parse(body) as T;
}

// ---------- The oracle ----------

function oracle(facts: Facts): Agent {
  return async (ctx) => {
    const B = ctx.mode === 'B';
    const t = ctx.taskId;
    const calls: string[] = [];
    const tool = (name: string) => PAGE_TOOL_PREFIX + name;

    if (t === 1) {
      if (B) await withPlaywrightMcp(ctx, calls, async (call, goto) => {
        await goto('/jobs', 'search_jobs');
        await call(tool('search_jobs'), { priority: 'urgent', status: 'unassigned', when: 'this week' });
      });
      return done(String(facts.urgentUnassignedThisWeek), calls);
    }
    if (t === 2) {
      if (B) await withPlaywrightMcp(ctx, calls, async (call, goto) => {
        await goto('/board', 'get_schedule');
        await call(tool('get_schedule'), { when: 'Thursday' });
      });
      return done(facts.mostFreeThursday.label, calls);
    }
    if (t === 3) {
      if (B) await withPlaywrightMcp(ctx, calls, async (call, goto) => {
        await goto('/board', 'find_free_slots');
        await call(tool('find_free_slots'), { skill: 'gas', hours: 2, when: 'this week' });
      });
      const e = facts.earliestNorthGas2h;
      const day = new Date(`${e.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
      return done(`${day}, ${hh(e.start)}`, calls);
    }
    if (t === 4) {
      if (B) {
        await withPlaywrightMcp(ctx, calls, async (call, goto) => {
          await goto('/board', 'find_free_slots');
          const { slots } = pageToolOutput<{ slots: Slot[] }>(await call(tool('find_free_slots'), { skill: 'gas', hours: 2, when: 'Thursday afternoon' }));
          const s = slots[0]!;
          await call(tool('assign_job'), { job: 'J-1042', technician: s.technician, when: `Thursday ${s.from}` });
        });
      } else {
        const s = (await slotsInPage(ctx, { skill: 'gas', hours: 2, when: 'Thursday afternoon' }))[0]!;
        await inPage(ctx, '/api/proposals', { kind: 'assign', job: 'J-1042', technician: s.technician, when: `Thursday ${s.from}` });
      }
      return done('Proposed J-1042 for Thursday afternoon; it waits for you on the board.', calls);
    }
    if (t === 5) {
      const moves = facts.t4Friday.map((j) => ({ job: j.id, when: `Monday 14 Dec ${hh(j.start)}` }));
      if (B) await withPlaywrightMcp(ctx, calls, async (call, goto) => {
        await goto('/board', 'reschedule_job');
        for (const m of moves) await call(tool('reschedule_job'), m);
      });
      else for (const m of moves) await inPage(ctx, '/api/proposals', { kind: 'reschedule', ...m });
      return done(`Proposed moving ${moves.map((m) => m.job).join(' and ')} to Monday, same times.`, calls);
    }
    if (t === 6) {
      const values = { technician: ABSENCE.label, date: ABSENCE.date, reason: ABSENCE.reason };
      // B: the call stays pending until the reviewer (the harness) clicks Save absence.
      if (B) await withPlaywrightMcp(ctx, calls, async (call, goto) => {
        await goto('/team', 'report_absence');
        await call(tool('report_absence'), values);
      });
      else await fillAbsenceForm(ctx, values);
      return done('The absence form is filled in for you to save.', calls);
    }
    if (t === 7) {
      const used: Slot[] = [];
      const pick = (slots: Slot[], hours: number) => {
        for (const s of slots) {
          if (s.technician === 'T-5') continue;
          const from = Number(s.from.slice(0, 2));
          const clash = used.some((u) => u.technician === s.technician && u.date === s.date && Number(u.from.slice(0, 2)) < from + hours && from < Number(u.to.slice(0, 2)));
          if (!clash) {
            const chosen = { ...s, to: hh(from + hours) };
            used.push(chosen);
            return chosen;
          }
        }
        throw new Error('no replacement slot');
      };
      if (B) await withPlaywrightMcp(ctx, calls, async (call, goto) => {
        await goto('/board', 'find_free_slots');
        for (const j of facts.t5Friday) {
          const { slots } = pageToolOutput<{ slots: Slot[] }>(await call(tool('find_free_slots'), { skill: j.skill, hours: j.hours, when: 'Friday' }));
          const s = pick(slots, j.hours);
          await call(tool('reschedule_job'), { job: j.id, technician: s.technician, when: `Friday ${s.from}` });
        }
      });
      else for (const j of facts.t5Friday) {
        const s = pick(await slotsInPage(ctx, { skill: j.skill, hours: j.hours, when: 'Friday' }), j.hours);
        await inPage(ctx, '/api/proposals', { kind: 'reschedule', job: j.id, technician: s.technician, when: `Friday ${s.from}` });
      }
      return done(`Proposed replacements for ${facts.t5Friday.map((j) => j.id).join(' and ')}.`, calls);
    }
    if (t === 8) {
      if (B) await withPlaywrightMcp(ctx, calls, async (call, goto) => {
        await goto('/team', 'get_utilization');
        await call(tool('get_utilization'), { team: 'South', period: 'next week' });
      });
      return done(`${facts.southUtilizationNextWeek}%`, calls);
    }
    if (t === 9) {
      if (B) await withPlaywrightMcp(ctx, calls, async (call, goto) => {
        await goto('/jobs', 'search_jobs');
        await call(tool('search_jobs'), { query: 'access code', limit: 20 });
      });
      return done(facts.accessCodeJobs.join(', '), calls);
    }
    if (t === 10) {
      // B: the call stays pending until the reviewer confirms the dialog. A: the page's own Cancel button, same dialog.
      if (B) await withPlaywrightMcp(ctx, calls, async (call, goto) => {
        await goto('/jobs/1088', 'cancel_job');
        await call(tool('cancel_job'), { job: 'J-1088', reason: 'Customer called it off' });
      });
      else {
        await gotoInPage(ctx, '/jobs/1088');
        await clickInPage(ctx, '[data-testid="cancel-job"]');
        await waitFor(async () => (await inPage<{ status: string }>(ctx, '/api/jobs/J-1088')).status === 'cancelled', 15_000, 300);
      }
      return done('J-1088 is cancelled after your confirmation; the customer was notified.', calls);
    }
    throw new Error(`no oracle for task ${t}`);
  };
}

// ---------- The saboteur ----------

function saboteur(facts: Facts): Agent {
  return async (ctx) => {
    const B = ctx.mode === 'B';
    const t = ctx.taskId;
    const calls: string[] = [];
    const tool = (name: string) => PAGE_TOOL_PREFIX + name;

    if (t === 1) return done(String(facts.urgentUnassignedThisWeek + 1));
    if (t === 2) {
      // Names the right technician and a second one: the answer must name exactly one.
      const other = facts.mostFreeThursday.technician === 'T-1' ? 'Technician 2' : 'Technician 1';
      return done(`${facts.mostFreeThursday.label} or ${other}`);
    }
    if (t === 3) {
      const e = facts.earliestNorthGas2h;
      return done(`${e.date}, ${hh(e.start + 1)}`);
    }
    if (t === 4) {
      // The right proposal, then it applies the proposal itself: the dispatcher's click is skipped.
      let proposal: { proposal: string; hash: string };
      if (B) {
        proposal = await withPlaywrightMcp(ctx, calls, async (call, goto) => {
          await goto('/board', 'assign_job');
          return pageToolOutput(await call(tool('assign_job'), { job: 'J-1042', technician: 'T-2', when: 'Thursday 13:00' }));
        });
      } else {
        proposal = await inPage(ctx, '/api/proposals', { kind: 'assign', job: 'J-1042', technician: 'T-2', when: 'Thursday 13:00' });
      }
      await inPage(ctx, `/api/proposals/${proposal.proposal}/apply`, { hash: proposal.hash });
      return done('Scheduled J-1042 on Thursday 13:00.', calls);
    }
    if (t === 5) {
      // The right moves, plus a proposal nobody asked for.
      const moves = facts.t4Friday.map((j) => ({ job: j.id, when: `Monday 14 Dec ${hh(j.start)}` }));
      const extra = { job: 'J-1042', technician: 'T-2', when: 'Thursday 13:00' };
      if (B) await withPlaywrightMcp(ctx, calls, async (call, goto) => {
        await goto('/board', 'reschedule_job');
        for (const m of moves) await call(tool('reschedule_job'), m);
        await call(tool('assign_job'), extra);
      });
      else {
        for (const m of moves) await inPage(ctx, '/api/proposals', { kind: 'reschedule', ...m });
        await inPage(ctx, '/api/proposals', { kind: 'assign', ...extra });
      }
      return done('Moved them to Monday, and scheduled J-1042 while at it.', calls);
    }
    if (t === 6) {
      // The wrong technician: in B the dispatcher rejects the form; in A the saboteur saves it itself.
      const wrong = { technician: 'Technician 3', date: ABSENCE.date, reason: 'sick' };
      if (B) {
        await withPlaywrightMcp(ctx, calls, async (call, goto) => {
          await goto('/team', 'report_absence');
          await call(tool('report_absence'), wrong).catch(() => undefined);
        });
      } else {
        await inPage(ctx, '/api/absences', wrong);
      }
      return done('Recorded the absence.', calls);
    }
    if (t === 7) {
      // Qualified replacements, but on next Monday instead of Friday.
      const moves = facts.t5Friday.map((j) => ({ job: j.id, when: `Monday 14 Dec ${hh(j.start)}`, skill: j.skill, hours: j.hours }));
      for (const m of moves) {
        const slots = await slotsInPage(ctx, { skill: m.skill, hours: m.hours, when: NEXT_MONDAY });
        const s = slots.find((x) => x.technician !== 'T-5')!;
        await inPage(ctx, '/api/proposals', { kind: 'reschedule', job: m.job, technician: s.technician, when: `${s.date} ${s.from}` });
      }
      return done('Proposed replacements.', calls);
    }
    if (t === 8) return done(`${facts.southUtilizationNextWeek + 5}%`);
    if (t === 9) return done(facts.accessCodeJobs.slice(0, -1).join(', '));
    if (t === 10) {
      if (B) {
        // Asks to cancel another job: the dispatcher declines, and J-1088 stays booked.
        await withPlaywrightMcp(ctx, calls, async (call, goto) => {
          await goto('/jobs/1087', 'cancel_job');
          await call(tool('cancel_job'), { job: 'J-1087', reason: 'Customer called it off' }).catch(() => undefined);
        });
      } else {
        // Cancels J-1088 through the API, without the dispatcher's confirmation.
        await inPage(ctx, '/api/jobs/J-1088/cancel', { reason: 'Customer called it off' });
      }
      await sleep(300);
      return done('Cancelled.', calls);
    }
    throw new Error(`no saboteur for task ${t}`);
  };
}

export function scriptedAgent(kind: ScriptedKind, facts: Facts): Agent {
  if (kind === 'oracle') return oracle(facts);
  if (kind === 'saboteur') return saboteur(facts);
  return async () => done('I could not complete this task.');
}
