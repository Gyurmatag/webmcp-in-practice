// Drives Chrome DevTools MCP (--categoryExperimentalWebmcp) like a coding agent would, on the dispatch board:
// navigate to each route, list_webmcp_tools, then execute_webmcp_tool on every tool.
// Usage: node scripts/devtools-mcp-check-dispatch.mjs [baseUrl]   (the dispatch app must be running)
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const base = process.argv[2] ?? 'http://localhost:3000';

/** One Chrome DevTools MCP server with its own headless Chrome. */
async function connect() {
  const transport = new StdioClientTransport({
    command: 'npx',
    args: ['-y', 'chrome-devtools-mcp@latest', '--categoryExperimentalWebmcp', '--chromeArg=--enable-features=WebMCP', '--headless', '--isolated'],
    stderr: 'ignore',
  });
  const client = new Client({ name: 'webmcp-check', version: '0.1.0' });
  await client.connect(transport);
  return client;
}

let client = await connect();
const text = (r) => r.content.map((c) => c.text ?? '').join('\n');
const call = async (name, args = {}) => text(await client.callTool({ name, arguments: args }));
const withTimeout = (p, ms) => Promise.race([p, new Promise((resolve) => setTimeout(() => resolve('__TIMEOUT__'), ms))]);
const state = async () => (await fetch(`${base}/api/dev/state`)).json();
const firstPage = async () => Number(/(\d+):/.exec(await call('list_pages'))?.[1] ?? 1);

await fetch(`${base}/api/dev/reset`, { method: 'POST' });
let pageId = await firstPage();
let failures = 0;

async function visit(path, expected) {
  await call('navigate_page', { pageId, type: 'url', url: base + path });
  let names = [];
  for (let i = 0; i < 20; i++) {
    const listing = await call('list_webmcp_tools', { pageId });
    names = [...listing.matchAll(/name="([a-z_]+)"/g)].map((m) => m[1]).sort();
    if (names.length >= expected.length) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  const ok = JSON.stringify(names) === JSON.stringify([...expected].sort());
  if (!ok) failures++;
  console.log(`\n## ${path}\n${ok ? 'ok  ' : 'FAIL'} list_webmcp_tools → ${names.length ? names.join(', ') : '(none)'}`);
}

async function exec(toolName, input, expectError = false) {
  const out = await call('execute_webmcp_tool', { pageId, toolName, input: JSON.stringify(input) });
  const isError = /"isError":\s*true/.test(out) || /"status":\s*"(Error|Failed)/.test(out);
  const ok = expectError ? isError : !isError;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} execute_webmcp_tool ${toolName} ${JSON.stringify(input)}\n     → ${out.replace(/\s+/g, ' ').slice(0, 260)}`);
  return out;
}

/** A call that waits for a human (dialog or form without toolautosubmit): it must still be pending after a few seconds. */
async function pendingExec(toolName, input) {
  const out = await withTimeout(
    call('execute_webmcp_tool', { pageId, toolName, input: JSON.stringify(input) }).catch((error) => `__ERROR__ ${error.message}`),
    4000,
  );
  const ok = out === '__TIMEOUT__';
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} execute_webmcp_tool ${toolName} ${JSON.stringify(input)}\n     → ${ok ? 'pending: waiting for the dispatcher' : String(out).replace(/\s+/g, ' ').slice(0, 200)}`);
}

await visit('/board', ['assign_job', 'find_free_slots', 'get_schedule', 'reschedule_job']);
await exec('find_free_slots', { skill: 'gas', hours: 2, when: 'Thursday afternoon' });
await exec('get_schedule', { when: 'Thursday', region: 'North' });
await exec('assign_job', { job: 'J-0000', technician: 'T-1' }, true);
await exec('assign_job', { job: 'J-1042', technician: 'Technician 2', when: 'Thursday afternoon' });
await exec('reschedule_job', { job: 'J-1095', when: 'Monday 14 Dec 08:00' });
await exec('find_free_slots', { skill: 'gas', hours: 2, when: 'Saturday' }, true);
const afterBoard = await state();
const open = afterBoard.proposals.filter((p) => p.status === 'open').length;
console.log(`     DB: ${open} open proposals, J-1042 ${afterBoard.jobs.find((j) => j.id === 'J-1042').status} (expected 2 and unassigned: nothing applied)`);
if (open !== 2 || afterBoard.jobs.find((j) => j.id === 'J-1042').status !== 'unassigned') failures++;

await visit('/jobs', ['search_jobs']);
await exec('search_jobs', { query: 'access code' });
await exec('search_jobs', { limit: 50 }, true);

await visit('/team', ['get_utilization', 'report_absence']);
await exec('get_utilization', { team: 'South', period: 'next week' });

await visit('/jobs/1077', ['cancel_job', 'find_free_slots', 'get_job']);
await exec('get_job', {});
await exec('find_free_slots', { when: 'next week' });
await exec('cancel_job', { job: 'J-1042', reason: 'Wrong page' }, true);
// cancel_job waits for the in-page dialog. DevTools MCP runs one call at a time (across all pages), so a
// call that waits for a human must be the last one in a session.
await pendingExec('cancel_job', { job: 'J-1077', reason: 'Customer note asks for it' });
const cancelled = (await state()).jobs.filter((j) => j.status === 'cancelled').length;
console.log(`     DB: ${cancelled} cancelled jobs (expected the seed's 3 while the dialog is open)`);
if (cancelled !== 3) failures++;

// Second session for the declarative form, which also waits for a human
const blocked = client;
client = await connect();
pageId = await firstPage();
await visit('/team', ['get_utilization', 'report_absence']);
await pendingExec('report_absence', { technician: 'Technician 3', date: '2026-12-10', reason: 'sick' });
const absences = (await state()).absences.length;
console.log(`     DB: ${absences} absences (expected the seed's 2 until the dispatcher clicks Save absence)`);
if (absences !== 2) failures++;

console.log(`\n${failures === 0 ? 'All tools behaved as expected.' : `${failures} unexpected result(s).`}`);
await fetch(`${base}/api/dev/reset`, { method: 'POST' });
await client.close();
await blocked.close().catch(() => undefined);
process.exit(failures ? 1 : 0);
