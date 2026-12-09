/**
 * Prompt-cache report (#27): per results folder × task × mode, from the runs' stream logs.
 *
 *   node src/cache-report.ts <results dir> [<results dir> …] [--tasks 4,8 | 1-3] [--md]
 *
 * - Assistant lines are deduped by message.id (one API call can stream several lines).
 * - A cache break is an API call whose cache_read_input_tokens is lower than the previous call's
 *   read + write − 50: the prefix the previous call left in the cache was not reused.
 * - Cache read/write totals are summed over those API calls.
 * - Runs without a result (a timeout or a crash: no cost) are left out, as in results_summary, and counted.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { median } from './summarize.ts';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { tasks: { type: 'string' }, md: { type: 'boolean', default: false } } });
if (!positionals.length) {
  console.error('Usage: node src/cache-report.ts <results dir> [...] [--tasks 4,8 | 1-3] [--md]');
  process.exit(1);
}

function parseTasks(spec: string): Set<number> {
  const out = new Set<number>();
  for (const part of spec.split(',').map((s) => s.trim())) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) throw new Error(`--tasks: "${part}" is not a task number or a range like 1-3`);
    for (let t = Number(m[1]); t <= Number(m[2] ?? m[1]); t++) out.add(t);
  }
  return out;
}
const onlyTasks = values.tasks ? parseTasks(values.tasks) : null;

type Usage = { cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
interface RunStats {
  success: boolean;
  totalTokens: number;
  cost: number;
  apiCalls: number;
  cacheRead: number;
  cacheWrite: number;
  breaks: number;
  toolSearchCalls: number;
}

function analyse(streamPath: string): Pick<RunStats, 'apiCalls' | 'cacheRead' | 'cacheWrite' | 'breaks' | 'toolSearchCalls'> {
  const calls = new Map<string, Usage>(); // in order of first appearance
  const toolSearchIds = new Set<string>();
  for (const line of fs.readFileSync(streamPath, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let m: any;
    try {
      m = JSON.parse(line);
    } catch {
      continue;
    }
    if (m.type !== 'assistant' || !m.message?.id) continue;
    calls.set(m.message.id, m.message.usage ?? {});
    for (const b of m.message.content ?? []) if (b.type === 'tool_use' && b.name === 'ToolSearch') toolSearchIds.add(b.id);
  }
  const usages = [...calls.values()];
  let breaks = 0;
  for (let i = 1; i < usages.length; i++) {
    const prev = usages[i - 1]!;
    const cur = usages[i]!;
    if ((cur.cache_read_input_tokens ?? 0) < (prev.cache_read_input_tokens ?? 0) + (prev.cache_creation_input_tokens ?? 0) - 50) breaks++;
  }
  return {
    apiCalls: usages.length,
    cacheRead: usages.reduce((s, u) => s + (u.cache_read_input_tokens ?? 0), 0),
    cacheWrite: usages.reduce((s, u) => s + (u.cache_creation_input_tokens ?? 0), 0),
    breaks,
    toolSearchCalls: toolSearchIds.size,
  };
}

const med = (xs: number[]) => median(xs) ?? NaN;
const range = (xs: number[]) => `${med(xs)} (${Math.min(...xs)}–${Math.max(...xs)})`;
const usd = (x: number) => `$${x.toFixed(3)}`;
const k = (x: number) => Math.round(x).toLocaleString('en-US');

const rows: string[][] = [];
const header = ['run', 'task', 'mode', 'success', 'tokens (med)', 'model calls (med)', 'cost (med)', 'cost (total)', 'cache read', 'cache write', 'cache breaks/run med (min–max)', 'ToolSearch calls/run med (min–max)'];
for (const dir of positionals) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')) as { sessions?: { tool_search?: boolean | null }[] };
  const settings = new Set((meta.sessions ?? []).map((s) => (s.tool_search ? 'on' : 'off')));
  if (settings.size > 1) throw new Error(`${dir} mixes sessions with tool search on and off (meta.json): its numbers can't be labelled`);
  const label = `${path.basename(dir)}${settings.has('on') ? ' (tool search on)' : ''}`;
  const groups = new Map<string, { task: number; mode: string; runs: RunStats[]; noResult: number }>();
  for (const file of fs.readdirSync(path.join(dir, 'runs')).filter((f) => f.endsWith('.json')).sort()) {
    const rec = JSON.parse(fs.readFileSync(path.join(dir, 'runs', file), 'utf8'));
    if (onlyTasks && !onlyTasks.has(rec.task)) continue;
    const key = `${rec.task}\t${rec.mode}`;
    if (!groups.has(key)) groups.set(key, { task: rec.task, mode: rec.mode, runs: [], noResult: 0 });
    const group = groups.get(key)!;
    const stream = path.join(dir, 'runs', file.replace(/\.json$/, '.stream.jsonl'));
    if (typeof rec.metrics?.cost_usd !== 'number' || !fs.existsSync(stream)) {
      group.noResult++;
      continue;
    }
    group.runs.push({ success: rec.success, totalTokens: rec.metrics.total_tokens ?? 0, cost: rec.metrics.cost_usd, ...analyse(stream) });
  }
  for (const { task, mode, runs, noResult } of [...groups.values()].sort((a, b) => a.task - b.task || a.mode.localeCompare(b.mode))) {
    const success = `${runs.filter((r) => r.success).length}/${runs.length}${noResult ? ` (+${noResult} without a result)` : ''}`;
    if (!runs.length) {
      rows.push([label, String(task), mode, success, ...header.slice(4).map(() => '–')]);
      continue;
    }
    rows.push([
      label,
      String(task),
      mode,
      success,
      k(med(runs.map((r) => r.totalTokens))),
      String(med(runs.map((r) => r.apiCalls))),
      usd(med(runs.map((r) => r.cost))),
      usd(runs.reduce((s, r) => s + r.cost, 0)),
      k(runs.reduce((s, r) => s + r.cacheRead, 0)),
      k(runs.reduce((s, r) => s + r.cacheWrite, 0)),
      range(runs.map((r) => r.breaks)),
      range(runs.map((r) => r.toolSearchCalls)),
    ]);
  }
}

if (values.md) {
  console.log(`| ${header.join(' | ')} |\n|${header.map(() => '---').join('|')}|`);
  for (const r of rows) console.log(`| ${r.join(' | ')} |`);
} else {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const fmt = (r: string[]) => r.map((c, i) => c.padEnd(widths[i]!)).join('  ');
  console.log(fmt(header));
  for (const r of rows) console.log(fmt(r));
}
