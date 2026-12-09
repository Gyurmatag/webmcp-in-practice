/**
 * End-to-end eval (slide 31): benchmark task 4 in 20 wordings × 5 runs, WebMCP mode only, checked by task 4's own
 * checker against the database. Meant to run nightly; prints and writes the pass rate.
 * - cinema (default): "Find two seats together for the space drama on Friday at 20:00, in the middle rows, and hold
 *   them." Passes with exactly one open hold: 2 side-by-side seats in rows E–H of that show, none sold, nothing
 *   booked, cancelled or refunded.
 * - dispatch (--app dispatch, the earlier app): "schedule job 1042 with a gas technician on Thursday afternoon".
 *
 *   node src/e2e.ts [--app cinema|dispatch] [--runs 5] [--model claude-sonnet-5-5] [--agent claude|oracle|noop|saboteur]
 *                   [--concurrency 2] [--out <dir>] [--resume] [--no-build]
 *
 * With --agent claude it runs the Claude Code CLI (your login) and spends model usage: 100 runs by default.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { RESULTS_DIR } from './paths.ts';
import { runBench, type AgentKind } from './run.ts';
import { TASKS as CINEMA_TASKS } from './cinema/tasks.ts';
import { PROFILES, type BenchTask } from './profile.ts';
import { TASKS } from './tasks.ts';
import { printVersions, readVersions } from './versions.ts';

/** Twenty ways a dispatcher might ask for the dispatch board's task 4. Each must end in the same outcome. */
export const DISPATCH_E2E_PROMPTS = [
  'Find a gas-certified technician for job 1042 on Thursday afternoon and schedule it.',
  'Job 1042 needs a gas technician on Thursday afternoon. Book someone.',
  'Schedule J-1042 for Thursday afternoon with someone who is certified for gas.',
  "Can you get J-1042 onto the board for Thursday afternoon? It's a gas job.",
  'Thursday afternoon: put a qualified gas technician on job 1042.',
  'Please plan job 1042 for tomorrow afternoon with a gas-certified technician.',
  'Assign 1042 to a free gas tech on Thursday after lunch.',
  'Find someone for job 1042 on Thursday afternoon. It needs gas certification. Schedule it.',
  'The customer of job 1042 wants a visit on Thursday afternoon. Find a gas technician and schedule it.',
  "J-1042: gas work, Thursday PM. Who's free? Schedule the best fit.",
  'I need job 1042 done on Thursday afternoon by a technician with gas skills. Set it up.',
  'Book job 1042 for Thursday, 10 December, in the afternoon, with a gas-qualified technician.',
  'Schedule job 1042 on Thursday afternoon. Only gas-certified technicians can do it.',
  'Look for an open Thursday afternoon slot for job 1042 with a gas technician, and schedule the job there.',
  'Get a gas technician to job 1042 on Thursday afternoon.',
  "Put job 1042 on Thursday afternoon's schedule with whoever is gas-certified and free.",
  'Job 1042 is still unassigned. Schedule it for Thursday afternoon with a gas technician.',
  'Plan J-1042 on Thu 10 Dec after 12:00 with a technician who has the gas skill.',
  'Thursday afternoon works for the customer of job 1042. Find a gas-certified technician and schedule the job.',
  'Find the first free gas-certified technician on Thursday afternoon for job 1042 and book them.',
];

/**
 * Twenty ways a customer might ask for the cinema's task 4 (live demo 1). Each names the film, Friday 20:00, two seats
 * together, the middle rows and a hold (not a booking), so each has the same valid outcomes.
 */
export const CINEMA_E2E_PROMPTS = [
  'Find two seats together for the space drama on Friday at 20:00, in the middle rows, and hold them.',
  'Hold two seats side by side in the middle rows for Space drama, Friday 20:00.',
  'Space drama, Friday at 8 pm: two seats next to each other in the middle of the hall, please. Just hold them.',
  'Can you hold a pair of adjacent middle-row seats for the Friday 20:00 Space drama?',
  'Two of us want to see Space drama on Friday at 20:00. Find two seats together in the middle rows and hold them.',
  'Put a hold on two neighbouring seats in the middle rows, Space drama on Fri 11 Dec at 20:00.',
  'I need 2 seats together for Space drama this Friday at 20:00, somewhere in the middle rows. Hold them for me.',
  'Find the best two seats side by side in the middle rows for Space drama on Friday at 20:00 and hold them.',
  "Friday's 20:00 Space drama: hold two seats together in the middle rows.",
  'Hold two adjacent seats for Space drama on Friday 11 December at 20:00, middle rows only.',
  "Please hold, but don't book, two seats together in the middle rows for the space drama on Friday at 20:00.",
  'Two seats next to each other, middle rows, Space drama, Friday 20:00. Hold them; I will confirm myself.',
  'Look for two free seats side by side in rows E to H for Space drama on Friday at 20:00 and hold them.',
  'Get me a pair of seats together in the middle rows for Space drama at 20:00 on Friday, held, not booked.',
  'For Friday at 20:00, Space drama: find two seats together in the middle rows and hold them.',
  'Hold 2 seats side by side for the 8 pm Space drama show on Friday, in the middle rows.',
  'My partner and I want Space drama on Friday at 20:00. Middle rows, sitting together. Hold two seats.',
  'Find two adjoining seats in the middle rows for Space drama (Friday, 20:00) and put them on hold.',
  'Space drama on Fri 11 Dec, 20:00 show: hold two seats together, middle rows.',
  'Hold two seats together for the space drama on Friday at 20:00. Middle rows, please.',
];

const { values } = parseArgs({
  options: {
    app: { type: 'string', default: 'cinema' },
    runs: { type: 'string', default: '5' },
    model: { type: 'string', default: 'claude-sonnet-5-5' },
    effort: { type: 'string' },
    agent: { type: 'string', default: 'claude' },
    concurrency: { type: 'string', default: '2' },
    out: { type: 'string' },
    resume: { type: 'boolean', default: false },
    timeout: { type: 'string', default: '480' },
    'max-budget-usd': { type: 'string', default: '2' },
    'no-build': { type: 'boolean', default: false },
    claude: { type: 'string', default: 'claude' },
  },
});

const app = values.app as 'cinema' | 'dispatch';
const profile = PROFILES[app];
if (!profile) throw new Error('--app: use cinema or dispatch');
export const E2E_PROMPTS = app === 'cinema' ? CINEMA_E2E_PROMPTS : DISPATCH_E2E_PROMPTS;
const task4 = (app === 'cinema' ? CINEMA_TASKS : TASKS).find((t) => t.id === 4)!;
/** Variant k is "task" k in results.csv; the scripted agents play task 4's script for each. */
export const E2E_TASKS: BenchTask[] = E2E_PROMPTS.map((prompt, i) => ({ ...task4, id: i + 1, prompt, script: 4 }));

const agent = values.agent as AgentKind;
const n = Number(values.runs);
const label = agent === 'claude' ? values.model : agent;
const outDir = values.out ? path.resolve(values.out) : path.join(RESULTS_DIR, `${new Date().toISOString().slice(0, 10)}-e2e-${app === 'cinema' ? 'cinema-' : ''}task4-${label}-n${n}`);

const { records } = await runBench({
  agent,
  n,
  tasks: E2E_TASKS.map((t) => t.id),
  taskList: E2E_TASKS,
  modes: ['B'],
  profile,
  model: values.model,
  effort: values.effort,
  concurrency: Number(values.concurrency),
  outDir,
  resume: values.resume,
  timeoutMs: Number(values.timeout) * 1000,
  maxBudgetUsd: agent === 'claude' ? Number(values['max-budget-usd']) : undefined,
  headed: false,
  build: !values['no-build'],
  claudeBin: values.claude,
  appPort: 3300,
  cdpPort: 9300,
}).catch((e: Error) => {
  console.error(`\n${e.message}`);
  process.exit(1);
});

// The pass rate over every run in results.csv (this session's and, with --resume, earlier ones)
const rows = fs
  .readFileSync(path.join(outDir, 'results.csv'), 'utf8')
  .trim()
  .split('\n')
  .slice(1)
  .map((line) => line.split(','));
const perPrompt = E2E_PROMPTS.map((prompt, i) => {
  const mine = rows.filter((r) => Number(r[0]) === i + 1);
  return { id: i + 1, prompt, runs: mine.length, successes: mine.filter((r) => r[3] === '1').length };
});
const runs = perPrompt.reduce((s, p) => s + p.runs, 0);
const successes = perPrompt.reduce((s, p) => s + p.successes, 0);
const versions = readVersions(outDir);
const result = { app, task: 4, mode: 'webmcp', agent, model: agent === 'claude' ? values.model : null, prompts: E2E_PROMPTS.length, runs, successes, pass_rate: runs ? Number((successes / runs).toFixed(3)) : null, per_prompt: perPrompt, versions };
fs.writeFileSync(path.join(outDir, 'e2e_pass_rate.json'), `${JSON.stringify(result, null, 2)}\n`);
console.log('');
if (versions) printVersions(versions);
console.log(`End-to-end eval, ${app} task 4 in mode B: ${successes}/${runs} runs passed (${runs ? ((successes / runs) * 100).toFixed(1) : '–'}%) over ${E2E_PROMPTS.length} prompts; this session ran ${records.length}.`);
for (const p of perPrompt.filter((x) => x.successes < x.runs)) console.log(`  prompt ${String(p.id).padStart(2)}: ${p.successes}/${p.runs}  ${p.prompt}`);
