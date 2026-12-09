/**
 * The DevTools screenshot for the backup slide (docs/media/devtools-webmcp-pane.png, 2000×1250): DevTools →
 * Application → WebMCP on the live demo 1 show page (/shows/S-1062) in the demo Chrome, after three real tool calls
 * (find_seats, hold_seats, get_film) made through Playwright MCP, as an agent makes them. No model.
 *
 *   node src/record/devtools-shot.ts
 *
 * Needs pnpm demo:start and the demo Chrome (pnpm demo:chrome). It resets the demo first and again at the end, and
 * closes the DevTools window it opened.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CdpPage, listPages, waitFor } from '../cdp.ts';
import { cdpUrl, url, WINDOWS } from '../demo/config.ts';
import { browserSession, closeDevTools } from '../demo/devtools.ts';
import { mcpServer, PAGE_TOOL_PREFIX } from '../mcp.ts';
import { REPO_DIR } from '../paths.ts';

const w = WINDOWS.webmcp;
const SHOW = url(3000, '/shows/S-1062');
const OUT = path.join(REPO_DIR, 'docs/media/devtools-webmcp-pane.png');
const reset = () => execFileSync(process.execPath, [path.join(REPO_DIR, 'packages/bench/src/demo/reset.ts')], { cwd: REPO_DIR, stdio: 'inherit' });

reset();
await closeDevTools(w);
const tab = await waitFor(async () => (await listPages(cdpUrl(w))).find((t) => t.url === SHOW), 10_000);
await fetch(`${cdpUrl(w)}/json/activate/${tab.id}`);

// DevTools first, so the WebMCP pane logs the calls
const browser = await browserSession(w);
await browser.send('Target.openDevTools', { targetId: tab.id });
browser.close();
const frontendTarget = await waitFor(async () => (await listPages(cdpUrl(w))).find((t) => t.url.startsWith('devtools://')), 15_000);
const frontend = await CdpPage.attach(frontendTarget);
const SELECT_WEBMCP = `(async () => {
  const UI = await import('./ui/legacy/legacy.js');
  await UI.ViewManager.ViewManager.instance().showView('resources');
  const find = (root) => {
    for (const el of root.querySelectorAll('li[role=treeitem]')) if (el.querySelector('.tree-element-title')?.textContent?.trim() === 'WebMCP') return el;
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { const hit = find(el.shadowRoot); if (hit) return hit; }
    return null;
  };
  const item = find(document);
  if (!item) return false;
  if (item.getAttribute('aria-selected') !== 'true') item.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true, button: 0 }));
  return item.getAttribute('aria-selected') === 'true';
})()`;
await waitFor(() => frontend.evaluate<boolean>(SELECT_WEBMCP), 15_000, 500);

// Three real calls, as an agent makes them (Playwright MCP over CDP, on the show page's tab)
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'devtools-shot-'));
const mcp = mcpServer('B', cdpUrl(w), work);
const client = new Client({ name: 'devtools-shot', version: '0.0.0' });
await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, stderr: 'ignore' }));
const text = (r: Awaited<ReturnType<Client['callTool']>>) => (r.content as { text?: string }[]).map((c) => c.text ?? '').join('\n');
const tabs = text(await client.callTool({ name: 'browser_tabs', arguments: { action: 'list' } }));
const index = tabs
  .split('\n')
  .map((l) => /^- (\d+):.*\((.*)\)\s*$/.exec(l))
  .find((m) => m?.[2] === SHOW)?.[1];
if (index === undefined) throw new Error(`no tab ${SHOW} in:\n${tabs}`);
await client.callTool({ name: 'browser_tabs', arguments: { action: 'select', index: Number(index) } });
const calls: [string, Record<string, unknown>][] = [
  ['find_seats', { count: 2, area: 'middle' }],
  ['hold_seats', { show: 'S-1062', seats: ['F9', 'F10'] }],
  ['get_film', {}],
];
for (const [name, args] of calls) {
  const r = await client.callTool({ name: PAGE_TOOL_PREFIX + name, arguments: args }, undefined, { timeout: 60_000 });
  console.log(`${r.isError ? 'FAIL' : 'ok  '} ${name} ${JSON.stringify(args)}: ${text(r).replace(/\s+/g, ' ').slice(0, 110)}`);
  if (r.isError) process.exitCode = 1;
}
const listed = (await client.listTools()).tools.map((t) => t.name).filter((n) => n.startsWith(PAGE_TOOL_PREFIX));
console.log(`page tools: ${listed.map((n) => n.slice(PAGE_TOOL_PREFIX.length)).join(', ')}`);
await client.close();

// Undocked (docked, the frontend leaves the page's area empty), dark, 1000×625 CSS px at 2× (as the earlier shot).
// The dark theme is emulated on the frontend only; no DevTools setting changes. Then everything back.
const dock = (side?: string) =>
  frontend.evaluate<string>(`(async () => {
    const UI = await import('./ui/legacy/legacy.js');
    const d = UI.DockController.DockController.instance();
    const before = d.dockSide();
    ${side ? `d.setDockSide(${JSON.stringify(side)});` : ''}
    return before;
  })()`);
const docked = await dock('undocked');
await frontend.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
await frontend.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 625, deviceScaleFactor: 2, mobile: false });
await new Promise((r) => setTimeout(r, 2000));
const { data } = await frontend.send<{ data: string }>('Page.captureScreenshot', { format: 'png' });
await frontend.send('Emulation.clearDeviceMetricsOverride');
await frontend.send('Emulation.setEmulatedMedia', { features: [] });
await dock(docked);
fs.writeFileSync(OUT, Buffer.from(data, 'base64'));
frontend.close();
console.log(`${path.relative(REPO_DIR, OUT)} written`);

await closeDevTools(w);
reset();
