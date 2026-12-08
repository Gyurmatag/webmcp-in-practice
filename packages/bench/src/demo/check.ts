/**
 * pnpm demo:check: the demo setup end to end, without a model. It needs pnpm demo:start, pnpm demo:chrome and
 * pnpm demo:chrome:ui, and drives the visible windows through the same Playwright MCP setup the live agents use:
 *
 *   1. the three demo servers answer;
 *   2. WebMCP window: with DevTools closed (as demo:agent does), Playwright MCP lists only the app tabs, the board
 *      offers its four page tools, and webmcp_find_free_slots finds Thursday-afternoon gas slots (mini demo 1);
 *   3. UI-automation window: no page tools, no document.modelContext (live demo 1, left side);
 *   4. the loan script through Playwright MCP in the demo window, the harness clicking Next (live demo 2);
 *   5. everything back to the start: demo:reset, and DevTools on Application → WebMCP again.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CdpPage, listPages } from '../cdp.ts';
import { mcpServer, PAGE_TOOL_PREFIX } from '../mcp.ts';
import { BENCH_DIR } from '../paths.ts';
import { answers, cdpUrl, DEMO_APPS, DEMO_DIR, url, WINDOWS, type DemoWindow } from './config.ts';
import { closeDevTools, openDevTools } from './devtools.ts';
import { resetDemo } from './reset.ts';

let failed = false;
const ok = (pass: boolean, line: string) => {
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${line}`);
  if (!pass) failed = true;
};
type ToolResult = { content?: { text?: string }[]; isError?: boolean };
const text = (r: unknown) => ((r as ToolResult).content ?? []).map((c) => c.text ?? '').join('\n');

/** Playwright MCP attached to a demo window, as the live agent's config sets it up. */
async function connect(w: DemoWindow): Promise<Client> {
  const s = mcpServer(w.webmcp ? 'B' : 'A', cdpUrl(w), path.join(DEMO_DIR, 'mcp', `check-${w.kind}`));
  const client = new Client({ name: 'demo-check', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: s.command, args: s.args, stderr: 'ignore' }));
  return client;
}

async function tabs(client: Client): Promise<{ index: number; current: boolean; url: string }[]> {
  const listing = text(await client.callTool({ name: 'browser_tabs', arguments: { action: 'list' } }));
  return [...listing.matchAll(/- (\d+):( \(current\))?.*\]\((.*)\)/g)].map((m) => ({ index: Number(m[1]), current: !!m[2], url: m[3]! }));
}

const pageTools = async (client: Client) =>
  (await client.listTools()).tools.map((t) => t.name).filter((n) => n.startsWith(PAGE_TOOL_PREFIX)).map((n) => n.slice(PAGE_TOOL_PREFIX.length)).sort();

console.log('## 1. Demo servers');
for (const a of DEMO_APPS) ok(await answers(url(a.port, '/api/dev/state')), `${a.label} answers on :${a.port}`);
for (const w of Object.values(WINDOWS)) {
  const open = await answers(`${cdpUrl(w)}/json/version`);
  ok(open, `${w.title} is open (:${w.cdpPort})`);
  if (!open) {
    console.log(`\nStart it first: pnpm demo:chrome${w.webmcp ? '' : ':ui'}`);
    process.exit(1);
  }
}

console.log('\n## 2. WebMCP window, as the live agent sees it');
const w = WINDOWS.webmcp;
const appTabsBefore = (await listPages(cdpUrl(w))).filter((t) => t.url.startsWith('http://localhost:')).length;
const closed = await closeDevTools(w);
ok(true, `closed DevTools in ${closed} tab(s), as pnpm demo:agent does`);
let client = await connect(w);
try {
  const listed = await tabs(client);
  ok(listed.length === appTabsBefore && listed.every((t) => t.url.startsWith('http://localhost:')), `browser_tabs: ${listed.map((t) => `${t.index}${t.current ? '*' : ''} ${new URL(t.url).host}${new URL(t.url).pathname}`).join(', ')}`);
  const board = listed.find((t) => t.url.startsWith(url(3000, '/board')));
  await client.callTool({ name: 'browser_tabs', arguments: { action: 'select', index: board?.index ?? 0 } });
  await client.callTool({ name: 'browser_snapshot', arguments: {} });
  const names = await pageTools(client);
  ok(JSON.stringify(names) === JSON.stringify(['assign_job', 'find_free_slots', 'get_schedule', 'reschedule_job']), `board page tools: ${names.join(', ')}`);
  const slots = (await client.callTool({ name: `${PAGE_TOOL_PREFIX}find_free_slots`, arguments: { skill: 'gas', hours: 2, when: 'Thursday afternoon' } })) as ToolResult;
  const out = text(slots);
  ok(!slots.isError && /T-\d/.test(out), `webmcp_find_free_slots(gas, 2 h, Thursday afternoon): ${out.replace(/\s+/g, ' ').slice(0, 140)}…`);
} finally {
  await client.close();
}
const appTabsAfter = (await listPages(cdpUrl(w))).filter((t) => t.url.startsWith('http://localhost:')).length;
ok(appTabsAfter === appTabsBefore, `the window keeps its ${appTabsAfter} app tabs after Playwright MCP disconnects`);

console.log('\n## 3. UI-automation window');
const ui = WINDOWS['ui-automation'];
client = await connect(ui);
try {
  const listed = await tabs(client);
  ok(listed.length === 1 && listed[0]!.url.startsWith(url(3002, '/board')), `browser_tabs: ${listed.map((t) => t.url).join(', ')}`);
  await client.callTool({ name: 'browser_snapshot', arguments: {} });
  const names = await pageTools(client);
  ok(names.length === 0, `no page tools (--no-webmcp)${names.length ? `: ${names.join(', ')}` : ''}`);
} finally {
  await client.close();
}
const uiPage = await CdpPage.open(cdpUrl(ui), (u) => u.startsWith(url(3002)));
if (uiPage) {
  ok((await uiPage.evaluate<string>('typeof document.modelContext')) === 'undefined', 'document.modelContext is undefined (Chrome with WebMCP off)');
  uiPage.close();
}

console.log('\n## 4. Live demo 2 script in the demo window (the harness clicks Next)');
const loan = spawnSync(process.execPath, [path.join(BENCH_DIR, 'src/loan-check.ts'), '--base', url(3001), '--cdp', cdpUrl(w)], { stdio: 'inherit' });
ok(loan.status === 0, 'loan script through Playwright MCP');

console.log('\n## 5. Back to the start');
ok(await resetDemo(), 'demo:reset');
const { selected, tabs: tabCount } = await openDevTools(w);
ok(selected === tabCount, `DevTools open on Application → WebMCP in ${selected} of ${tabCount} tabs`);
const first = (await listPages(cdpUrl(w))).find((t) => t.url.startsWith(w.tabs[0]!));
if (first) await fetch(`${cdpUrl(w)}/json/activate/${first.id}`);

console.log(failed ? '\nDemo check FAILED.' : '\nDemo check passed: the demo setup works without a model.');
process.exit(failed ? 1 : 0);
