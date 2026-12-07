/**
 * Starts each mode's MCP server exactly as the agent gets it and shows what the agent will see:
 * the tool list, the open page, and whether page tools exist. No model calls.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { buildBank, resetBank, startBank } from './app.ts';
import { assertMode, launchChrome, MODE_LABEL, waitForApp, type Mode } from './chrome.ts';
import { mcpServer } from './mcp.ts';
import { BANK_DIR } from './paths.ts';
import { START_PATH } from './tasks.ts';

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-mcp-check-'));
if (!fs.existsSync(path.join(BANK_DIR, '.next/BUILD_ID')) || process.argv.includes('--build')) await buildBank(console.log);
const bank = await startBank({ port: 3390, dbPath: path.join(work, 'check.db'), logPath: path.join(work, 'server.log') });
let failed = false;

const text = (r: unknown) => ((r as { content?: { text?: string }[] }).content ?? []).map((c) => c.text ?? '').join('\n');

try {
  for (const mode of ['A', 'B'] as Mode[]) {
    await resetBank(bank.baseUrl);
    const chrome = await launchChrome({ mode, port: 9390, startUrl: bank.baseUrl + START_PATH, headed: false });
    const client = new Client({ name: 'bench-mcp-check', version: '0.0.0' });
    try {
      const probe = await waitForApp(chrome.cdpUrl, mode, START_PATH);
      assertMode(mode, probe);
      const server = mcpServer(mode, chrome.cdpUrl, work);
      await client.connect(new StdioClientTransport({ command: server.command, args: server.args, stderr: 'ignore' }));
      const tools = (await client.listTools()).tools.map((t) => t.name);
      const defsChars = JSON.stringify((await client.listTools()).tools).length;
      console.log(`\n## Mode ${mode} (${MODE_LABEL[mode]}) · ${chrome.version}`);
      console.log(`${tools.length} MCP tools (${defsChars.toLocaleString('en-US')} chars of definitions): ${tools.join(', ')}`);

      if (mode === 'A') {
        const snap = text(await client.callTool({ name: 'browser_snapshot', arguments: {} }));
        const sees = snap.includes('/accounts') && /Main account/.test(snap);
        const mc = text(await client.callTool({ name: 'browser_evaluate', arguments: { function: '() => typeof (document.modelContext ?? navigator.modelContext)' } }));
        console.log(`browser_snapshot sees the accounts page: ${sees ? 'yes' : 'NO'} (${snap.length.toLocaleString('en-US')} chars)`);
        console.log(`document.modelContext in the page: ${/undefined/.test(mc) ? 'undefined (WebMCP off, as intended)' : `PRESENT: ${mc.slice(0, 200)}`}`);
        if (!sees || !/undefined/.test(mc)) failed = true;
      } else {
        const pages = text(await client.callTool({ name: 'list_pages', arguments: {} }));
        const pageId = Number(/(\d+):/.exec(pages)?.[1] ?? 1);
        const listing = text(await client.callTool({ name: 'list_webmcp_tools', arguments: { pageId } }));
        const names = [...listing.matchAll(/name="([a-z_]+)"/g)].map((m) => m[1]);
        const snap = text(await client.callTool({ name: 'take_snapshot', arguments: { pageId } }));
        console.log(`list_pages: ${pages.replace(/\s+/g, ' ').slice(0, 160)}`);
        console.log(`list_webmcp_tools on ${START_PATH}: ${names.join(', ') || listing.slice(0, 300)}`);
        console.log(`take_snapshot: ${snap.length.toLocaleString('en-US')} chars`);
        if (!names.includes('get_accounts')) failed = true;
      }
    } catch (e) {
      failed = true;
      console.log(`Mode ${mode}: ${(e as Error).message}`);
    } finally {
      await client.close().catch(() => undefined);
      await chrome.close();
    }
  }
} finally {
  await bank.stop();
  fs.rmSync(work, { recursive: true, force: true });
}
console.log(failed ? '\nMCP check FAILED.' : '\nBoth modes are wired as intended.');
process.exit(failed ? 1 : 0);
