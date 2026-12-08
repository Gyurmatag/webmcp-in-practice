/**
 * pnpm demo:reset: reseed every running demo server without restarting it, then bring the demo windows back to
 * the start: cookies cleared (signed in as the demo customer again, not as a guest), each start tab reloaded, and a
 * tab an agent navigated elsewhere (a show page, ?day=…) sent back to a start page that has no tab.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CdpPage, listPages } from '../cdp.ts';
import { answers, cdpUrl, DEMO_APPS, url, WINDOWS } from './config.ts';

export async function resetDemo(log: (s: string) => void = console.log): Promise<boolean> {
  let ok = true;
  for (const a of DEMO_APPS) {
    if (!(await answers(url(a.port, '/api/dev/state')))) {
      log(`skip ${a.label} (:${a.port}): not running`);
      continue;
    }
    // Reseeding is idempotent, so a request that lost a stale keep-alive socket is simply sent again.
    const reset = () => fetch(url(a.port, '/api/dev/reset'), { method: 'POST' });
    const res = await reset().catch(reset);
    log(`${res.ok ? 'ok  ' : 'FAIL'} ${a.label} (:${a.port}) reseeded${res.ok ? '' : `: ${res.status} ${await res.text()}`}`);
    if (!res.ok) ok = false;
  }
  for (const w of Object.values(WINDOWS)) {
    const pages = await listPages(cdpUrl(w)).catch(() => null);
    if (!pages) {
      log(`skip ${w.title}: not open`);
      continue;
    }
    const appTabs = pages.filter((p) => DEMO_APPS.some((a) => p.url.startsWith(url(a.port))));
    if (appTabs.length) {
      const first = await CdpPage.attach(appTabs[0]!);
      await first.send('Network.clearBrowserCookies');
      first.close();
    }
    const free = [...w.tabs];
    const elsewhere = appTabs.filter((t) => {
      const i = free.indexOf(t.url);
      if (i >= 0) free.splice(i, 1);
      return i < 0;
    });
    let moved = 0;
    for (const tab of appTabs) {
      const page = await CdpPage.attach(tab);
      const target = elsewhere.includes(tab) ? free.shift() : undefined;
      if (target) {
        await page.send('Page.navigate', { url: target });
        moved++;
      } else await page.send('Page.reload', { ignoreCache: true });
      page.close();
    }
    log(`ok   ${w.title}: cookies cleared, ${appTabs.length} app tab(s) reloaded${moved ? `, ${moved} of them back on their start page` : ''}`);
  }
  return ok;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) process.exit((await resetDemo()) ? 0 : 1);
