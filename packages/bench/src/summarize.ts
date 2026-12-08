import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCsv, toCsv } from './csv.ts';
import { printVersions, readVersions, type Versions } from './versions.ts';

export const SUMMARY_COLUMNS = [
  'task', 'mode', 'runs', 'successes', 'success_rate',
  'median_input_tokens', 'median_output_tokens', 'median_total_tokens', 'median_duration_ms', 'median_model_calls', 'median_turns', 'median_cost_usd',
  'total_cost_usd', 'runs_using_page_tools',
] as const;

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

const nums = (rows: Record<string, string>[], col: string) => rows.map((r) => r[col]).filter((v): v is string => v !== undefined && v !== '').map(Number);
const round = (n: number | null, digits = 0) => (n === null ? null : Number(n.toFixed(digits)));

function summarizeGroup(task: string, mode: string, rows: Record<string, string>[]) {
  const successes = rows.filter((r) => r.success === '1').length;
  const cost = nums(rows, 'cost_usd');
  return {
    task,
    mode,
    runs: rows.length,
    successes,
    success_rate: round(rows.length ? successes / rows.length : null, 3),
    median_input_tokens: round(median(nums(rows, 'input_tokens'))),
    median_output_tokens: round(median(nums(rows, 'output_tokens'))),
    median_total_tokens: round(median(nums(rows, 'total_tokens'))),
    median_duration_ms: round(median(nums(rows, 'duration_ms'))),
    median_model_calls: round(median(nums(rows, 'model_calls')), 1),
    median_turns: round(median(nums(rows, 'turns')), 1),
    median_cost_usd: round(median(cost), 6), // 6 digits: the printed table rounds this once more, to 3
    total_cost_usd: round(cost.reduce((s, c) => s + c, 0), 4),
    runs_using_page_tools: rows.filter((r) => Number(r.page_tool_calls) > 0).length,
  };
}

/**
 * Per task and mode, then one overall row per mode. Overall medians pool every run of the mode (not a median
 * of medians). Medians skip runs without that metric (e.g. no cost after a timeout); success counts all runs.
 */
export function summarize(rows: Record<string, string>[]) {
  const modes = [...new Set(rows.map((r) => r.mode!))].sort();
  const tasks = [...new Set(rows.map((r) => Number(r.task)))].sort((a, b) => a - b);
  const out = [];
  for (const task of tasks) for (const mode of modes) {
    const group = rows.filter((r) => Number(r.task) === task && r.mode === mode);
    if (group.length) out.push(summarizeGroup(String(task), mode, group));
  }
  for (const mode of modes) out.push(summarizeGroup('all', mode, rows.filter((r) => r.mode === mode)));
  return out;
}

/**
 * results_summary.csv stays a plain table (spreadsheets and charts read it); results_summary.txt is the same
 * table as printed, with the run's versions block at the top.
 */
export function writeSummary(outDir: string) {
  const rows = readCsv(path.join(outDir, 'results.csv'));
  const summary = summarize(rows);
  fs.writeFileSync(path.join(outDir, 'results_summary.csv'), toCsv(SUMMARY_COLUMNS, summary));
  const lines: string[] = [];
  printSummary(summary, (s) => lines.push(s), readVersions(outDir));
  fs.writeFileSync(path.join(outDir, 'results_summary.txt'), `${lines.join('\n')}\n`);
  return summary;
}

export function printSummary(summary: ReturnType<typeof summarize>, log: (s: string) => void = console.log, versions: Versions | null = null) {
  if (versions) printVersions(versions, log);
  const fmt = (v: number | null, unit = '') => (v === null ? '–' : `${v.toLocaleString('en-US')}${unit}`);
  log('task  mode            success   tokens(med)  time(med)  model calls(med)  cost(med)  used page tools');
  for (const s of summary) {
    const time = fmt(s.median_duration_ms === null ? null : Math.round(s.median_duration_ms / 100) / 10, ' s');
    const cost = s.median_cost_usd === null ? '–' : `$${s.median_cost_usd.toFixed(3)}`;
    log(
      `${s.task.padEnd(5)} ${s.mode.padEnd(15)} ${`${s.successes}/${s.runs}`.padEnd(9)} ${fmt(s.median_total_tokens).padStart(11)}  ${time.padStart(9)}  ${fmt(s.median_model_calls).padStart(16)}  ${cost.padStart(9)}  ${s.runs_using_page_tools}/${s.runs}`,
    );
  }
}

// `pnpm --filter bench summary <results dir>` recomputes the summary from results.csv.
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const dir = process.argv[2];
  if (!dir) {
    console.error('usage: node src/summarize.ts <results dir>');
    process.exit(2);
  }
  printSummary(writeSummary(path.resolve(dir)), console.log, readVersions(path.resolve(dir)));
}
