/**
 * DevTools → Application → WebMCP in the demo window, opened and closed over CDP.
 *
 * Playwright MCP lists every open DevTools window as a tab of its own, and it may start the agent in one of them
 * (then the agent sees no page tools). So the live demos' agent closes them first (pnpm demo:agent), and
 * pnpm demo:devtools brings them back for the next mini demo.
 *
 *   pnpm demo:devtools           open DevTools on Application → WebMCP in every app tab of the demo window
 *   pnpm demo:devtools --close   close them
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CdpPage, waitFor, type PageTarget } from '../cdp.ts';
import { answers, cdpUrl, WINDOWS, type DemoWindow } from './config.ts';

type TargetInfo = { targetId: string; type: string; url: string; attached: boolean };

const isDevTools = (url: string) => url.startsWith('devtools://');
const isApp = (url: string) => url.startsWith('http://localhost:');

/** A CDP session on the browser itself (Target.* commands). */
export async function browserSession(w: DemoWindow): Promise<CdpPage> {
  const { webSocketDebuggerUrl } = (await (await fetch(`${cdpUrl(w)}/json/version`)).json()) as { webSocketDebuggerUrl: string };
  return CdpPage.attach({ id: 'browser', type: 'browser', url: '', webSocketDebuggerUrl });
}

async function pageTargets(browser: CdpPage): Promise<TargetInfo[]> {
  return (await browser.send<{ targetInfos: TargetInfo[] }>('Target.getTargets')).targetInfos.filter((t) => t.type === 'page');
}

/** Close every DevTools window of the demo window. Returns how many were open. */
export async function closeDevTools(w: DemoWindow = WINDOWS.webmcp): Promise<number> {
  const browser = await browserSession(w);
  try {
    const open = (await pageTargets(browser)).filter((t) => isDevTools(t.url));
    for (const t of open) await browser.send('Target.closeTarget', { targetId: t.targetId });
    await waitFor(async () => (await pageTargets(browser)).every((t) => !isDevTools(t.url)), 5_000, 200);
    return open.length;
  } finally {
    browser.close();
  }
}

/** In one DevTools window: show the Application panel and select its WebMCP item (the sidebar selects on mousedown). */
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

/**
 * Open DevTools (docked, as last time) for every app tab and select Application → WebMCP in each.
 * Returns how many DevTools windows show the WebMCP pane, and how many app tabs there are (at least the window's
 * own tabs, so a missing one shows as a shortfall).
 */
export async function openDevTools(w: DemoWindow = WINDOWS.webmcp): Promise<{ selected: number; tabs: number }> {
  const browser = await browserSession(w);
  try {
    // Right after a reload a tab can be missing from the list for a moment: wait for all of the window's tabs.
    const appTabs = async () => (await pageTargets(browser)).filter((t) => isApp(t.url));
    const tabs = await waitFor(async () => {
      const list = await appTabs();
      return list.length >= w.tabs.length ? list : null;
    }, 10_000, 250).catch(appTabs);
    const before = await pageTargets(browser);
    // Only tabs without DevTools: a second Target.openDevTools would just focus the open one, but we cannot tell
    // which frontend belongs to which tab, so open all of them from a clean state.
    if (before.some((t) => isDevTools(t.url))) await closeDevTools(w);
    for (const t of tabs) await browser.send('Target.openDevTools', { targetId: t.targetId });
    const frontends = await waitFor(async () => {
      const list = ((await (await fetch(`${cdpUrl(w)}/json/list`)).json()) as PageTarget[]).filter((t) => isDevTools(t.url));
      return list.length >= tabs.length ? list : null;
    }, 15_000, 250);
    let selected = 0;
    for (const target of frontends) {
      const page = await CdpPage.attach(target);
      try {
        if (await waitFor(() => page.evaluate<boolean>(SELECT_WEBMCP), 15_000, 500).catch(() => false)) selected++;
      } finally {
        page.close();
      }
    }
    return { selected, tabs: Math.max(tabs.length, w.tabs.length) };
  } finally {
    browser.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const w = WINDOWS.webmcp;
  if (!(await answers(`${cdpUrl(w)}/json/version`))) {
    console.error(`The ${w.title} is not open. Run pnpm demo:chrome first.`);
    process.exit(1);
  }
  if (process.argv.includes('--close')) {
    console.log(`DevTools closed in ${await closeDevTools(w)} tab(s).`);
  } else {
    const { selected, tabs } = await openDevTools(w);
    console.log(`${selected === tabs ? 'ok  ' : 'FAIL'} DevTools open on Application → WebMCP in ${selected} of ${tabs} tabs`);
    process.exit(selected === tabs ? 0 : 1);
  }
}
