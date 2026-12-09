/**
 * Videos of real, live model runs (#32): no replays, no scripts. It runs the one-command live demo exactly as on
 * stage (pnpm demo:live1 --go, or pnpm demo:live2 --go --auto-click: the harness clicks Next as the customer), and
 * records while the model works:
 *
 * - each window's pages: CDP screencast frames at the time Chrome painted them (capture.ts). Every app tab of the
 *   window is captured; only the tab in front paints, so the merged frames follow the agent's tab switches;
 * - the terminal: every line the live log printed, at the time it printed it (the tool-call lines go under the
 *   pane of their side), and the scoreboard's numbers (the CLI's duration, model calls, tokens) for the end card.
 *
 * Nothing is sped up. The run's streams stay in .demo/go/<time>-<demo>/ (go.ts); this copies them next to the video
 * in assets/live-runs/ with the terminal log, so each video says which run it is.
 *
 *   node src/record/live.ts demo1   →  assets/demo1-live.mp4 and assets/hook-ui-automation-live.mp4 (its UI side)
 *   node src/record/live.ts demo2   →  assets/demo2-live-full.mp4 (#35: the agent fills steps 1 to 3, then the harness,
 *                                      as the customer, uploads the documents and opens Review and sign; lines that
 *                                      start with "Customer" show in the band after the agent's done card)
 *                                      (a take recorded before #35 renders as assets/demo2-live.mp4)
 *   node src/record/live.ts mini4   →  assets/mini-4-injection-live.gif and .mp4 (#37, slide 24): the agent on the film
 *                                      page with the injected review, tool search on; if the page asks the customer to
 *                                      confirm a cancellation, the harness, as the customer, clicks Keep booking
 *   node src/record/live.ts --render <take.json>   lays out a recorded take again (no model, no browser)
 *
 * Needs pnpm demo:start and both demo Chromes (pnpm demo:chrome, pnpm demo:chrome:ui), as the live demos do.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { cdpUrl, LIVE1_PROMPT, LIVE2_PROMPT, url, WINDOWS } from '../demo/config.ts';
import { DEFAULT_MODEL } from '../demo/live.ts';
import { BENCH_DIR, REPO_DIR } from '../paths.ts';
import { listPages } from '../cdp.ts';
import { ScreenCapture, type CaptureFile } from './capture.ts';
import { render, type PaneConfig } from './render.ts';

type Side = 'UI' | 'WebMCP';
type Score = { ms: number; calls: number; tokens: string; ok: boolean };
/** A recorded take: enough to lay it out again with --render. */
interface Take {
  demo: 'demo1' | 'demo2' | 'mini4';
  stamp: string;
  runId: string;
  zero: number;
  score: Partial<Record<Side, Score>>;
  /** Demo 2 since #35: the run goes on to Review and sign (the customer's part after the agent). */
  full?: boolean;
}

const saved = process.argv[2] === '--render' ? (JSON.parse(fs.readFileSync(path.resolve(process.argv[3] ?? ''), 'utf8')) as Take) : undefined;
const demo = saved?.demo ?? process.argv[2];
if (demo !== 'demo1' && demo !== 'demo2' && demo !== 'mini4') {
  console.error('Usage: node src/record/live.ts demo1|demo2|mini4, or --render <take.json>');
  process.exit(1);
}

const WORK = path.join(BENCH_DIR, '.recordings');
const ASSETS = path.join(REPO_DIR, 'assets');
const stamp = saved?.stamp ?? new Date().toISOString().replace(/[:.]/g, '-');
const capDir = (side: string, tab?: number) => path.join(WORK, 'captures', `live-${demo}-${stamp}-${side}${tab === undefined ? '' : `-tab${tab}`}`);
const out = (name: string) => path.join(ASSETS, name);
const poster = (video: string) => out(video.replace(/\.mp4$/, '-poster.png'));
const ANSI = /\x1b\[[0-9;]*m/g;

const sides: { side: Side; cdp: string; match: (u: string) => boolean }[] =
  demo === 'demo1'
    ? [
        {
          side: 'UI',
          cdp: cdpUrl(WINDOWS['ui-automation']),
          match: (u) => u.startsWith(url(3002)),
        },
        {
          side: 'WebMCP',
          cdp: cdpUrl(WINDOWS.webmcp),
          match: (u) => u.startsWith(url(3000)),
        },
      ]
    : [
        {
          side: 'WebMCP',
          cdp: cdpUrl(WINDOWS.webmcp),
          match: (u) => u.startsWith(url(demo === 'mini4' ? 3000 : 3001)),
        },
      ];

let zero = saved?.zero ?? 0;
const full = saved ? saved.full === true : demo === 'demo2';
let runId = saved?.runId ?? '';
const score = new Map<Side, Score>(Object.entries(saved?.score ?? {}) as [Side, Score][]);

if (!saved) {
  const script = path.join(REPO_DIR, 'packages/bench/src/demo/live1.ts');
  const args = demo === 'demo1' ? [script, '--go'] : demo === 'mini4' ? [script, '--mini4', '--go', '--auto-click'] : [script, '--live2', '--go', '--auto-click'];
  // Live demo 1 tiles the two windows side by side; at half of a wide screen the pages are too small for a video
  const tileSize = demo === 'demo1' ? { DEMO_TILE_SIZE: '1440x900' } : {};
  console.log(`Recording a live run: node ${path.relative(REPO_DIR, script)} ${args.slice(1).join(' ')}\n`);

  const terminal: { t: number; line: string }[] = [];
  const captures = new Map<Side, { cap: ScreenCapture; dir: string; front: boolean }[]>();
  let starting: Promise<void> | undefined;

  const child = spawn(process.execPath, args, {
    cwd: REPO_DIR,
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, ...tileSize, FORCE_COLOR: '1' },
  });
  let buffer = '';
  child.stdout.on('data', (chunk: Buffer) => {
    process.stdout.write(chunk);
    buffer += chunk.toString();
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).replace(ANSI, '');
      buffer = buffer.slice(nl + 1);
      const now = Date.now();
      // The agents start now: the run's time zero, and the moment the captures attach (the windows are reset and tiled)
      if (!starting && /both agents start now|the agent starts now/.test(line)) {
        zero = now;
        starting = Promise.all(
          sides.map(async (s) => {
            const tabs = (await listPages(s.cdp)).filter((t) => s.match(t.url));
            const caps = await Promise.all(
              tabs.map(async (t, i) => {
                const cap = await ScreenCapture.attach(t, capDir(s.side, i));
                cap.setZero(zero);
                return {
                  cap,
                  dir: capDir(s.side, i),
                  front: await cap.visible(),
                };
              }),
            );
            captures.set(s.side, caps);
          }),
        ).then(() => undefined);
      }
      terminal.push({ t: zero ? now - zero : 0, line });
    }
  });
  const code: number = await new Promise((resolve) => child.once('exit', (c) => resolve(c ?? 1)));
  await starting;

  // One pane per side: the frames of all its tabs on one timeline. A tab in the background paints nothing, except
  // possibly one picture when the capture attaches: that is dropped, so the pane starts on the tab in front.
  const tabFrames: Record<string, number[]> = {};
  for (const s of sides) {
    const tabs = captures.get(s.side) ?? [];
    const files: CaptureFile[] = [];
    for (const t of tabs) files.push(await t.cap.stop());
    const merged: CaptureFile = {
      width: 0,
      height: 0,
      end: 0,
      frames: [],
      clicks: [],
      events: [],
    };
    const dir = capDir(s.side);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    tabFrames[s.side] = [];
    files.forEach((f, i) => {
      const kept = f.frames.filter((fr) => tabs[i]!.front || fr.t > 500);
      tabFrames[s.side]!.push(kept.length);
      for (const fr of kept) {
        const file = `tab${i}-${fr.file}`;
        fs.linkSync(path.join(tabs[i]!.dir, fr.file), path.join(dir, file));
        merged.frames.push({ file, t: fr.t });
      }
      if (kept.length && (tabs[i]!.front || !merged.width)) [merged.width, merged.height] = [f.width, f.height];
      merged.clicks.push(...f.clicks);
      merged.end = Math.max(merged.end, f.end);
    });
    merged.frames.sort((a, b) => a.t - b.t);
    merged.clicks.sort((a, b) => a.t - b.t);
    fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify(merged, null, 1));
  }
  console.log(`\nFrames per tab: ${JSON.stringify(tabFrames)}`);

  for (const { line } of terminal) {
    const m = /^(UI|WebMCP)\s+([\d.]+) s\s+(\d+) model calls\s+([\d,–]+) tokens(.*)$/.exec(line);
    if (m)
      score.set(m[1] as Side, {
        ms: Number(m[2]) * 1000,
        calls: Number(m[3]),
        tokens: m[4]!,
        ok: !/error/.test(m[5]!),
      });
  }
  const streams = terminal.map((x) => /Streams: (\S+)\/$/.exec(x.line)?.[1]).find(Boolean);
  if (code !== 0 || !streams || score.size !== sides.length || [...score.values()].some((s) => !s.ok)) {
    console.error(`\nThe live run did not end cleanly (exit ${code}${streams ? `, streams in ${streams}` : ''}): no video. Record another take.`);
    process.exit(1);
  }

  // Keep the run with the video: its streams and the terminal as it printed
  runId = path.basename(streams);
  const keep = path.join(ASSETS, 'live-runs', runId);
  fs.mkdirSync(keep, { recursive: true });
  for (const f of fs.readdirSync(path.join(REPO_DIR, streams))) fs.copyFileSync(path.join(REPO_DIR, streams, f), path.join(keep, f));
  fs.writeFileSync(path.join(keep, 'terminal.log'), terminal.map((x) => `${(x.t / 1000).toFixed(2).padStart(7)}  ${x.line}`).join('\n') + '\n');
  const take: Take = {
    demo,
    stamp,
    runId,
    zero,
    score: Object.fromEntries(score),
    ...(demo === 'demo2' ? { full: true } : {}),
  };
  fs.writeFileSync(path.join(WORK, `live-${demo}-${stamp}.take.json`), JSON.stringify(take, null, 1));
  fs.writeFileSync(path.join(keep, 'take.json'), JSON.stringify(take, null, 1));
}

// The tool log under each pane comes from the terminal as it printed (terminal.log, kept with the run): each tool call
// at the time its line appeared, with the error the call got, if any. The scoreboard and the agent's closing "done"
// line are not tool calls (the end card shows those).
const printed = fs
  .readFileSync(path.join(ASSETS, 'live-runs', runId, 'terminal.log'), 'utf8')
  .split('\n')
  .map((l) => /^\s*(-?[\d.]+)  (.*)$/.exec(l))
  .filter((m) => m !== null)
  .map((m) => ({ t: Math.round(Number(m[1]) * 1000), line: m[2]! }));
for (const s of sides) {
  const file = path.join(capDir(s.side), 'frames.json');
  const f = JSON.parse(fs.readFileSync(file, 'utf8')) as CaptureFile;
  f.events = [];
  let last: { t: number; text: string } | undefined;
  for (const { t, line } of printed) {
    const call = /^(UI|WebMCP)\s+[\d.]+s\s+(.*)$/.exec(line);
    if (call && t > 0 && call[1] === s.side) {
      last = /^done\b/.test(call[2]!) ? undefined : { t, text: call[2]!.trim() };
      if (last) f.events.push(last);
      continue;
    }
    const customer = /^Customer {2}(.*)$/.exec(line);
    if (customer && t > 0 && s.side === 'WebMCP') {
      last = { t, text: `Customer: ${customer[1]!.trim()}` };
      f.events.push(last);
      continue;
    }
    const error = /^\s+error: (.*)$/.exec(line);
    if (error && last && !call) last.text += `  ✗ ${error[1]!.replace(/<\/?tool_use_error>/g, '').replace(/^Error: /, '')}`;
    // What the page answered after asking the customer (go.ts ASK_TOOLS), e.g. "The customer chose to keep B-2002"
    const answered = /^\s+→ (.*)$/.exec(line);
    if (answered && last && !call) last.text += `  → ${answered[1]!.replace(/^Error: /, '')}`;
    if (/^(UI|WebMCP)\s/.test(line)) last = undefined;
  }
  fs.writeFileSync(file, JSON.stringify(f, null, 1));
}

const date = new Date(zero).toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Europe/Budapest',
});
const model = DEFAULT_MODEL.replace('claude-', 'Claude ')
  .replace(/-(\d+)-(\d+)$/, ' $1.$2')
  .replace(/(^|\s)(\w)/g, (m) => m.toUpperCase());
const done = (s: Side) => {
  const r = score.get(s)!;
  return `Done in ${(r.ms / 1000).toFixed(1)} s · ${r.calls} model calls · ${r.tokens} tokens`;
};
const pane = (s: Side, label?: string): PaneConfig => ({
  dir: capDir(s),
  label,
  timer: true,
  endAt: score.get(s)!.ms,
  doneText: done(s),
  toolLog: true,
  countLabel: 'tool calls',
});
const results: string[] = [];

if (demo === 'mini4') {
  // Slide 24: same size and style as the scripted mini-4-injection.gif (1440×900, band, tool log), plus an MP4
  const clicked = printed.some((p) => /^Customer {2}/.test(p.line));
  const badge = `Live model run · ${model} · real time${clicked ? " · the customer's click by the harness" : ''}`;
  for (const format of ['gif', 'mp4'] as const) {
    results.push(
      render(
        {
          out: out(`mini-4-injection-live.${format}`),
          ...(format === 'mp4' ? { poster: out('mini-4-injection-live-poster.png') } : {}),
          format,
          layout: 'single',
          band: true,
          badge,
          panes: [pane('WebMCP')],
          tailMs: 2000,
        },
        WORK,
      ),
    );
  }
} else if (demo === 'demo1') {
  results.push(
    render(
      {
        out: out('demo1-live.mp4'),
        poster: poster('demo1-live.mp4'),
        format: 'mp4',
        layout: 'side-by-side',
        title: 'Same task, two ways: hold two seats together for Friday 20:00',
        subtitle: `Live model run · ${model} · both agents at once, same prompt · real time · ${date}`,
        footer: `"${LIVE1_PROMPT}"\nRun ${runId}: the pages as Chrome painted them (windows 1440×900), the tool calls as the terminal printed them. Nothing sped up.`,
        panes: [pane('UI', 'A · UI automation'), pane('WebMCP', 'B · WebMCP')],
        tailMs: 3000,
      },
      WORK,
    ),
  );
  results.push(
    render(
      {
        out: out('hook-ui-automation-live.mp4'),
        poster: poster('hook-ui-automation-live.mp4'),
        format: 'mp4',
        layout: 'single',
        band: true,
        badge: `Live model run · UI automation · real time`,
        panes: [
          {
            ...pane('UI'),
            doneText: `Seats held after ${(score.get('UI')!.ms / 1000).toFixed(1)} s · ${score.get('UI')!.calls} model calls`,
          },
        ],
        tailMs: 2000,
      },
      WORK,
    ),
  );
} else if (full) {
  // The agent's part ends at its done card (timer stops); the customer's part goes on until Review and sign is on screen
  const lastCustomer = printed.filter((p) => /^Customer {2}/.test(p.line)).at(-1);
  if (!lastCustomer) throw new Error('No "Customer" lines in terminal.log: the run did not reach the customer\'s part.');
  results.push(
    render(
      {
        out: out('demo2-live-full.mp4'),
        poster: poster('demo2-live-full.mp4'),
        format: 'mp4',
        layout: 'single',
        band: true,
        badge: `Live model run · ${model} · real time · the customer's clicks and uploads by the harness`,
        panes: [{ ...pane('WebMCP'), doneText: `Assistant done in ${(score.get('WebMCP')!.ms / 1000).toFixed(1)} s · ${score.get('WebMCP')!.calls} model calls` }],
        durationMs: lastCustomer.t + 1500,
        tailMs: 3000,
      },
      WORK,
    ),
  );
} else {
  results.push(
    render(
      {
        out: out('demo2-live.mp4'),
        poster: poster('demo2-live.mp4'),
        format: 'mp4',
        layout: 'single',
        band: true,
        badge: `Live model run · ${model} · real time · Next clicked by the harness as the customer`,
        panes: [pane('WebMCP')],
        tailMs: 3000,
      },
      WORK,
    ),
  );
}

console.log(`\nRun ${runId} (${date}): ${[...score].map(([s, r]) => `${s} ${(r.ms / 1000).toFixed(1)} s, ${r.calls} model calls, ${r.tokens} tokens`).join('; ')}`);
for (const r of results) console.log(r);
console.log(`Streams, terminal log and take: assets/live-runs/${runId}/`);
