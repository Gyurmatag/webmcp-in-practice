import path from 'node:path';
import { parseArgs } from 'node:util';
import { MODES, type Mode } from './chrome.ts';
import { RESULTS_DIR } from './paths.ts';
import { runBench, type AgentKind } from './run.ts';

const HELP = `Benchmark on the dispatch board (apps/dispatch): UI automation (A, Playwright MCP --no-webmcp) vs WebMCP
(B, the same Playwright MCP with the page's tools). Start page /board, the agent works for the dispatcher.

Usage: pnpm bench [options]

  --n <N>               runs per task and mode (default 3)
  --tasks <list>        e.g. 1-10, 1,2,8 (default 1-10)
  --modes <list>        A, B or A,B (default A,B)
  --model <id>          model for both modes (default claude-sonnet-5-5)
  --effort <level>      low | medium | high | xhigh | max (default: the CLI's default)
  --concurrency <K>     parallel workers, each with its own app server, database and Chrome (default 2)
  --out <dir>           results folder (default packages/bench/results/<date>-dispatch-<model>-n<N>)
  --resume              continue an interrupted run in --out (skips rows already in results.csv)
  --timeout <s>         per-run limit in seconds (default 480)
  --max-budget-usd <x>  per-run spending cap passed to claude (default 2)
  --headed              show the browser windows (for recordings)
  --no-build            reuse the existing apps/dispatch production build
  --agent <kind>        claude (default) | oracle | noop | saboteur (scripted, no model calls)
  --claude <bin>        Claude Code CLI to run (default: claude)
`;

function parseList(raw: string): number[] {
  return raw.split(',').flatMap((part) => {
    const m = /^(\d+)-(\d+)$/.exec(part.trim());
    if (m) return Array.from({ length: Number(m[2]) - Number(m[1]) + 1 }, (_, i) => Number(m[1]) + i);
    return [Number(part.trim())];
  });
}

const { values } = parseArgs({
  options: {
    n: { type: 'string', default: '3' },
    tasks: { type: 'string', default: '1-10' },
    modes: { type: 'string', default: 'A,B' },
    model: { type: 'string', default: 'claude-sonnet-5-5' },
    effort: { type: 'string' },
    concurrency: { type: 'string', default: '2' },
    out: { type: 'string' },
    resume: { type: 'boolean', default: false },
    timeout: { type: 'string', default: '480' },
    'max-budget-usd': { type: 'string', default: '2' },
    headed: { type: 'boolean', default: false },
    'no-build': { type: 'boolean', default: false },
    agent: { type: 'string', default: 'claude' },
    claude: { type: 'string', default: 'claude' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

const agent = values.agent as AgentKind;
if (!['claude', 'oracle', 'noop', 'saboteur'].includes(agent)) throw new Error(`--agent: unknown agent ${agent}`);
const modes = values.modes.split(',').map((m) => m.trim().toUpperCase()) as Mode[];
if (modes.some((m) => !MODES.includes(m))) throw new Error(`--modes: use A, B or A,B`);
const n = Number(values.n);
const date = new Date().toISOString().slice(0, 10);
const label = agent === 'claude' ? values.model : agent;

try {
  await runBench({
    agent,
    n,
    tasks: parseList(values.tasks),
    modes,
    model: values.model,
    effort: values.effort,
    concurrency: Number(values.concurrency),
    outDir: values.out ? path.resolve(values.out) : path.join(RESULTS_DIR, `${date}-dispatch-${label}-n${n}`),
    resume: values.resume,
    timeoutMs: Number(values.timeout) * 1000,
    maxBudgetUsd: agent === 'claude' ? Number(values['max-budget-usd']) : undefined,
    headed: values.headed,
    build: !values['no-build'],
    claudeBin: values.claude,
    appPort: 3300,
    cdpPort: 9300,
  });
} catch (e) {
  console.error(`\n${(e as Error).message}`);
  process.exit(1);
}
