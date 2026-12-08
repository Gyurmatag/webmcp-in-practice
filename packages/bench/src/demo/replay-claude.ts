/**
 * A stand-in for `claude -p --output-format stream-json` in the live demos' dry runs (pnpm demo:live1 --go --dry-run,
 * pnpm demo:check): prints a saved run's stream (fixtures/*.jsonl, from a real pnpm demo:live1 --go
 * --save-fixtures) line by line at the time each line first arrived (`_t`, ms), divided by --speed. No model, no
 * browser. Each line keeps its `_t`, so the log shows the real run's times at any speed.
 *
 *   node replay-claude.ts fixtures/live1-webmcp.jsonl --speed 10
 */
import fs from 'node:fs';

const file = process.argv[2];
const speedAt = process.argv.indexOf('--speed');
const speed = speedAt > 0 ? Number(process.argv[speedAt + 1]) : 1;
if (!file || !(speed > 0)) {
  console.error('usage: node replay-claude.ts <stream.jsonl> [--speed N]');
  process.exit(2);
}

const lines = fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim());
const started = Date.now();
for (const line of lines) {
  const t = (JSON.parse(line) as { _t?: number })._t ?? 0;
  const wait = started + t / speed - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  process.stdout.write(`${line}\n`);
}
