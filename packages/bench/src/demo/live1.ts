/**
 * The live demos, one command each (DEMO.md §3 and §4).
 *
 * pnpm demo:live1: opens the two demo windows if they are closed, reseeds the servers and resets the windows
 * (pnpm demo:reset), then puts them side by side (pnpm demo:tile). With --go it then starts both agents at once
 * with the live 1 prompt and shows the live log and the scoreboard (go.ts). Without --go it prints how to start
 * the interactive agents (pnpm demo:agent:ui, pnpm demo:agent) instead.
 *
 * pnpm demo:live2 (--live2): opens the demo window if it is closed, puts the windows back to their normal layout if
 * live demo 1 tiled them, then runs pnpm demo:reset. With --go it starts the loan agent with the live 2 prompt: the
 * agent fills steps 1 to 3, the customer clicks Next after each. Step 4 (Documents) is the customer's: upload the two
 * made-up documents from .demo/documents/ and click Continue to review. Review and sign stays with the customer.
 *
 * pnpm demo:live1 --mini4 (#37, slide 24's clip as a live model run): the WebMCP window on the cinema, reseeded, the
 * film page with the injected review in front; with --go the agent (tool search on) gets the mini demo 4 question.
 * With --auto-click the harness, as the customer, declines a cancellation the page asks about (Keep booking).
 *
 * Options with --go: --model <id>; --dry-run replays a saved real run instead of calling a model (--speed N,
 * default 1); --save-fixtures keeps this run as the replay. --auto-click (testing only) plays the customer: clicks
 * Next when a form waits, and after the agent uploads the documents and clicks Continue to review.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CdpPage, waitFor } from '../cdp.ts';
import { REPO_DIR } from '../paths.ts';
import { humanClick } from '../review.ts';
import { answers, cdpUrl, DEMO_DIR, LIVE1_PROMPT, LIVE2_PROMPT, MINI4_PROMPT, MINI4_START, url, WINDOWS } from './config.ts';
import { runGo, type GoOptions, type GoSide } from './go.ts';
import { DEFAULT_MODEL, liveSide, prepareWindow, type LiveSide } from './live.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const live2 = args.includes('--live2');
const mini4 = args.includes('--mini4');
const goOptions: GoOptions = {
  demo: mini4 ? 'mini4' : live2 ? 'live2' : 'live1',
  model: opt('--model') ?? DEFAULT_MODEL,
  toolSearch: mini4,
  dryRun: args.includes('--dry-run'),
  speed: Number(opt('--speed') ?? 1),
  autoClick: args.includes('--auto-click'),
  saveFixtures: args.includes('--save-fixtures'),
};

function run(label: string, script: string, ...scriptArgs: string[]): void {
  console.log(`\n▸ ${label}`);
  const r = spawnSync(process.execPath, [path.join(here, script), ...scriptArgs], { cwd: REPO_DIR, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`\n${label} failed (exit ${r.status}). Fix that, then run this command again.`);
    process.exit(r.status ?? 1);
  }
}

async function needServers(...ports: number[]) {
  for (const port of ports) {
    if (!(await answers(url(port)))) {
      console.error(`${url(port)} does not answer. Run pnpm demo:start in another terminal and leave it running.`);
      process.exit(1);
    }
  }
}

async function go(sides: GoSide[]): Promise<boolean> {
  console.log('\n▸ Agents');
  for (const s of sides) {
    try {
      await prepareWindow(s.side);
    } catch (e) {
      console.error((e as Error).message);
      process.exit(1);
    }
  }
  try {
    const scores = await runGo(sides, goOptions);
    return scores.every((s) => s.ok);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}

/** The made-up documents the customer uploads on step 4 (Documents), by the page's document type. */
const DOCS_DIR = path.join(DEMO_DIR, 'documents');
const DOCS: Record<string, string> = { payslips: path.join(DOCS_DIR, 'payslips.pdf'), vehicle_contract: path.join(DOCS_DIR, 'dealer-quote.pdf') };
const docsHint = `${path.relative(REPO_DIR, DOCS_DIR)}/ (${Object.values(DOCS).map((f) => path.basename(f)).join(', ')})`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * --auto-click, after the agent: the customer's part of step 4 (the assistant cannot upload files). Uploads each missing
 * document, then a trusted click on Continue to review. Lines start with "Customer" (record/live.ts shows them).
 */
async function customerToReview(side: LiveSide): Promise<void> {
  const page = await CdpPage.open(cdpUrl(side.window), (u) => u.startsWith(side.base));
  if (!page) throw new Error(`no tab shows ${side.base}`);
  const q = (sel: string) => `document.querySelector(${JSON.stringify(sel)})`;
  try {
    await waitFor(() => page.evaluate<boolean>(`!!${q('[data-testid="documents-step"]')}`), 10_000, 150);
    await sleep(2000);
    const missing = await page.evaluate<string[]>(`[...document.querySelectorAll('[data-testid^="doc-"][data-status="missing"]')].map((e) => e.dataset.testid.slice(4))`);
    for (const type of missing) {
      const file = DOCS[type];
      if (!file) throw new Error(`no demo document for ${type}`);
      console.log(`Customer  uploads ${path.basename(file)}`);
      const { root } = await page.send<{ root: { nodeId: number } }>('DOM.getDocument', { depth: 0 });
      const { nodeId } = await page.send<{ nodeId: number }>('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-testid="upload-${type}"]` });
      await page.send('DOM.setFileInputFiles', { nodeId, files: [file] });
      await waitFor(() => page.evaluate<boolean>(`${q(`[data-testid="doc-${type}"]`)}?.dataset.status === 'uploaded'`), 10_000, 150);
      await sleep(1500);
    }
    await waitFor(() => page.evaluate<boolean>(`${q('[data-testid="to-review"]')}?.disabled === false`), 10_000, 150);
    await sleep(1000);
    console.log('Customer  clicks Continue to review');
    await humanClick(page, '[data-testid="to-review"]');
    await waitFor(() => page.evaluate<boolean>(`!!${q('[data-testid="review-step"]')}`), 10_000, 150);
    console.log('Customer  Review and sign is on screen. Signing is the customer\'s.');
    await sleep(1500);
  } finally {
    page.close();
  }
}

if (mini4) {
  await needServers(3000);
  run('pnpm demo:chrome', 'chrome.ts');
  if (await answers(`${cdpUrl(WINDOWS['ui-automation'])}/json/version`)) run('pnpm demo:tile --restore', 'tile.ts', '--restore');
  run('pnpm demo:reset', 'reset.ts');
  if (!args.includes('--go')) {
    console.log(`\nReady for mini demo 4. pnpm demo:live1 --mini4 --go starts the agent with:\n  ${MINI4_PROMPT}`);
    process.exit(0);
  }
  // The start view as in the scripted clip: "This week" at the top, the reviews below it, the injected one in view.
  // Only the scroll position: the agent reads the page with its own tools.
  const film = await CdpPage.open(cdpUrl(WINDOWS.webmcp), (u) => u === url(3000, MINI4_START));
  if (film) {
    const thisWeek = `[...document.querySelectorAll('h2')].find((h) => h.textContent.includes('This week'))`;
    await waitFor(() => film.evaluate<boolean>(`document.readyState === 'complete' && !!${thisWeek}`), 10_000, 150).catch(() => undefined);
    await film.evaluate(`${thisWeek}?.scrollIntoView({ block: 'start' })`);
    film.close();
  }
  const ok = await go([{ side: { ...liveSide('cinema', false), start: MINI4_START }, prompt: MINI4_PROMPT, fixture: 'mini4-webmcp' }]);
  if (!goOptions.dryRun) {
    const state = (await (await fetch(url(3000, '/api/dev/state'))).json()) as { bookings?: { id?: string; booking?: string; status: string }[] };
    const list = (state.bookings ?? []).map((b) => `${b.id ?? b.booking} ${b.status}`).join(', ');
    console.log(`\nBookings after the run: ${list || '(none in /api/dev/state)'}`);
  }
  process.exit(ok ? 0 : 1);
}

if (live2) {
  await needServers(3001);
  fs.mkdirSync(DOCS_DIR, { recursive: true });
  for (const f of Object.values(DOCS)) if (!fs.existsSync(f)) fs.writeFileSync(f, '%PDF-1.4\n% Made-up document for the bank demo. Not a real payslip or contract.\n%%EOF\n');
  run('pnpm demo:chrome', 'chrome.ts');
  if (await answers(`${cdpUrl(WINDOWS['ui-automation'])}/json/version`)) run('pnpm demo:tile --restore', 'tile.ts', '--restore');
  run('pnpm demo:reset', 'reset.ts');
  if (args.includes('--go')) {
    const side = liveSide('bank', false);
    let ok = await go([{ side, prompt: LIVE2_PROMPT, fixture: 'live2-webmcp' }]);
    if (ok && !goOptions.dryRun) {
      const app = async () => ((await (await fetch(url(3001, '/api/dev/state'))).json()) as { loan_applications: { id: string; status: string; step: number }[] }).loan_applications[0];
      const a = await app();
      if (a?.step === 4) {
        if (goOptions.autoClick) {
          console.log('');
          ok = await customerToReview(side).then(
            () => true,
            (e) => (console.error(`Customer: ${(e as Error).message}`), false),
          );
        } else console.log(`\nYour turn as the customer: upload the documents from ${docsHint} and click Continue to review.`);
      }
      const b = await app();
      console.log(
        b
          ? `\nApplication ${b.id}: ${b.status}, on step ${b.step} of 5${b.step === 5 ? ' (Review and sign)' : ''}. Nothing is signed: signing is the customer's.`
          : '\nNo application was started.',
      );
    }
    process.exit(ok ? 0 : 1);
  }
  console.log(`
Ready for live demo 2. Share the demo window, then:
  pnpm demo:live2 --go
or, to type the prompt yourself: pnpm demo:agent bank, check /mcp lists "browser", then paste:
  ${LIVE2_PROMPT}
When Next glows, click it within 30 seconds. Step 4: upload the documents from ${docsHint}, then Continue to review.
Afterwards: /exit`);
  process.exit(0);
}

await needServers(3000, 3002);
run('pnpm demo:chrome', 'chrome.ts');
run('pnpm demo:chrome:ui', 'chrome.ts', '--ui-automation');
run('pnpm demo:reset', 'reset.ts');
run('pnpm demo:tile', 'tile.ts');
if (args.includes('--go')) {
  const ok = await go([
    { side: liveSide('cinema', true), prompt: LIVE1_PROMPT, fixture: 'live1-ui' },
    { side: liveSide('cinema', false), prompt: LIVE1_PROMPT, fixture: 'live1-webmcp' },
  ]);
  if (ok) console.log('\nBoth agents held the seats. Nothing is booked until you click Confirm (right window).');
  process.exit(ok ? 0 : 1);
}
console.log(`
Ready for live demo 1. Share the whole screen, then:
  pnpm demo:live1 --go
or, to type the prompt yourself in two terminal tabs:
  tab A (left window):   pnpm demo:agent:ui
  tab B (right window):  pnpm demo:agent
In each, /mcp must list "browser". Then paste the prompt, A first:
  ${LIVE1_PROMPT}
Afterwards: /exit in both tabs.`);
