// Drives Chrome DevTools MCP (--categoryExperimentalWebmcp) like a coding agent would:
// navigate to each banking route, list_webmcp_tools, then execute_webmcp_tool on every tool.
// Usage: node scripts/devtools-mcp-check.mjs [baseUrl]   (the bank app must be running)
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const base = process.argv[2] ?? 'http://localhost:3001';
const transport = new StdioClientTransport({
  command: 'npx',
  args: ['-y', 'chrome-devtools-mcp@latest', '--categoryExperimentalWebmcp', '--chromeArg=--enable-features=WebMCP', '--headless', '--isolated'],
  stderr: 'ignore',
});
const client = new Client({ name: 'webmcp-check', version: '0.1.0' });
await client.connect(transport);

const text = (r) => r.content.map((c) => c.text ?? '').join('\n');
const call = async (name, args = {}) => text(await client.callTool({ name, arguments: args }));
const withTimeout = (p, ms) => Promise.race([p, new Promise((resolve) => setTimeout(() => resolve('__TIMEOUT__'), ms))]);

await fetch(`${base}/api/dev/reset`, { method: 'POST' });
const pages = await call('list_pages');
const pageId = Number(/(\d+):/.exec(pages)?.[1] ?? 1);
let failures = 0;

async function visit(path) {
  await call('navigate_page', { pageId, type: 'url', url: base + path });
  let listing = '';
  for (let i = 0; i < 20; i++) {
    listing = await call('list_webmcp_tools', { pageId });
    if (/name/i.test(listing) || path === '/payees') break;
    await new Promise((r) => setTimeout(r, 250));
  }
  const names = [...listing.matchAll(/name="([a-z_]+)"/g)].map((m) => m[1]);
  console.log(`\n## ${path}\nlist_webmcp_tools → ${names.length ? names.join(", ") : "(none)"}`);
  return listing;
}

async function exec(toolName, input, expectError = false) {
  const out = await call('execute_webmcp_tool', { pageId, toolName, input: JSON.stringify(input) });
  const isError = /"isError":\s*true/.test(out) || /"status":\s*"(Error|Failed)/.test(out);
  const ok = expectError ? isError : !isError;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} execute_webmcp_tool ${toolName} ${JSON.stringify(input)}\n     → ${out.replace(/\s+/g, ' ').slice(0, 260)}`);
  return out;
}

const first = await visit('/accounts');
if (process.env.VERBOSE) console.log(first);
await exec('get_accounts', {});
await exec('list_payees', {});
await exec('draft_transfer', { amount: -5 }, true);
const draft = await exec('draft_transfer', { to: 'Landlord', amount: 25000, reference: 'Rent' });
const planId = /tp_[a-z0-9]+/.exec(draft)?.[0];

await visit(`/transfers/${planId}`);
await exec('get_transfer_status', { plan_id: planId });

await visit('/transactions');
await exec('search_transactions', { query: 'restaurants', period: 'last month' });
await exec('get_spending_summary', { period: 'November', category: 'restaurants' });
await exec('search_transactions', { period: 'next century' }, true);

await visit('/statements');
await exec('get_statement', { month: 'October', account: 'main' });
await exec('get_statement', { month: 'December' }, true);

await visit('/payees');

await visit('/cards');
await exec('freeze_card', { card: '4821' });
await exec('unfreeze_card', { card: '4821' });
// Declarative form without toolautosubmit: the call stays pending until a human clicks "Block card",
// and DevTools MCP serializes calls per page, so this is the last step.
const declarative = withTimeout(
  call('execute_webmcp_tool', { pageId, toolName: 'report_lost_card', input: JSON.stringify({ card_id: 'card_credit', reason: 'stolen' }) }).catch(
    (error) => `__ERROR__ ${error.message}`,
  ),
  4000,
);
const pending = await declarative;
console.log(
  pending === '__TIMEOUT__'
    ? 'ok   execute_webmcp_tool report_lost_card → form filled, waiting for the user to click "Block card" (no toolautosubmit)'
    : `info execute_webmcp_tool report_lost_card → ${String(pending).replace(/\s+/g, ' ').slice(0, 200)}`,
);
const state = await (await fetch(`${base}/api/dev/state`)).json();
const credit = state.cards.find((c) => c.id === 'card_credit');
console.log(`     DB card_credit status: ${credit.status} (expected active until the user clicks)`);
if (credit.status !== 'active') failures++;

console.log(`\n${failures === 0 ? 'All tools behaved as expected.' : `${failures} unexpected result(s).`}`);
await fetch(`${base}/api/dev/reset`, { method: 'POST' });
await client.close();
process.exit(failures ? 1 : 0);
