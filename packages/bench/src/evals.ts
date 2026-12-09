/**
 * Tool evals in Chrome's format (slide 31), run with Chrome Labs' webmcp-evals (pinned, experimental).
 * Each file in evals/ belongs to one page: three of the cinema, four of the dispatch board, one of the bank's loan
 * application.
 *
 *   node src/evals.ts smoke     no model, no key: starts prod servers with fresh databases and runs every expected
 *                               call on the live page. Cases marked "smoke": false are skipped: they wait for a human
 *                               click (a form without toolautosubmit) or expect no call at all (an ambiguous query:
 *                               the agent should ask). Uses the installed Google Chrome (--chrome-channel chrome).
 *   node src/evals.ts schemas   writes evals/<page>.schema.json from the live page. The loan wizard registers one form
 *                               tool per step, so its schema lists the tools of steps 1 to 3.
 *   node src/evals.ts local     sends each case's message to a model with the page's tool schemas and matches the
 *                               call it makes. Needs the provider's key, e.g. ANTHROPIC_API_KEY, and
 *                               --model anthropic:<model id> (default anthropic:claude-sonnet-5-5). Spends money.
 *
 * smoke and local write results/<date>-evals-<command>/meta.json with the pinned versions and each page's outcome
 * (local: webmcp-evals' JSON reports next to it), and print the versions first.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildApp, hasBuild, resetApp, startApp, type AppName, type AppServer } from './app.ts';
import { CdpPage, waitFor } from './cdp.ts';
import { launchChrome, waitForApp } from './chrome.ts';
import { BENCH_DIR, RESULTS_DIR } from './paths.ts';
import { collectVersions, printVersions } from './versions.ts';

const EVALS_DIR = path.join(BENCH_DIR, 'evals');
const CLI = path.join(BENCH_DIR, 'node_modules/.bin/webmcp-evals');
/** Eval file → the app and page its tools live on. */
const PAGES: Record<string, { app: AppName; route: string }> = {
  board: { app: 'dispatch', route: '/board' },
  jobs: { app: 'dispatch', route: '/jobs' },
  'job-1042': { app: 'dispatch', route: '/jobs/1042' },
  team: { app: 'dispatch', route: '/team' },
  'bank-loan': { app: 'bank', route: '/loans/apply' },
  'cinema-home': { app: 'cinema', route: '/' },
  'cinema-show': { app: 'cinema', route: '/shows/S-1062' },
  'cinema-bookings': { app: 'cinema', route: '/bookings' },
};
const PORTS: Record<AppName, number> = { dispatch: 3395, bank: 3396, cinema: 3397 };

type EvalCase = { name: string; smoke?: boolean };

const TOOLS_JS = `document.modelContext.getTools().then((ts) => ts.map((t) => ({
  name: t.name,
  description: t.description,
  inputSchema: typeof t.inputSchema === 'string' ? JSON.parse(t.inputSchema) : t.inputSchema,
})))`;

type ToolDef = { name: string; description: string; inputSchema: unknown };
const byName = (a: ToolDef, b: ToolDef) => a.name.localeCompare(b.name);

const [command = 'smoke', ...rest] = process.argv.slice(2);
const flag = (name: string, fallback: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 && rest[i + 1] ? rest[i + 1]! : fallback;
};

if (!['smoke', 'schemas', 'local'].includes(command)) {
  console.error('usage: node src/evals.ts smoke | schemas | local [--model anthropic:<id>] [--runs N] [--chrome-channel chrome] [--build]');
  process.exit(2);
}

const model = command === 'local' ? flag('model', 'anthropic:claude-sonnet-5-5') : null;
const channel = flag('chrome-channel', 'chrome');
const outDir = path.join(RESULTS_DIR, `${new Date().toISOString().slice(0, 10)}-evals-${command}${model ? `-${model.split(':').pop()}` : ''}`);
const versions = command === 'schemas' ? null : await collectVersions({ browser: command === 'smoke' && channel === 'chrome' ? 'chrome' : 'bundled', model });
if (versions) printVersions(versions);
const outcomes: { file: string; route: string; cases: number; skipped: string[]; passed: boolean }[] = [];

let failed = false;
if (command === 'local') {
  fs.mkdirSync(outDir, { recursive: true });
  for (const [name, { route }] of Object.entries(PAGES)) {
    const schema = path.join(EVALS_DIR, `${name}.schema.json`);
    if (!fs.existsSync(schema)) throw new Error(`${schema} is missing: run "node src/evals.ts schemas" first`);
    const cases = JSON.parse(fs.readFileSync(path.join(EVALS_DIR, `${name}.evals.json`), 'utf8')) as EvalCase[];
    const r = spawnSync(CLI, ['local', '-t', schema, '-e', path.join(EVALS_DIR, `${name}.evals.json`), '--model', model!, '--runs', flag('runs', '1'), '--reporter', 'console', 'json', '-o', outDir], { stdio: 'inherit' });
    outcomes.push({ file: `${name}.evals.json`, route, cases: cases.length, skipped: [], passed: r.status === 0 });
    if (r.status !== 0) failed = true;
  }
} else {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-evals-'));
  const servers = new Map<AppName, AppServer>();
  try {
    for (const app of new Set(Object.values(PAGES).map((p) => p.app))) {
      if (!hasBuild(app) || rest.includes('--build')) await buildApp(console.log, app);
      servers.set(app, await startApp({ app, port: PORTS[app], dbPath: path.join(work, `${app}.db`), logPath: path.join(work, `${app}.log`) }));
    }
    for (const [name, { app, route }] of Object.entries(PAGES)) {
      const base = servers.get(app)!.baseUrl;
      await resetApp(base);
      if (command === 'schemas') {
        const out = path.join(EVALS_DIR, `${name}.schema.json`);
        const tools = name === 'bank-loan' ? await loanWizardTools(base + route) : await pageTools(base + route);
        fs.writeFileSync(out, `${JSON.stringify({ tools }, null, 2)}\n`);
        console.log(`${path.relative(process.cwd(), out)}: ${tools.length} tools of ${route}`);
        continue;
      }
      const cases = JSON.parse(fs.readFileSync(path.join(EVALS_DIR, `${name}.evals.json`), 'utf8')) as EvalCase[];
      const runnable = cases.filter((c) => c.smoke !== false);
      const skipped = cases.filter((c) => c.smoke === false).map((c) => c.name);
      const file = path.join(work, `${name}.smoke.json`);
      fs.writeFileSync(file, JSON.stringify(runnable));
      console.log(`\n## ${route}: ${runnable.length} case(s)${skipped.length ? `; skipped (a human click, or no call expected): ${skipped.join('; ')}` : ''}`);
      const r = spawnSync(CLI, ['smoke', '-u', base + route, '-e', file, '--chrome-channel', channel], { stdio: 'inherit' });
      outcomes.push({ file: `${name}.evals.json`, route, cases: runnable.length, skipped, passed: r.status === 0 });
      if (r.status !== 0) failed = true;
    }
  } finally {
    for (const s of servers.values()) await s.stop();
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (versions) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'meta.json'), `${JSON.stringify({ command, chrome_channel: command === 'smoke' ? channel : null, versions, pages: outcomes, passed: !failed }, null, 2)}\n`);
  console.log(`\n${outcomes.filter((o) => o.passed).length}/${outcomes.length} eval files passed; ${path.relative(process.cwd(), path.join(outDir, 'meta.json'))}`);
}
process.exit(failed ? 1 : 0);

/** The page's tools as webmcp-evals' `local` expects them: { name, description, inputSchema }. */
async function pageTools(url: string): Promise<ToolDef[]> {
  const chrome = await launchChrome({ mode: 'B', port: 9395, startUrl: url, headed: false });
  try {
    await waitForApp(chrome.cdpUrl, 'B', new URL(url).pathname);
    const page = (await CdpPage.open(chrome.cdpUrl, (u) => u.startsWith(url)))!;
    try {
      return (await page.evaluate<ToolDef[]>(TOOLS_JS)).sort(byName);
    } finally {
      page.close();
    }
  } finally {
    await chrome.close();
  }
}

/** The loan wizard's tools on steps 1, 2 and 3: the customer's saves (the API the forms use) move it on. */
async function loanWizardTools(url: string): Promise<ToolDef[]> {
  const chrome = await launchChrome({ mode: 'B', port: 9396, startUrl: url, headed: false });
  const tools = new Map<string, ToolDef>();
  try {
    const page = (await CdpPage.open(chrome.cdpUrl, (u) => u.startsWith(url)))!;
    const ready = () => waitForApp(chrome.cdpUrl, 'B', new URL(url).pathname);
    const save = async (action: string, body: unknown) => {
      const status = await page.evaluate<number>(`fetch('/api/loans/application/${action}', { method: 'POST', headers: { 'content-type': 'application/json' }, body: ${JSON.stringify(JSON.stringify(body))} }).then((r) => r.status)`);
      if (status !== 200) throw new Error(`loan wizard: saving ${action} answered ${status}`);
      await page.evaluate('location.reload()');
      await waitFor(async () => (await page.evaluate<string>('document.readyState')) === 'complete', 10_000);
    };
    try {
      await ready();
      for (const t of await page.evaluate<ToolDef[]>(TOOLS_JS)) tools.set(t.name, t);
      await save('details', { amount: 3000000, term_months: 48, purpose: 'car' });
      await ready();
      for (const t of await page.evaluate<ToolDef[]>(TOOLS_JS)) tools.set(t.name, t);
      await save('personal', { full_name: 'Demo customer', date_of_birth: '1988-04-12', address: 'Example utca 12, 1111 Budapest', phone: '+36 30 000 0000', email: 'demo.customer@example.com' });
      await ready();
      for (const t of await page.evaluate<ToolDef[]>(TOOLS_JS)) tools.set(t.name, t);
    } finally {
      page.close();
    }
  } finally {
    await chrome.close();
  }
  for (const form of ['loan_details', 'personal_details', 'income_details'])
    if (!tools.has(form)) throw new Error(`loan wizard: ${form} was not registered on its step`);
  return [...tools.values()].sort(byName);
}
