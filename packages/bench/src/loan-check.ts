/**
 * Demo 2 dry run (live demo 2), no model calls: the live script through the same Playwright MCP the agent uses, with
 * the harness playing the customer (real CDP clicks on Next). It checks what the contract tests cannot: that the
 * agent sees each step's form tool as `webmcp_<name>` after Next, and that a declarative call simply waits for the
 * customer's click and then returns the respondWith text.
 *
 *   calculate_installment(3 M, 48, car) → 75,944 < 80,000 → check_eligibility → loan_details (customer: Next)
 *   → personal_details (Next) → income_details (Next) → list_missing_documents. Stops before Review and sign.
 *
 * Builds apps/bank if there is no build yet (or with --build). Add --headed to watch it.
 *
 * Against the demo setup (pnpm demo:check): --base http://localhost:3001 --cdp http://127.0.0.1:9240 uses the
 * running bank and the visible demo Chrome instead of starting its own. Playwright MCP then selects the loan tab,
 * as the live agent does, and the bank is reseeded before and after.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { pageToolOutput } from './agents/scripted.ts';
import { CdpPage, waitFor } from './cdp.ts';
import { assertMode, launchChrome, waitForApp } from './chrome.ts';
import { mcpServer, PAGE_TOOL_PREFIX } from './mcp.ts';
import { REPO_DIR } from './paths.ts';
import { humanClick } from './review.ts';

const BANK_DIR = path.join(REPO_DIR, 'apps/bank');
const PORT = 3391;
const argValue = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const ATTACH_CDP = argValue('--cdp');
const BASE = argValue('--base') ?? `http://localhost:${PORT}`;
const START = '/loans/apply';
const READ_ONLY = ['calculate_installment', 'check_eligibility', 'compare_loan_offers', 'list_missing_documents'];

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-loan-check-'));
let failed = false;
const ok = (pass: boolean, line: string) => {
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${line}`);
  if (!pass) failed = true;
};
const text = (r: unknown) => ((r as { content?: { text?: string }[] }).content ?? []).map((c) => c.text ?? '').join('\n');

function run(cmd: string, args: string[], opts: { cwd: string; env?: NodeJS.ProcessEnv }) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env ?? process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (out += d.toString()));
    child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(' ')} failed:\n${out.slice(-3000)}`))));
  });
}

if (!ATTACH_CDP && (!fs.existsSync(path.join(BANK_DIR, '.next/BUILD_ID')) || process.argv.includes('--build'))) {
  console.log('Building apps/bank (next build)…');
  await run('pnpm', ['--filter', 'bank', 'build'], { cwd: REPO_DIR });
}

const logFd = fs.openSync(path.join(work, 'server.log'), 'a');
const server = ATTACH_CDP
  ? null
  : spawn(path.join(BANK_DIR, 'node_modules/.bin/next'), ['start', '--port', String(PORT)], {
      cwd: BANK_DIR,
      env: { ...process.env, BANK_DEV_ENDPOINTS: '1', BANK_DB_PATH: path.join(work, 'loan-check.db'), NODE_ENV: 'production' },
      stdio: ['ignore', logFd, logFd],
    });
const stopServer = async () => {
  if (server && server.exitCode === null) server.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 300));
};

const client = new Client({ name: 'bench-loan-check', version: '0.0.0' });
let chrome: Awaited<ReturnType<typeof launchChrome>> | null = null;
try {
  await waitFor(async () => {
    if (server && server.exitCode !== null) throw new Error(`next start exited, see ${work}/server.log`);
    return (await fetch(`${BASE}/api/dev/state`)).ok;
  }, 60_000, 300);
  await fetch(`${BASE}/api/dev/reset`, { method: 'POST' });

  let cdpUrl: string;
  let version: string;
  if (ATTACH_CDP) {
    cdpUrl = ATTACH_CDP;
    version = ((await (await fetch(`${cdpUrl}/json/version`)).json()) as { Browser: string }).Browser;
    const tab = await CdpPage.open(cdpUrl, (u) => u.startsWith(BASE + START));
    if (!tab) throw new Error(`no tab shows ${BASE + START} in the Chrome at ${cdpUrl}`);
    await tab.send('Page.reload', { ignoreCache: true });
    tab.close();
  } else {
    chrome = await launchChrome({ mode: 'B', port: 9391, startUrl: BASE + START, headed: process.argv.includes('--headed') });
    cdpUrl = chrome.cdpUrl;
    version = chrome.version;
  }
  assertMode('B', await waitForApp(cdpUrl, 'B', BASE + START));
  const customer = (await CdpPage.open(cdpUrl, (u) => u.startsWith(BASE + START)))!;
  // Chrome delivers no input to a hidden page: a covered or minimized window, or a sleeping display, makes the
  // customer's clicks vanish. Say so, and emulate focus (as Playwright does) so the check still tests the app.
  if ((await customer.evaluate<string>('document.visibilityState')) === 'hidden')
    console.log('info the demo window is hidden (covered, minimized or the display is asleep); emulating focus for the clicks');
  await customer.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const mcp = mcpServer('B', cdpUrl, work);
  await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, stderr: 'ignore' }));
  console.log(`## Demo 2 dry run through Playwright MCP · ${version}${ATTACH_CDP ? ` · attached to ${cdpUrl}` : ''}\n`);
  if (ATTACH_CDP) {
    // Other tabs are open: switch to the loan tab, as the live agent is told to.
    const listing = text(await client.callTool({ name: 'browser_tabs', arguments: { action: 'list' } }));
    const index = /- (\d+):.*\]\((.*)\)/g;
    const tabs = [...listing.matchAll(index)].map((m) => ({ index: Number(m[1]), url: m[2]! }));
    const loanTab = tabs.find((t) => t.url.startsWith(BASE + START));
    ok(!!loanTab, `browser_tabs lists ${tabs.length} tab(s); the loan tab is ${loanTab ? `#${loanTab.index}` : 'missing'}`);
    if (!loanTab) throw new Error('the loan tab is not listed');
    await client.callTool({ name: 'browser_tabs', arguments: { action: 'select', index: loanTab.index } });
  }

  const pageTools = async () =>
    (await client.listTools()).tools.map((t) => t.name).filter((n) => n.startsWith(PAGE_TOOL_PREFIX)).map((n) => n.slice(PAGE_TOOL_PREFIX.length)).sort();
  const call = async (name: string, args: Record<string, unknown>) => client.callTool({ name: PAGE_TOOL_PREFIX + name, arguments: args });
  const expectTools = async (formTool: string | null, after: string) => {
    // Info: whether the new step's form tool is offered already, before the agent looks at the page again
    if (formTool && formTool !== 'loan_details') {
      await new Promise((r) => setTimeout(r, 500));
      const before = await pageTools();
      console.log(`info ${after}, before the agent's next look: ${before.includes(formTool) ? `${formTool} already offered` : `${formTool} not offered yet (${before.join(', ')})`}`);
    }
    // The agent's next look at the page (Playwright MCP re-reads the tools on snapshot)
    await client.callTool({ name: 'browser_snapshot', arguments: {} });
    const names = await pageTools();
    const expected = [...READ_ONLY, ...(formTool ? [formTool] : [])].sort();
    ok(JSON.stringify(names) === JSON.stringify(expected), `${after}: ${names.join(', ')}`);
  };
  /** The agent calls a step form; the customer sees Next glow, waits a moment, clicks it. */
  const fillAndWaitForNext = async (name: string, args: Record<string, unknown>) => {
    const pending = call(name, args);
    const glowing = await waitFor(
      () => customer.evaluate<boolean>(`!!document.querySelector('[data-testid="next"]')?.matches(':tool-submit-active')`),
      10_000,
      100,
    ).catch(() => false);
    const settled = await Promise.race([pending.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 1500))]);
    ok(glowing && !settled, `webmcp_${name}: form filled, Next glows, the call waits for the customer`);
    await humanClick(customer, '[data-testid="next"]');
    const result = await pending;
    const out = text(result);
    ok(!result.isError, `customer clicked Next → the call returns: ${out.split('\n').slice(-1)[0]!.slice(0, 150)}…`);
    return out;
  };

  await expectTools('loan_details', `step 1, page tools after the first look`);

  const quoteResult = await call('calculate_installment', { amount: 3000000, term_months: 48, product: 'car' });
  const quote = pageToolOutput<{ monthly_installment: number; apr_pct: number }>(text(quoteResult));
  ok(quote.monthly_installment === 75944 && quote.monthly_installment < 80000, `webmcp_calculate_installment(3,000,000, 48, car) → ${quote.monthly_installment} HUF/month, APR ${quote.apr_pct}% (under 80,000)`);
  const shown = await customer.evaluate<string>(`document.querySelector('[data-testid="calculator"]')?.dataset.source ?? ''`);
  ok(shown === 'assistant', `the page's calculator shows the assistant's result (data-source=${shown})`);

  const elig = pageToolOutput<{ result: string }>(text(await call('check_eligibility', { amount: 3000000, term_months: 48, product: 'car' })));
  ok(elig.result === 'likely', `webmcp_check_eligibility → ${elig.result}`);

  const r1 = await fillAndWaitForNext('loan_details', { amount: 3000000, term_months: 48, purpose: 'car' });
  ok(r1.includes('personal_details'), 'the result names the next form (personal_details)');
  await expectTools('personal_details', 'step 2');

  const r2 = await fillAndWaitForNext('personal_details', {
    full_name: 'Demo customer',
    date_of_birth: '1988-04-12',
    address: 'Example utca 12, 1111 Budapest',
    phone: '+36 30 000 0000',
    email: 'demo.customer@example.com',
  });
  ok(r2.includes('income_details'), 'the result names the next form (income_details)');
  await expectTools('income_details', 'step 3');

  const r3 = await fillAndWaitForNext('income_details', { employer: 'Employer 1207', employment_type: 'permanent', net_monthly_income: 720000, monthly_obligations: 25000 });
  ok(r3.includes('Documents'), 'the result says step 4 (Documents) is next');
  await expectTools(null, 'step 4');

  const docs = pageToolOutput<{ missing: string[] }>(text(await call('list_missing_documents', {})));
  ok(docs.missing?.length === 2, `webmcp_list_missing_documents → missing: ${docs.missing?.join('; ')}`);

  const state = (await (await fetch(`${BASE}/api/dev/state`)).json()) as { loan_applications: { status: string; step: number; filled_by: Record<string, string> }[] };
  const app = state.loan_applications[0];
  ok(app?.status === 'draft' && app.step === 4, `database: application ${app?.status}, step ${app?.step}, filled by ${JSON.stringify(app?.filled_by)}; nothing signed`);
  if (ATTACH_CDP) {
    // Leave the demo as it was: a fresh seed, the loan tab back on step 1.
    await fetch(`${BASE}/api/dev/reset`, { method: 'POST' });
    await customer.send('Page.reload', { ignoreCache: true });
  }
  customer.close();
} catch (e) {
  failed = true;
  console.log(`FAIL ${(e as Error).message}`);
} finally {
  await client.close().catch(() => undefined);
  await chrome?.close();
  await stopServer();
  fs.closeSync(logFd);
  fs.rmSync(work, { recursive: true, force: true });
}

console.log(failed ? '\nLoan check FAILED.' : '\nThe live demo 2 script works through Playwright MCP (the customer clicked Next three times).');
process.exit(failed ? 1 : 0);
