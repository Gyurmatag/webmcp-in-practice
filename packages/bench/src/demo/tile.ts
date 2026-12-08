/**
 * pnpm demo:tile: live demo 1 side by side, as in the backup video. The UI-automation window (WebMCP off, mode A)
 * takes the left half of the screen, the demo window (WebMCP on, mode B) the right half, both full height.
 *
 *   pnpm demo:tile             side by side
 *   pnpm demo:tile --restore   both back to 1440×900 at their start positions (for the mini demos and live demo 2)
 */
import { CdpPage, listPages } from '../cdp.ts';
import { answers, cdpUrl, WINDOWS, type DemoWindow } from './config.ts';
import { browserSession } from './devtools.ts';

type Bounds = { left: number; top: number; width: number; height: number };

const restore = process.argv.includes('--restore');
const order: DemoWindow[] = [WINDOWS['ui-automation'], WINDOWS.webmcp];

for (const w of order) {
  if (!(await answers(`${cdpUrl(w)}/json/version`))) {
    console.error(`The ${w.title} is not open. Run pnpm demo:chrome${w.webmcp ? '' : ':ui'} first.`);
    process.exit(1);
  }
}

/** The screen's usable area (without the menu bar and the Dock), as a page in the window sees it. */
async function screenArea(w: DemoWindow): Promise<Bounds> {
  const tab = (await listPages(cdpUrl(w))).find((t) => t.url.startsWith('http://localhost:'));
  if (!tab) throw new Error(`The ${w.title} has no app tab.`);
  const page = await CdpPage.attach(tab);
  try {
    return await page.evaluate<Bounds>('({ left: screen.availLeft, top: screen.availTop, width: screen.availWidth, height: screen.availHeight })');
  } finally {
    page.close();
  }
}

async function place(w: DemoWindow, bounds: Bounds) {
  const tab = (await listPages(cdpUrl(w))).find((t) => t.url.startsWith('http://localhost:'));
  if (!tab) throw new Error(`The ${w.title} has no app tab.`);
  const browser = await browserSession(w);
  try {
    const { windowId } = await browser.send<{ windowId: number }>('Browser.getWindowForTarget', { targetId: tab.id });
    // A maximized or full-screen window has to become a normal one before it takes a size.
    await browser.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
    await browser.send('Browser.setWindowBounds', { windowId, bounds });
    await fetch(`${cdpUrl(w)}/json/activate/${tab.id}`);
  } finally {
    browser.close();
  }
}

const area = await screenArea(WINDOWS.webmcp);
const half = Math.floor(area.width / 2);
for (const [i, w] of order.entries()) {
  const bounds = restore
    ? { left: area.left + w.position[0], top: area.top + w.position[1], width: 1440, height: 900 }
    : { left: area.left + i * half, top: area.top, width: half, height: area.height };
  await place(w, bounds);
  console.log(`ok   ${w.title}: ${bounds.width}×${bounds.height} at ${bounds.left},${bounds.top}`);
}
