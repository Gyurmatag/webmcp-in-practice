/**
 * Recordings for the talk (BRIEF.md, Phase D), into assets/. All are laid out on a 1440×900 canvas from 2× captures;
 * the MP4s come out at 1920×1200 (1080p playback on Google Drive), each with a first-frame poster PNG next to it,
 * and the GIFs at 1440×900:
 *
 *   backup-demo1.mp4         cinema task 4 (live demo 1), A and B side by side: replays of two real runs
 *   hook-ui-automation.mp4   the same mode A replay, sped up to about 20 s
 *   backup-demo2.mp4         Demo 2's live script on the bank (scripted, no model; the customer's clicks)
 *   mini-1-find-seats.gif, mini-2-refund-form.gif, mini-3-tools-follow-page.gif, mini-4-injection.gif (cinema)
 *
 *   node src/record/assets.ts [--results <folder>] [--only demo1,hook,demo2,mini] [--minis 1,2,3,4] [--rerender]
 *
 * The replays pick, per mode, the successful task 4 run closest to that mode's median time. Captures stay in
 * packages/bench/.recordings/ so --rerender can lay them out again without recording.
 * Uses the existing production builds of apps/cinema and apps/bank (no build here).
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { readCsv } from '../csv.ts';
import { BENCH_DIR, REPO_DIR, RESULTS_DIR } from '../paths.ts';
import { CINEMA } from '../profile.ts';
import { mini1FindSeats, mini2RefundForm, mini3ToolsFollowPage, mini4Injection } from './cinema-scenes.ts';
import { render } from './render.ts';
import { replayRun, type ReplayResult } from './replay.ts';
import { bankApp, cinemaApp, loanScript, recordScene } from './scenes.ts';

const { values } = parseArgs({
  options: {
    results: { type: 'string' },
    only: { type: 'string', default: 'demo1,hook,demo2,mini' },
    rerender: { type: 'boolean', default: false },
    // Which mini demos to record (with --only mini): e.g. --minis 3 after an app change that only affects mini 3
    minis: { type: 'string', default: '1,2,3,4' },
  },
});
const only = new Set(values.only.split(',').map((s) => s.trim()));
const WORK = path.join(BENCH_DIR, '.recordings');
const CAPTURES = path.join(WORK, 'captures');
const ASSETS = path.join(REPO_DIR, 'assets');
fs.mkdirSync(CAPTURES, { recursive: true });
fs.mkdirSync(ASSETS, { recursive: true });
const out = (name: string) => path.join(ASSETS, name);
const poster = (video: string) => out(video.replace(/\.mp4$/, '-poster.png'));
const cap = (name: string) => path.join(CAPTURES, name);

function latestResults(): string {
  const dirs = fs.readdirSync(RESULTS_DIR).filter((d) => /-cinema-.*-n10$/.test(d)).sort();
  if (!dirs.length) throw new Error('no cinema n10 results folder; pass --results');
  return path.join(RESULTS_DIR, dirs[dirs.length - 1]!);
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};

/** The successful task 4 run of this mode whose duration is closest to the mode's median. */
function pickRun(resultsDir: string, mode: 'ui_automation' | 'webmcp'): string {
  const rows = readCsv(path.join(resultsDir, 'results.csv')).filter((r) => r.task === '4' && r.mode === mode && r.success === '1');
  if (!rows.length) throw new Error(`no successful task 4 run in ${mode}`);
  const m = median(rows.map((r) => Number(r.duration_ms)));
  const best = rows.sort((a, b) => Math.abs(Number(a.duration_ms) - m) - Math.abs(Number(b.duration_ms) - m) || Number(a.run) - Number(b.run))[0]!;
  return path.join(resultsDir, 'runs', `t04-${mode}-r${best.run!.padStart(2, '0')}`);
}

const secs = (ms: number) => (ms / 1000).toFixed(1);
const kTok = (n: number) => `${Math.round(n / 1000)}k`;

async function replays(): Promise<{ A: ReplayResult; B: ReplayResult; resultsDir: string }> {
  const resultsDir = values.results ? path.resolve(values.results) : latestResults();
  const file = path.join(WORK, 'replays.json');
  if (values.rerender && fs.existsSync(file)) {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as { A: ReplayResult; B: ReplayResult };
    // The committed replays were recorded in a worktree of the benchmark-time app (DEMO.md §6); its captures went
    // with it. Captures left here from a replay that didn't reproduce must not be laid out again.
    if (!saved.A.reproduced || !saved.B.reproduced)
      throw new Error(`${file} holds a replay that did not reproduce its run. Record the replays again on the benchmark-time app (DEMO.md §6) instead of --rerender.`);
    return { ...saved, resultsDir };
  }
  const A = await replayRun(CINEMA, pickRun(resultsDir, 'ui_automation'), cap('task4-A'), { app: 3381, cdp: 9381 });
  const B = await replayRun(CINEMA, pickRun(resultsDir, 'webmcp'), cap('task4-B'), { app: 3382, cdp: 9382 });
  fs.writeFileSync(file, JSON.stringify({ A, B }, null, 2));
  if (!A.reproduced || !B.reproduced) console.log('WARNING: a replay did not reproduce its run outcome; check before using the videos');
  return { A, B, resultsDir };
}

const results: string[] = [];

if (only.has('demo1') || only.has('hook')) {
  const { A, B, resultsDir } = await replays();
  const model = A.run.model.replace('claude-', 'Claude ').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/(^|\s)(\w)/g, (m) => m.toUpperCase());
  const date = new Date(A.run.started_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Budapest' });
  const pane = (r: ReplayResult, dir: string, label: string) => ({
    dir,
    label,
    timer: true,
    endAt: r.durationMs,
    doneText: `Done in ${secs(r.durationMs)} s · ${r.run.metrics.api_calls} model calls · ${kTok(r.run.metrics.total_tokens)} tokens`,
    toolLog: true,
    countLabel: 'tool calls',
  });
  if (only.has('demo1')) {
    results.push(
      render(
        {
          out: out('backup-demo1.mp4'),
          poster: poster('backup-demo1.mp4'),
          format: 'mp4',
          layout: 'side-by-side',
          title: 'Same task, two ways: hold two seats together for Friday 20:00',
          subtitle: `Replay of two real benchmark runs · ${model} · same prompt, same Playwright MCP · ${date}`,
          footer:
            "Replay: each agent's recorded browser tool calls, sent again at their original times to a fresh app (same seed); pauses are the model thinking.\n" +
            `Runs ${A.id} and ${B.id} from packages/bench/results/${path.basename(resultsDir)}. Medians of all runs: see "our numbers".`,
          panes: [pane(A, cap('task4-A'), 'A · UI automation'), pane(B, cap('task4-B'), 'B · WebMCP')],
          tailMs: 3000,
        },
        WORK,
      ),
    );
  }
  if (only.has('hook')) {
    const speed = Math.max(1, A.durationMs / 20_000);
    const speedText = speed > 1.05 ? `${speed.toFixed(1)}× speed` : 'real time';
    results.push(
      render(
        {
          out: out('hook-ui-automation.mp4'),
          poster: poster('hook-ui-automation.mp4'),
          format: 'mp4',
          layout: 'single',
          band: true,
          speed,
          badge: `Replay of a real run · UI automation · ${speedText}`,
          panes: [{ dir: cap('task4-A'), timer: true, endAt: A.durationMs, toolLog: true, doneText: `Seats held after ${secs(A.durationMs)} s and ${A.calls.length} browser tool calls` }],
          tailMs: 2000,
        },
        WORK,
      ),
    );
  }
}

if (only.has('mini')) {
  const scenes = [
    { name: 'mini-1-find-seats', start: '/shows/S-1062', body: mini1FindSeats },
    { name: 'mini-2-refund-form', start: '/bookings', body: mini2RefundForm },
    { name: 'mini-3-tools-follow-page', start: '/?day=2026-12-11', body: mini3ToolsFollowPage },
    { name: 'mini-4-injection', start: '/films/space-drama', body: mini4Injection },
  ].filter((s) => values.minis.split(',').some((n) => s.name.startsWith(`mini-${n.trim()}-`)));
  if (!values.rerender) {
    const app = await cinemaApp(3383, WORK);
    try {
      for (const s of scenes) {
        console.log(`recording ${s.name}…`);
        await recordScene(app, s.start, cap(s.name), 9383, s.body);
      }
    } finally {
      await app.stop();
    }
  }
  for (const s of scenes) {
    results.push(
      render({ out: out(`${s.name}.gif`), format: 'gif', layout: 'single', band: true, badge: 'Scripted tool calls · no model', panes: [{ dir: cap(s.name), toolLog: true }], tailMs: 1500 }, WORK),
    );
  }
}

if (only.has('demo2')) {
  if (!values.rerender) {
    const app = await bankApp(3392, WORK);
    const files = { payslips: path.join(WORK, 'payslips.pdf'), contract: path.join(WORK, 'dealer-quote.pdf') };
    for (const f of Object.values(files)) fs.writeFileSync(f, '%PDF-1.4 demo\n');
    try {
      console.log('recording backup-demo2…');
      await recordScene(app, '/loans/apply', cap('demo2'), 9392, (s) => loanScript(s, files));
    } finally {
      await app.stop();
    }
  }
  results.push(
    render(
      { out: out('backup-demo2.mp4'), poster: poster('backup-demo2.mp4'), format: 'mp4', layout: 'single', band: true, badge: 'Scripted replay of the live script · no model', panes: [{ dir: cap('demo2'), toolLog: true }], tailMs: 2000 },
      WORK,
    ),
  );
}

console.log(results.join('\n'));
