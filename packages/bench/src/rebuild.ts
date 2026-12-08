/**
 * Rebuild results.csv and results_summary.csv from the per-run records in runs/*.json.
 * The per-run JSON is the source of truth (it is what the checker and the agent produced); the CSVs are views.
 * Usage: node src/rebuild.ts <results dir>
 */
import fs from 'node:fs';
import path from 'node:path';
import { RESULT_COLUMNS, toCsv } from './csv.ts';
import { toRow, type RunRecord } from './run.ts';
import { printSummary, writeSummary } from './summarize.ts';
import { readVersions } from './versions.ts';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node src/rebuild.ts <results dir>');
  process.exit(2);
}
const runsDir = path.join(path.resolve(dir), 'runs');
const records = fs
  .readdirSync(runsDir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(runsDir, f), 'utf8')) as RunRecord)
  .sort((a, b) => a.started_at.localeCompare(b.started_at));
fs.writeFileSync(path.join(path.resolve(dir), 'results.csv'), toCsv(RESULT_COLUMNS, records.map(toRow)));
console.log(`${records.length} runs → results.csv`);
printSummary(writeSummary(path.resolve(dir)), console.log, readVersions(path.resolve(dir)));
