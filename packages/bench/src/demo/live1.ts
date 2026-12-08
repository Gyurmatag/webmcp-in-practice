/**
 * The live demos, one command each (DEMO.md §3 and §4).
 *
 * pnpm demo:live1: opens the two demo windows if they are closed, reseeds the servers and resets the windows
 * (pnpm demo:reset), then puts them side by side (pnpm demo:tile). With --go it then starts both agents at once
 * with the live 1 prompt and shows the live log and the scoreboard (go.ts). Without --go it prints how to start
 * the interactive agents (pnpm demo:agent:ui, pnpm demo:agent) instead.
 *
 * pnpm demo:live2 (--live2): opens the demo window if it is closed, puts the windows back to their normal layout if
 * live demo 1 tiled them, then runs pnpm demo:reset. With --go it starts the loan agent with the live 2 prompt.
 *
 * Options with --go: --model <id>; --dry-run replays a saved real run instead of calling a model (--speed N,
 * default 1); --save-fixtures keeps this run as the replay. --auto-click (testing only) clicks Next for you.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_DIR } from '../paths.ts';
import { answers, cdpUrl, LIVE1_PROMPT, LIVE2_PROMPT, url, WINDOWS } from './config.ts';
import { runGo, type GoOptions, type GoSide } from './go.ts';
import { DEFAULT_MODEL, liveSide, prepareWindow } from './live.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const live2 = args.includes('--live2');
const goOptions: GoOptions = {
  demo: live2 ? 'live2' : 'live1',
  model: opt('--model') ?? DEFAULT_MODEL,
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

if (live2) {
  await needServers(3001);
  run('pnpm demo:chrome', 'chrome.ts');
  if (await answers(`${cdpUrl(WINDOWS['ui-automation'])}/json/version`)) run('pnpm demo:tile --restore', 'tile.ts', '--restore');
  run('pnpm demo:reset', 'reset.ts');
  if (args.includes('--go')) {
    const ok = await go([{ side: liveSide('bank', false), prompt: LIVE2_PROMPT, fixture: 'live2-webmcp' }]);
    if (ok && !goOptions.dryRun) {
      const state = (await (await fetch(url(3001, '/api/dev/state'))).json()) as { loan_applications: { id: string; status: string; step: number }[] };
      const a = state.loan_applications[0];
      console.log(a ? `\nApplication ${a.id}: ${a.status}, on step ${a.step} of 5. Nothing is signed: Review and sign is the customer's.` : '\nNo application was started.');
    }
    process.exit(ok ? 0 : 1);
  }
  console.log(`
Ready for live demo 2. Share the demo window, then:
  pnpm demo:live2 --go
or, to type the prompt yourself: pnpm demo:agent bank, check /mcp lists "browser", then paste:
  ${LIVE2_PROMPT}
When Next glows, click it within 30 seconds. Afterwards: /exit`);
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
