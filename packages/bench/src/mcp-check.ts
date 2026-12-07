/**
 * Starts each mode's MCP server exactly as the agent gets it and shows what the agent will see:
 * the tool list, the open page, and whether page tools exist. No model calls.
 *
 *  A: Playwright MCP --no-webmcp, Chrome with WebMCP off: no `webmcp_*` tools, `document.modelContext` undefined.
 *  B: the same Playwright MCP, Chrome with WebMCP on: after the first look at /board it offers the board's four
 *     tools as `webmcp_*`, a page tool call works, and the tools follow the page to /jobs/1042.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { buildApp, hasBuild, resetApp, startApp } from './app.ts';
import { pageToolOutput } from './agents/scripted.ts';
import { assertMode, launchChrome, MODE_LABEL, waitForApp, type Mode } from './chrome.ts';
import { mcpServer, PAGE_TOOL_PREFIX } from './mcp.ts';
import { START_PATH } from './tasks.ts';

const BOARD_TOOLS = ['assign_job', 'find_free_slots', 'get_schedule', 'reschedule_job'];
const JOB_TOOLS = ['cancel_job', 'find_free_slots', 'get_job'];

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-mcp-check-'));
if (!hasBuild() || process.argv.includes('--build')) await buildApp(console.log);
const app = await startApp({ port: 3390, dbPath: path.join(work, 'check.db'), logPath: path.join(work, 'server.log') });
let failed = false;

const text = (r: unknown) => ((r as { content?: { text?: string }[] }).content ?? []).map((c) => c.text ?? '').join('\n');
const expect = (ok: boolean, line: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${line}`);
  if (!ok) failed = true;
};

try {
  for (const mode of ['A', 'B'] as Mode[]) {
    await resetApp(app.baseUrl);
    const chrome = await launchChrome({ mode, port: 9390, startUrl: app.baseUrl + START_PATH, headed: false });
    const client = new Client({ name: 'bench-mcp-check', version: '0.0.0' });
    let listChanged = 0;
    client.setNotificationHandler(ToolListChangedNotificationSchema, async () => void listChanged++);
    try {
      const probe = await waitForApp(chrome.cdpUrl, mode, START_PATH);
      assertMode(mode, probe);
      const server = mcpServer(mode, chrome.cdpUrl, work);
      await client.connect(new StdioClientTransport({ command: server.command, args: server.args, stderr: 'ignore' }));
      const pageTools = async () => (await client.listTools()).tools.map((t) => t.name).filter((n) => n.startsWith(PAGE_TOOL_PREFIX)).map((n) => n.slice(PAGE_TOOL_PREFIX.length)).sort();
      const tools = (await client.listTools()).tools;
      console.log(`\n## Mode ${mode} (${MODE_LABEL[mode]}) · ${chrome.version}`);
      console.log(`At start: ${tools.length} MCP tools (${JSON.stringify(tools).length.toLocaleString('en-US')} chars of definitions): ${tools.map((t) => t.name).join(', ')}`);

      const snap = text(await client.callTool({ name: 'browser_snapshot', arguments: {} }));
      expect(snap.includes(START_PATH) && /Dispatch board \(demo\)/.test(snap), `browser_snapshot sees the board (${snap.length.toLocaleString('en-US')} chars)`);
      const mc = text(await client.callTool({ name: 'browser_evaluate', arguments: { function: '() => typeof document.modelContext' } }));

      if (mode === 'A') {
        expect(/undefined/.test(mc), `document.modelContext in the page: ${/undefined/.test(mc) ? 'undefined (WebMCP off, as intended)' : mc.slice(0, 200)}`);
        const names = await pageTools();
        expect(names.length === 0 && !/webmcp tool/i.test(snap), `no page tools offered after the snapshot (${names.length})`);
      } else {
        expect(/object/.test(mc), `document.modelContext in the page: ${/object/.test(mc) ? 'object (WebMCP on)' : mc.slice(0, 200)}`);
        const names = await pageTools();
        expect(JSON.stringify(names) === JSON.stringify(BOARD_TOOLS), `page tools on ${START_PATH} after the snapshot: ${names.join(', ')} (tools/list_changed ×${listChanged})`);
        const slots = await client.callTool({ name: `${PAGE_TOOL_PREFIX}find_free_slots`, arguments: { skill: 'gas', hours: 2, when: 'Thursday afternoon' } });
        const first = pageToolOutput<{ slots: { technician: string; from: string; to: string }[] }>(text(slots)).slots[0];
        expect(!slots.isError && first?.technician === 'T-2', `webmcp_find_free_slots(gas, 2 h, Thursday afternoon) → ${first ? `${first.technician} ${first.from}–${first.to}` : text(slots).slice(0, 200)}`);
        const bad = await client.callTool({ name: `${PAGE_TOOL_PREFIX}assign_job`, arguments: { job: 'J-0000', technician: 'T-1' } });
        expect(bad.isError === true, `webmcp_assign_job(J-0000) → isError: ${text(bad).split('\n').slice(0, 2).join(' ').slice(0, 160)}`);
        const nav = text(await client.callTool({ name: 'browser_navigate', arguments: { url: `${app.baseUrl}/jobs/1042` } }));
        const after = await pageTools();
        expect(JSON.stringify(after) === JSON.stringify(JOB_TOOLS), `after navigating to /jobs/1042: ${after.join(', ')} (${/(\d+) webmcp tools? available/.exec(nav)?.[0] ?? 'no count in the response'})`);
      }
    } catch (e) {
      failed = true;
      console.log(`FAIL mode ${mode}: ${(e as Error).message}`);
    } finally {
      await client.close().catch(() => undefined);
      await chrome.close();
    }
  }
} finally {
  await app.stop();
  fs.rmSync(work, { recursive: true, force: true });
}

console.log(failed ? '\nMCP check FAILED.' : '\nBoth modes are wired as intended.');
process.exit(failed ? 1 : 0);
