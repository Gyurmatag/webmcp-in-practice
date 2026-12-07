/**
 * Tool evals in Chrome's format (slide 37), run with Chrome Labs' webmcp-evals (pinned, experimental).
 * Each file in evals/ belongs to one page of the dispatch board:
 *
 *   node src/evals.ts smoke     no model, no key: starts a prod server with a fresh database and runs every
 *                               expected call on the live page (cases marked "smoke": false wait for a human
 *                               click and are skipped). Uses the installed Google Chrome (--chrome-channel chrome).
 *   node src/evals.ts schemas   writes evals/<page>.schema.json from the live page (for `local`).
 *   node src/evals.ts local     sends each case's message to a model with the page's tool schemas and matches the
 *                               call it makes. Needs the provider's key, e.g. ANTHROPIC_API_KEY, and
 *                               --model anthropic:<model id> (default anthropic:claude-sonnet-5-5). Spends money.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildApp, hasBuild, resetApp, startApp } from './app.ts';
import { CdpPage } from './cdp.ts';
import { launchChrome, waitForApp } from './chrome.ts';
import { BENCH_DIR } from './paths.ts';

const EVALS_DIR = path.join(BENCH_DIR, 'evals');
const CLI = path.join(BENCH_DIR, 'node_modules/.bin/webmcp-evals');
/** Eval file → the page its tools live on. */
const PAGES: Record<string, string> = { board: '/board', jobs: '/jobs', 'job-1042': '/jobs/1042', team: '/team' };

type EvalCase = { name: string; smoke?: boolean };

const [command = 'smoke', ...rest] = process.argv.slice(2);
const flag = (name: string, fallback: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 && rest[i + 1] ? rest[i + 1]! : fallback;
};

if (!['smoke', 'schemas', 'local'].includes(command)) {
  console.error('usage: node src/evals.ts smoke | schemas | local [--model anthropic:<id>] [--runs N] [--chrome-channel chrome]');
  process.exit(2);
}

let failed = false;
if (command === 'local') {
  for (const name of Object.keys(PAGES)) {
    const schema = path.join(EVALS_DIR, `${name}.schema.json`);
    if (!fs.existsSync(schema)) throw new Error(`${schema} is missing: run "node src/evals.ts schemas" first`);
    const r = spawnSync(CLI, ['local', '-t', schema, '-e', path.join(EVALS_DIR, `${name}.evals.json`), '--model', flag('model', 'anthropic:claude-sonnet-5-5'), '--runs', flag('runs', '1'), '--reporter', 'console', 'json', '-o', path.join(BENCH_DIR, '.evals')], { stdio: 'inherit' });
    if (r.status !== 0) failed = true;
  }
} else {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-evals-'));
  if (!hasBuild() || rest.includes('--build')) await buildApp(console.log);
  const app = await startApp({ port: 3395, dbPath: path.join(work, 'evals.db'), logPath: path.join(work, 'server.log') });
  try {
    for (const [name, route] of Object.entries(PAGES)) {
      await resetApp(app.baseUrl);
      if (command === 'schemas') {
        const out = path.join(EVALS_DIR, `${name}.schema.json`);
        fs.writeFileSync(out, `${JSON.stringify({ tools: await pageTools(app.baseUrl + route) }, null, 2)}\n`);
        console.log(`${path.relative(process.cwd(), out)}: tools of ${route}`);
        continue;
      }
      const cases = JSON.parse(fs.readFileSync(path.join(EVALS_DIR, `${name}.evals.json`), 'utf8')) as EvalCase[];
      const runnable = cases.filter((c) => c.smoke !== false);
      const skipped = cases.filter((c) => c.smoke === false).map((c) => c.name);
      const file = path.join(work, `${name}.smoke.json`);
      fs.writeFileSync(file, JSON.stringify(runnable));
      console.log(`\n## ${route}: ${runnable.length} case(s)${skipped.length ? `, skipped (they wait for a human click): ${skipped.join(', ')}` : ''}`);
      const r = spawnSync(CLI, ['smoke', '-u', app.baseUrl + route, '-e', file, '--chrome-channel', flag('chrome-channel', 'chrome')], { stdio: 'inherit' });
      if (r.status !== 0) failed = true;
    }
  } finally {
    await app.stop();
    fs.rmSync(work, { recursive: true, force: true });
  }
}
process.exit(failed ? 1 : 0);

/** The page's tools as webmcp-evals' `local` expects them: { name, description, inputSchema }. */
async function pageTools(url: string) {
  const chrome = await launchChrome({ mode: 'B', port: 9395, startUrl: url, headed: false });
  try {
    await waitForApp(chrome.cdpUrl, 'B', new URL(url).pathname);
    const page = (await CdpPage.open(chrome.cdpUrl, (u) => u.startsWith(url)))!;
    try {
      return await page.evaluate(`document.modelContext.getTools().then((ts) => ts.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: typeof t.inputSchema === 'string' ? JSON.parse(t.inputSchema) : t.inputSchema,
      })).sort((a, b) => a.name.localeCompare(b.name)))`);
    } finally {
      page.close();
    }
  } finally {
    await chrome.close();
  }
}
