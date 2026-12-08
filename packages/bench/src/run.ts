import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runClaude } from './agents/claude.ts';
import { scriptedAgent, type ScriptedKind } from './agents/scripted.ts';
import type { Agent, AgentOutcome } from './agents/types.ts';
import { buildApp, hasBuild, resetApp, startApp, withDb, type AppServer } from './app.ts';
import { assertMode, launchChrome, MODE_LABEL, waitForApp, type Mode } from './chrome.ts';
import { appendRow, readCsv, type ResultRow } from './csv.ts';
import { readFacts, readState, type DbState, type Facts } from './facts.ts';
import { isPageToolCall, mcpConfigJson } from './mcp.ts';
import { packageVersion, REPO_DIR } from './paths.ts';
import { DispatcherReviewer } from './review.ts';
import { boardToolDefinitions, type ToolDefinitions } from './tooldefs.ts';
import { printSummary, writeSummary } from './summarize.ts';
import { collectVersions, printVersions, readVersions, type Versions } from './versions.ts';
import { checkRun, renderPrompt, START_PATH, TASKS, type Task } from './tasks.ts';

export type AgentKind = 'claude' | ScriptedKind;

export interface BenchOptions {
  agent: AgentKind;
  n: number;
  tasks: number[];
  modes: Mode[];
  model: string;
  effort?: string;
  concurrency: number;
  outDir: string;
  headed: boolean;
  timeoutMs: number;
  build: boolean;
  resume: boolean;
  claudeBin: string;
  maxBudgetUsd?: number;
  appPort: number;
  cdpPort: number;
  quiet?: boolean;
  /** Run these tasks instead of TASKS (the end-to-end eval runs prompt variants of task 4). */
  taskList?: Task[];
}

interface Item {
  task: Task;
  mode: Mode;
  run: number;
}

export interface RunRecord {
  task: number;
  mode: string;
  run: number;
  success: boolean;
  detail: string;
  error: string | null;
  metrics: AgentOutcome['metrics'];
  tool_calls: string[];
  agent_tools?: string[];
  model?: string;
  final_text: string;
  started_at: string;
  wall_ms: number;
  attempts: number;
}

class FatalError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function sh(cmd: string, args: string[], cwd = REPO_DIR): string {
  try {
    return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

export async function runBench(options: BenchOptions): Promise<{ records: RunRecord[]; outDir: string }> {
  const outDir = path.resolve(options.outDir);
  const o = { ...options, outDir };
  const log = o.quiet ? () => {} : (s: string) => console.log(s);
  const runsDir = path.join(outDir, 'runs');
  const workDir = path.join(outDir, 'work');
  fs.mkdirSync(runsDir, { recursive: true });
  fs.mkdirSync(workDir, { recursive: true });
  const resultsCsv = path.join(outDir, 'results.csv');

  if (!o.resume && fs.existsSync(resultsCsv)) throw new Error(`${resultsCsv} exists; pass --resume to continue it or choose another --out`);
  const metaPath = path.join(outDir, 'meta.json');
  if (fs.existsSync(metaPath) && (JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { app?: string }).app !== 'dispatch')
    throw new Error(`${outDir} holds results of another app (the earlier banking benchmark); choose another --out`);
  const done = new Set(readCsv(resultsCsv).map((r) => `${r.task}|${r.mode}|${r.run}`));

  const items: Item[] = [];
  for (let run = 1; run <= o.n; run++)
    for (const id of o.tasks)
      for (const mode of o.modes) {
        const task = (o.taskList ?? TASKS).find((t) => t.id === id);
        if (!task) throw new Error(`unknown task ${id}`);
        if (!done.has(`${id}|${MODE_LABEL[mode]}|${run}`)) items.push({ task, mode, run });
      }

  if (o.build) await buildApp(log);
  else if (!hasBuild()) throw new Error('apps/dispatch has no production build; drop --no-build');

  const workers = Math.max(1, Math.min(o.concurrency, items.length || 1));
  log(`Starting ${workers} app server(s)…`);
  const servers: AppServer[] = await Promise.all(
    Array.from({ length: workers }, (_, k) =>
      startApp({ port: o.appPort + k, dbPath: path.join(workDir, `worker-${k}.db`), logPath: path.join(workDir, `worker-${k}.log`) }),
    ),
  );

  const records: RunRecord[] = [];
  try {
    // Expected values from the seed, once per worker database: they must be identical (deterministic seed).
    const factsPerWorker: Facts[] = [];
    for (const s of servers) {
      await resetApp(s.baseUrl);
      factsPerWorker.push(withDb(s.dbPath, readFacts));
    }
    const facts = factsPerWorker[0]!;
    if (factsPerWorker.some((f) => JSON.stringify(f) !== JSON.stringify(facts))) throw new Error('Seed is not deterministic: workers disagree on expected values');

    // Slide 8: how many tools /board registers and how big their definitions are (read from the live page)
    const toolDefs = await boardToolDefinitions(servers[0]!.baseUrl, o.cdpPort + workers).catch((e: Error) => ({ error: e.message }) as const);
    const versions = await collectVersions({ model: o.agent === 'claude' ? o.model : null, claudeBin: o.claudeBin });
    writeMeta(o, outDir, facts, toolDefs, versions);
    printVersions(versions, log);
    log(`${items.length} run(s) to go (${done.size} already in ${path.relative(process.cwd(), resultsCsv) || resultsCsv}); agent ${o.agent}${o.agent === 'claude' ? `, model ${o.model}` : ''}`);

    let next = 0;
    let finished = 0;
    let fatal: Error | null = null;
    const total = items.length;
    const worker = async (k: number) => {
      const server = servers[k]!;
      while (!fatal && next < items.length) {
        const item = items[next++]!;
        let record: RunRecord | null = null;
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            record = await runOne(o, item, server, facts, k, attempt);
          } catch (e) {
            fatal = e instanceof Error ? e : new Error(String(e));
            return;
          }
          if (record) break;
          const wait = attempt === 1 ? 60_000 : 180_000;
          log(`  task ${item.task.id} · ${item.mode} · run ${item.run}: API error, retrying in ${wait / 1000} s`);
          await sleep(wait);
        }
        if (!record) {
          fatal = new Error(`task ${item.task.id} · ${item.mode} · run ${item.run}: the API kept failing; continue later with --resume`);
          return;
        }
        records.push(record);
        appendRow(resultsCsv, toRow(record));
        finished++;
        const m = record.metrics;
        log(
          `[${String(finished).padStart(String(total).length)}/${total}] task ${String(record.task).padStart(2)} · ${record.mode.padEnd(13)} · run ${record.run}  ${record.success ? '✓' : '✗'}` +
            (m.duration_ms !== undefined ? `  ${(m.duration_ms / 1000).toFixed(1)} s` : '') +
            (m.total_tokens !== undefined ? `  ${m.total_tokens.toLocaleString('en-US')} tok` : '') +
            (m.api_calls !== undefined ? `  ${m.api_calls} model calls` : '') +
            (m.cost_usd !== undefined ? `  $${m.cost_usd.toFixed(3)}` : '') +
            `  ${record.error ? `[${record.error}] ` : ''}${record.detail}`,
        );
      }
    };
    await Promise.all(Array.from({ length: workers }, (_, k) => worker(k)));
    if (fatal) throw fatal;
  } finally {
    await Promise.all(servers.map((s) => s.stop()));
  }

  if (fs.existsSync(resultsCsv)) {
    const summary = writeSummary(outDir);
    log('');
    printSummary(summary, log, readVersions(outDir));
  }
  return { records, outDir };
}

export function toRow(record: Pick<RunRecord, 'task' | 'mode' | 'run' | 'success' | 'metrics' | 'error' | 'tool_calls'>): ResultRow {
  return {
    task: record.task,
    mode: record.mode,
    run: record.run,
    success: record.success ? 1 : 0,
    input_tokens: record.metrics.input_tokens,
    output_tokens: record.metrics.output_tokens,
    total_tokens: record.metrics.total_tokens,
    duration_ms: record.metrics.duration_ms,
    turns: record.metrics.turns,
    cost_usd: record.metrics.cost_usd,
    error: record.error,
    model_calls: record.metrics.api_calls,
    page_tool_calls: record.tool_calls.filter(isPageToolCall).length,
  };
}

/** One task × mode × run. Returns null when the API failed and the item should be retried. */
async function runOne(o: BenchOptions, item: Item, server: AppServer, facts: Facts, k: number, attempt: number): Promise<RunRecord | null> {
  const { task, mode, run } = item;
  const startedAt = new Date();
  await resetApp(server.baseUrl);
  const before = withDb(server.dbPath, readState);

  const chrome = await launchChrome({ mode, port: o.cdpPort + k, startUrl: server.baseUrl + START_PATH, headed: o.headed });
  // The agent works in an empty folder outside the repo: no CLAUDE.md, no project settings, no app sources.
  const runDir = fs.mkdtempSync(path.join(os.tmpdir(), `bench-run-${task.id}${mode}-`));
  // The harness plays the dispatcher in every run: it declines dialogs the task does not allow, too.
  const reviewer = new DispatcherReviewer({ cdpUrl: chrome.cdpUrl, baseUrl: server.baseUrl, dbPath: server.dbPath, policy: task.review ?? {} });
  try {
    const probe = await waitForApp(chrome.cdpUrl, mode, START_PATH);
    try {
      assertMode(mode, probe);
    } catch (e) {
      throw new FatalError((e as Error).message);
    }

    const mcpConfigPath = path.join(runDir, 'mcp.json');
    fs.writeFileSync(mcpConfigPath, mcpConfigJson(mode, chrome.cdpUrl, runDir));
    const prompt = renderPrompt(task, server.baseUrl);
    const id = `t${String(task.id).padStart(2, '0')}-${MODE_LABEL[mode]}-r${String(run).padStart(2, '0')}`;
    const ctx = { mode, taskId: task.script ?? task.id, prompt, baseUrl: server.baseUrl, cdpUrl: chrome.cdpUrl, runDir, mcpConfigPath };

    const agent: Agent =
      o.agent === 'claude'
        ? (c) =>
            runClaude({
              bin: o.claudeBin,
              model: o.model,
              effort: o.effort,
              prompt: c.prompt,
              mcpConfigPath: c.mcpConfigPath,
              cwd: c.runDir,
              logPath: path.join(o.outDir, 'runs', `${id}.stream.jsonl`),
              timeoutMs: o.timeoutMs,
              maxBudgetUsd: o.maxBudgetUsd,
            })
        : scriptedAgent(o.agent, facts);

    reviewer.start();
    const t0 = Date.now();
    let outcome: AgentOutcome;
    try {
      outcome = await agent(ctx);
    } catch (e) {
      outcome = { finalText: '', metrics: {}, error: `agent crashed: ${(e as Error).message.slice(0, 300)}`, toolCalls: [] };
    }
    const wallMs = Date.now() - t0;
    if (outcome.fatal) throw new FatalError(`task ${task.id} · ${mode}: ${outcome.error}`);
    if (outcome.retryable) return null;

    const review = await reviewer.finish();
    const after = withDb(server.dbPath, readState);
    const check = checkRun(task, { finalText: outcome.finalText, facts, before, after, review });

    const record: RunRecord = {
      task: task.id,
      mode: MODE_LABEL[mode],
      run,
      success: check.success,
      detail: check.detail,
      error: outcome.error,
      metrics: outcome.metrics,
      tool_calls: outcome.toolCalls,
      agent_tools: outcome.agentTools,
      model: outcome.model,
      final_text: outcome.finalText,
      started_at: startedAt.toISOString(),
      wall_ms: wallMs,
      attempts: attempt,
    };
    fs.writeFileSync(path.join(o.outDir, 'runs', `${id}.json`), JSON.stringify({ ...record, prompt, chrome: chrome.version, review, before: summarizeState(before), after: summarizeState(after) }, null, 2));
    return record;
  } finally {
    reviewer.stop();
    await chrome.close();
    fs.rmSync(runDir, { recursive: true, force: true });
  }
}

function writeMeta(o: BenchOptions, outDir: string, facts: Facts, toolDefs: ToolDefinitions | { error: string }, versions: Versions) {
  const metaPath = path.join(outDir, 'meta.json');
  const previous = fs.existsSync(metaPath) ? (JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { sessions?: unknown[] }) : null;
  const session = {
    started_at: new Date().toISOString(),
    agent: o.agent,
    model: o.agent === 'claude' ? o.model : null,
    effort: o.effort ?? 'default',
    n: o.n,
    tasks: o.tasks,
    modes: o.modes.map((m) => `${m} = ${MODE_LABEL[m]}`),
    concurrency: o.concurrency,
    timeout_s: o.timeoutMs / 1000,
    headed: o.headed,
    claude_cli: o.agent === 'claude' ? sh(o.claudeBin, ['--version']) : null,
    node: process.version,
    platform: `${os.platform()} ${os.release()} ${os.arch()}`,
    playwright_mcp: packageVersion('@playwright/mcp'),
    mcp_modes: 'A: Playwright MCP --no-webmcp, Chrome --disable-features=WebMCP; B: Playwright MCP (page tools on), Chrome --enable-features=WebMCP',
    playwright_core: packageVersion('playwright-core'),
    git_commit: sh('git', ['rev-parse', '--short', 'HEAD']),
    git_dirty: sh('git', ['status', '--porcelain']).length > 0,
    versions,
  };
  fs.writeFileSync(
    metaPath,
    JSON.stringify({ app: 'dispatch', app_today: process.env.APP_TODAY ?? '2026-12-09', expected: facts, board_tools: toolDefs, sessions: [...(previous?.sessions ?? []), session] }, null, 2),
  );
}

/** The run file keeps what can change: not the 158 unchanged jobs. */
function summarizeState(state: DbState) {
  return {
    proposals: state.proposals,
    absences: state.absences,
    outbox: state.outbox,
    cancelled: state.jobs.filter((j) => j.status === 'cancelled').map((j) => j.id),
    jobs_sha256: createHash('sha256').update(JSON.stringify(state.jobs.map((j) => [j.id, j.status, j.technician_id, j.date, j.start_hour]))).digest('hex').slice(0, 16),
  };
}
