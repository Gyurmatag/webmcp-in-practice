/**
 * Proves the harness without a model: every task in both modes with three scripted agents.
 * The oracle must pass every check; the no-op agent and the saboteur must fail every one.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runBench, type RunRecord } from './run.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-selftest-'));
const expectations = [
  { agent: 'oracle', success: true },
  { agent: 'noop', success: false },
  { agent: 'saboteur', success: false },
] as const;

let failures = 0;
let first = true;
for (const { agent, success } of expectations) {
  console.log(`\n## ${agent}: every check must ${success ? 'pass' : 'fail'}`);
  const { records } = await runBench({
    agent,
    n: 1,
    tasks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    modes: ['A', 'B'],
    model: 'none',
    concurrency: 2,
    outDir: path.join(root, agent),
    resume: false,
    timeoutMs: 120_000,
    headed: false,
    build: first && !process.argv.includes('--no-build'),
    claudeBin: 'claude',
    appPort: 3300,
    cdpPort: 9300,
    quiet: true,
  });
  first = false;
  const sorted = [...records].sort((a, b) => a.task - b.task || a.mode.localeCompare(b.mode));
  for (const r of sorted) {
    const right = r.success === success;
    if (!right) failures++;
    console.log(`${right ? 'ok  ' : 'FAIL'} task ${String(r.task).padStart(2)} · ${r.mode.padEnd(13)} ${r.success ? 'pass' : 'fail'}  ${r.error ? `[${r.error}] ` : ''}${r.detail}`);
  }
  if (records.length !== 20) {
    failures++;
    console.log(`FAIL expected 20 runs, got ${records.length}`);
  }
  logged(records);
}

function logged(records: RunRecord[]) {
  const crashed = records.filter((r) => r.error?.startsWith('agent crashed'));
  if (crashed.length) console.log(`(${crashed.length} scripted run(s) crashed; see the details above)`);
}

fs.rmSync(root, { recursive: true, force: true });
console.log(failures ? `\n${failures} unexpected result(s).` : '\nSelf-test passed: the checker accepts the right outcome and rejects wrong ones in both modes.');
process.exit(failures ? 1 : 0);
