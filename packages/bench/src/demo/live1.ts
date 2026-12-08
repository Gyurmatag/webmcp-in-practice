/**
 * pnpm demo:live1: everything live demo 1 needs, in one command. Opens the two demo windows if they are closed,
 * reseeds the servers and resets the windows (pnpm demo:reset), then puts them side by side (pnpm demo:tile).
 * The two agents still start in their own terminal tabs: pnpm demo:agent:ui (left) and pnpm demo:agent (right).
 *
 * pnpm demo:minis (--minis): back to the mini-demo layout after a live demo (pnpm demo:tile --restore, then
 * pnpm demo:devtools). If the agent closed some of the demo window's tabs, it reopens the window instead
 * (pnpm demo:chrome --restart), so all four tabs are back.
 *
 * pnpm demo:live2 (--live2): live demo 2. Opens the demo window if it is closed, puts the windows back to their
 * normal layout if live demo 1 tiled them, then runs pnpm demo:reset. Start the agent with pnpm demo:agent bank.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_DIR } from '../paths.ts';
import { listPages } from '../cdp.ts';
import { answers, cdpUrl, tabKey, url, WINDOWS } from './config.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

function run(label: string, script: string, ...args: string[]): void {
  console.log(`\n▸ ${label}`);
  const r = spawnSync(process.execPath, [path.join(here, script), ...args], { cwd: REPO_DIR, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`\n${label} failed (exit ${r.status}). Fix that, then run this command again.`);
    process.exit(r.status ?? 1);
  }
}

if (process.argv.includes('--minis')) {
  // The mini demos need all of the demo window's start tabs, and a live demo's agent can close tabs. If one is
  // missing (or the window is closed), pnpm demo:chrome opens the window afresh: every tab, DevTools on WebMCP.
  const w = WINDOWS.webmcp;
  const isOpen = await answers(`${cdpUrl(w)}/json/version`);
  const open = isOpen ? new Set((await listPages(cdpUrl(w))).map((t) => tabKey(t.url))) : new Set<string>();
  const missing = w.tabs.filter((t) => !open.has(tabKey(t)));
  if (!isOpen) run('pnpm demo:chrome', 'chrome.ts');
  else if (missing.length) run(`pnpm demo:chrome --restart (${missing.length} of its ${w.tabs.length} tabs are closed)`, 'chrome.ts', '--restart');
  run('pnpm demo:tile --restore', 'tile.ts', '--restore');
  if (isOpen && !missing.length) run('pnpm demo:devtools', 'devtools.ts');
  console.log('\nMini-demo layout is back. Share the demo window again.');
  process.exit(0);
}

if (process.argv.includes('--live2')) {
  if (!(await answers(url(3001)))) {
    console.error(`${url(3001)} does not answer. Run pnpm demo:start in another terminal and leave it running.`);
    process.exit(1);
  }
  run('pnpm demo:chrome', 'chrome.ts');
  if (await answers(`${cdpUrl(WINDOWS['ui-automation'])}/json/version`)) run('pnpm demo:tile --restore', 'tile.ts', '--restore');
  run('pnpm demo:reset', 'reset.ts');
  console.log(`
Ready for live demo 2. Share the demo window, then in one terminal tab:
  pnpm demo:agent bank
Check /mcp lists "browser", then paste the prompt:
  I need 3 million forints for a car, over 4 years. What would I pay a month? If it's under 80,000, start the application.
When Next glows, click it within 30 seconds. Afterwards: /exit`);
  process.exit(0);
}

for (const port of [3000, 3002]) {
  if (!(await answers(url(port)))) {
    console.error(`${url(port)} does not answer. Run pnpm demo:start in another terminal and leave it running.`);
    process.exit(1);
  }
}
run('pnpm demo:chrome', 'chrome.ts');
run('pnpm demo:chrome:ui', 'chrome.ts', '--ui-automation');
run('pnpm demo:reset', 'reset.ts');
run('pnpm demo:tile', 'tile.ts');
console.log(`
Ready for live demo 1. Share the whole screen, then:
  tab A (left window):   pnpm demo:agent:ui
  tab B (right window):  pnpm demo:agent
In each, /mcp must list "browser". Then paste the prompt, A first:
  Find a gas-certified technician for job 1042 on Thursday afternoon and schedule it.
Afterwards: /exit in both tabs, then pnpm demo:minis`);
