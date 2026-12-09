/**
 * pnpm demo:tile: live demo 1 side by side, as in the backup video. The UI-automation window (WebMCP off, mode A)
 * takes the left half of the screen, the demo window (WebMCP on, mode B) the right half, both full height.
 *
 *   pnpm demo:tile             side by side
 *   pnpm demo:tile --restore   both back to 1440×900 at their start positions (for the mini demos and live demo 2);
 *                              a window that is closed is skipped
 *
 * DEMO_TILE_SIZE=1440x900 makes each window that size, still side by side (the live recordings, record/live.ts: on a
 * wide screen, half a screen makes the pages too small to read in a video).
 */
import { CdpPage, listPages } from '../cdp.ts';
import { answers, cdpUrl, WINDOWS, type DemoWindow } from './config.ts';
import { browserSession } from './devtools.ts';

type Bounds = { left: number; top: number; width: number; height: number };

const restore = process.argv.includes('--restore');
const order: DemoWindow[] = [];

// Side by side needs both windows; --restore puts back whichever is open.
for (const w of [WINDOWS['ui-automation'], WINDOWS.webmcp]) {
  if (await answers(`${cdpUrl(w)}/json/version`)) order.push(w);
  else if (restore) console.log(`skip ${w.title}: not open`);
  else {
    console.error(`The ${w.title} is not open. Run pnpm demo:chrome${w.webmcp ? '' : ':ui'} first.`);
    process.exit(1);
  }
}
if (!order.length) process.exit(0);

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

const area = await screenArea(order.at(-1)!);
const half = Math.floor(area.width / 2);
const size = /^(\d+)x(\d+)$/.exec(process.env.DEMO_TILE_SIZE ?? '');
const [width, height] = size ? [Math.min(half, Number(size[1])), Math.min(area.height, Number(size[2]))] : [half, area.height];
for (const [i, w] of order.entries()) {
  const bounds = restore
    ? { left: area.left + w.position[0], top: area.top + w.position[1], width: 1440, height: 900 }
    : { left: area.left + i * width, top: area.top, width, height };
  await place(w, bounds);
  console.log(`ok   ${w.title}: ${bounds.width}×${bounds.height} at ${bounds.left},${bounds.top}`);
}
