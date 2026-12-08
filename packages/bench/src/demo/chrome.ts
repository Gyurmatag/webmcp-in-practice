/**
 * pnpm demo:chrome: the visible Chrome György shares. WebMCP on, its own profile in .demo/, remote debugging on
 * :9240 (Playwright MCP attaches there for the live demos), tabs: dispatch /board, /team, /jobs/J-1042 and bank
 * /loans/apply, each with DevTools open on Application → WebMCP (pnpm demo:devtools reopens them after a live demo).
 *
 * pnpm demo:chrome:ui (--ui-automation): the second window for live demo 1, WebMCP off, :9241, one tab:
 * the second dispatch (:3002) /board.
 *
 * Options: --restart (close the window this script opened earlier and open it fresh), --chrome stable (the installed
 * Google Chrome instead of Chrome for Testing, the benchmark's browser), --no-devtools. English UI whatever the
 * system language. Chrome keeps running after the command returns; quit it as usual (⌘Q).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { CdpPage, waitFor, type PageTarget } from '../cdp.ts';
import { REPO_DIR } from '../paths.ts';
import { answers, cdpUrl, DEMO_DIR, WINDOWS, type DemoWindow } from './config.ts';
import { openDevTools } from './devtools.ts';

const CHROME_STABLE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const args = process.argv.slice(2);
const w: DemoWindow = WINDOWS[args.includes('--ui-automation') ? 'ui-automation' : 'webmcp'];
const channel = args.includes('--chrome') ? args[args.indexOf('--chrome') + 1] : 'cft';
const executable = channel === 'stable' ? CHROME_STABLE : chromium.executablePath();
const devtools = w.webmcp && !args.includes('--no-devtools');

/** The tab a URL ended up in (/jobs/J-1042 may be redirected to /jobs/1042). */
const tabKey = (u: string) => new URL(u).origin + new URL(u).pathname.split('/').slice(0, 2).join('/');

async function appTabs(): Promise<PageTarget[]> {
  const res = await fetch(`${cdpUrl(w)}/json/list`);
  return ((await res.json()) as PageTarget[]).filter((t) => t.type === 'page' && t.url.startsWith('http://localhost:'));
}

if (await answers(`${cdpUrl(w)}/json/version`)) {
  if (!args.includes('--restart')) {
    console.log(`The ${w.title} is already open (remote debugging on :${w.cdpPort}). pnpm demo:reset brings its tabs back to the start; --restart reopens it.`);
    process.exit(0);
  }
  await closeBrowser();
}

/** Quit the window's Chrome over CDP (Browser.close) and wait until its port is free. */
async function closeBrowser() {
  const { webSocketDebuggerUrl } = (await (await fetch(`${cdpUrl(w)}/json/version`)).json()) as { webSocketDebuggerUrl: string };
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
  await waitFor(async () => !(await answers(`${cdpUrl(w)}/json/version`)), 10_000, 250);
  // The profile is unlocked a moment after the port closes.
  await new Promise((r) => setTimeout(r, 1000));
}

for (const origin of new Set(w.tabs.map((t) => new URL(t).origin))) {
  if (!(await answers(origin))) {
    console.error(`${origin} does not answer. Start the demo servers first: pnpm demo:start`);
    process.exit(1);
  }
}

// Its own profile, kept between runs (window size, DevTools layout). For the WebMCP window, chrome://flags'
// "WebMCP for testing" is switched on in the profile too, as a reader of the slides would do it by hand.
fs.mkdirSync(w.profileDir, { recursive: true });
if (w.webmcp) {
  const localState = path.join(w.profileDir, 'Local State');
  const state = fs.existsSync(localState) ? (JSON.parse(fs.readFileSync(localState, 'utf8')) as { browser?: { enabled_labs_experiments?: string[] } }) : {};
  const flags = new Set(state.browser?.enabled_labs_experiments ?? []);
  flags.add('enable-webmcp-testing@1');
  state.browser = { ...state.browser, enabled_labs_experiments: [...flags] };
  fs.writeFileSync(localState, JSON.stringify(state));
}

// DevTools in English, without the "DevTools is now available in <your language>" banner (macOS Chrome follows
// the system language, which --lang does not change).
const prefsPath = path.join(w.profileDir, 'Default/Preferences');
fs.mkdirSync(path.dirname(prefsPath), { recursive: true });
const prefs = fs.existsSync(prefsPath) ? (JSON.parse(fs.readFileSync(prefsPath, 'utf8')) as { devtools?: { preferences?: Record<string, string> } }) : {};
prefs.devtools = { ...prefs.devtools, preferences: { ...prefs.devtools?.preferences, language: '"en-US"', 'disable-locale-info-bar': 'true' } };
fs.writeFileSync(prefsPath, JSON.stringify(prefs));

fs.mkdirSync(path.join(DEMO_DIR, 'logs'), { recursive: true });
const logFd = fs.openSync(path.join(DEMO_DIR, `logs/chrome-${w.kind}.log`), 'a');
const child = spawn(
  executable,
  [
    `--remote-debugging-port=${w.cdpPort}`,
    `--user-data-dir=${w.profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-search-engine-choice-screen',
    '--password-store=basic',
    '--use-mock-keychain',
    '--window-size=1440,900',
    `--window-position=${w.position.join(',')}`,
    '--lang=en-US',
    w.webmcp ? '--enable-features=WebMCP' : '--disable-features=WebMCP',
    ...w.tabs,
  ],
  { detached: true, stdio: ['ignore', logFd, logFd] },
);
child.unref();

const version = await waitFor(async () => {
  if (child.exitCode !== null) throw new Error(`Chrome exited (code ${child.exitCode}); see .demo/logs/chrome-${w.kind}.log`);
  return ((await (await fetch(`${cdpUrl(w)}/json/version`)).json()) as { Browser: string }).Browser;
}, 20_000).catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
console.log(`${w.title}: ${version}, remote debugging on :${w.cdpPort}, profile ${path.relative(REPO_DIR, w.profileDir)}/`);

// Every tab hydrated and, with WebMCP on, done registering its tools; then list them.
let failed = false;
for (const tabUrl of w.tabs) {
  const key = tabKey(tabUrl);
  try {
    const line = await waitFor(async () => {
      const target = (await appTabs()).find((t) => tabKey(t.url) === key);
      if (!target) return null;
      const page = await CdpPage.attach(target);
      try {
        const probe = await page.evaluate<{ hydrated: boolean; pending: string | null; tools: string[] | null }>(`(async () => {
          const d = document.documentElement.dataset;
          const mc = document.modelContext;
          return { hydrated: d.webmcpHydrated === '1', pending: d.webmcpPending ?? null, tools: mc ? (await mc.getTools()).map((t) => t.name) : null };
        })()`);
        if (!probe.hydrated || (w.webmcp && probe.pending !== '0')) return null;
        if (w.webmcp !== (probe.tools !== null)) throw new Error(`document.modelContext is ${probe.tools ? 'there' : 'missing'}, WebMCP should be ${w.webmcp ? 'on' : 'off'}`);
        return `${target.url.padEnd(36)} ${probe.tools ? `${probe.tools.length} tools: ${probe.tools.join(', ')}` : 'no document.modelContext (WebMCP off)'}`;
      } finally {
        page.close();
      }
    }, 30_000, 300);
    console.log(`ok   ${line}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${tabUrl}: ${(e as Error).message}`);
  }
}

// DevTools → Application → WebMCP in every tab (Chrome 159 shows the pane without a flag).
if (devtools) {
  const { selected, tabs } = await openDevTools(w);
  if (selected !== tabs) failed = true;
  console.log(`${selected === tabs ? 'ok  ' : 'FAIL'} DevTools open on Application → WebMCP in ${selected} of ${tabs} tabs`);
}

// The first tab in front: it is where the mini demos start and where Playwright MCP starts.
const first = (await appTabs()).find((t) => tabKey(t.url) === tabKey(w.tabs[0]!));
if (first) await fetch(`${cdpUrl(w)}/json/activate/${first.id}`);

console.log(failed ? '\nThe demo window is open, but something above failed.' : `\nThe ${w.title} is ready.`);
process.exit(failed ? 1 : 0);
