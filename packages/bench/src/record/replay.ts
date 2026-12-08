/**
 * Replays a real benchmark run for the recordings: the agent's own browser tool calls, read from its transcript, are
 * sent again through the same Playwright MCP, in the same mode, at the same offsets from the start of the run, on a
 * fresh database with the same seed. No model is called. The model's thinking time shows as pauses, because the
 * calls keep their original times. The replay checks its outcome with the task's checker, so a video never shows a
 * result the run did not have. Works for any benchmark app (profile.ts): the cinema's task 4 is live demo 1.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { resetApp, startApp, withDb } from '../app.ts';
import { assertMode, launchChrome, waitForApp, type Mode } from '../chrome.ts';
import { mcpServer, SERVER_NAME } from '../mcp.ts';
import type { BenchProfile } from '../profile.ts';
import { ScreenCapture } from './capture.ts';

export interface RunJson {
  task: number;
  mode: 'ui_automation' | 'webmcp';
  run: number;
  success: boolean;
  detail: string;
  model: string;
  final_text: string;
  started_at: string;
  prompt: string;
  metrics: { duration_ms: number; total_tokens: number; api_calls: number; turns: number };
}

export interface ToolCall {
  t: number;
  name: string;
  input: Record<string, unknown>;
  isError: boolean;
}

export interface ReplayResult {
  run: RunJson;
  id: string;
  calls: ToolCall[];
  reproduced: boolean;
  detail: string;
  mismatches: string[];
  maxLagMs: number;
  durationMs: number;
}

/** The agent's tool calls with their time from the start of the run, and whether each one failed. */
export function readCalls(streamPath: string, startedAt: string): ToolCall[] {
  const t0 = Date.parse(startedAt);
  const calls: (ToolCall & { id: string })[] = [];
  const errors = new Map<string, boolean>();
  for (const line of fs.readFileSync(streamPath, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const m = JSON.parse(line) as { type: string; timestamp?: string; message?: { content?: { type: string; id?: string; name?: string; input?: Record<string, unknown>; tool_use_id?: string; is_error?: boolean }[] } };
    for (const b of m.message?.content ?? []) {
      if (m.type === 'assistant' && b.type === 'tool_use') {
        calls.push({ id: b.id!, t: Date.parse(m.timestamp!) - t0, name: b.name!.replace(`mcp__${SERVER_NAME}__`, ''), input: b.input ?? {}, isError: false });
      }
      if (m.type === 'user' && b.type === 'tool_result' && b.tool_use_id) errors.set(b.tool_use_id, Boolean(b.is_error));
    }
  }
  return calls.map(({ id, ...c }) => ({ ...c, isError: errors.get(id) ?? false }));
}

/** A short caption for a call: the tool and what it was given. */
export function caption(call: Pick<ToolCall, 'name' | 'input'>): string {
  const { name, input } = call;
  if (name.startsWith('webmcp_')) return `${name}(${JSON.stringify(input)})`;
  const v = (k: string) => (typeof input[k] === 'string' ? (input[k] as string) : undefined);
  switch (name) {
    case 'browser_navigate':
      return `${name} ${new URL(v('url') ?? 'http://x/').pathname}`;
    case 'browser_select_option':
      return `${name} ${JSON.stringify(input.values)}`;
    case 'browser_type':
    case 'browser_fill_form':
      return `${name} ${JSON.stringify(input.text ?? input.fields ?? '').slice(0, 60)}`;
    case 'browser_find':
      return `${name} ${v('regex') ?? v('text') ?? ''}`;
    case 'browser_evaluate':
      return `${name} (reads the page with a script)`;
    case 'browser_press_key':
      return `${name} ${v('key') ?? ''}`;
    default:
      return name;
  }
}

function rewrite<T>(value: T, from: string, to: string): T {
  return JSON.parse(JSON.stringify(value).split(from).join(to)) as T;
}

const sleepUntil = (epochMs: number) => new Promise((r) => setTimeout(r, Math.max(0, epochMs - Date.now())));

export async function replayRun(profile: BenchProfile, runBase: string, captureDir: string, ports: { app: number; cdp: number }, log = console.log): Promise<ReplayResult> {
  const run = JSON.parse(fs.readFileSync(`${runBase}.json`, 'utf8')) as RunJson;
  const id = path.basename(runBase);
  const calls = readCalls(`${runBase}.stream.jsonl`, run.started_at);
  const mode: Mode = run.mode === 'webmcp' ? 'B' : 'A';
  const task = profile.tasks.find((t) => t.id === run.task)!;
  const origBase = /(http:\/\/localhost:\d+)/.exec(run.prompt)?.[1];
  if (!origBase) throw new Error(`${id}: no start URL in the prompt`);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), `bench-replay-${id}-`));
  const server = await startApp({ app: profile.app, port: ports.app, dbPath: path.join(work, 'replay.db'), logPath: path.join(work, 'server.log') });
  await resetApp(server.baseUrl);
  const before = withDb(server.dbPath, profile.readState);
  const chrome = await launchChrome({ mode, port: ports.cdp, startUrl: server.baseUrl + profile.startPath, headed: false });
  const client = new Client({ name: 'bench-replay', version: '0.0.0' });
  const reviewer = profile.reviewer({ cdpUrl: chrome.cdpUrl, baseUrl: server.baseUrl, dbPath: server.dbPath, policy: task.review ?? {} });
  try {
    assertMode(mode, await waitForApp(chrome.cdpUrl, mode, profile.startPath));
    const capture = await ScreenCapture.start(chrome.cdpUrl, (u) => u.startsWith(server.baseUrl), captureDir);
    capture.who = 'agent';
    const mcp = mcpServer(mode, chrome.cdpUrl, work);
    await client.connect(new StdioClientTransport({ command: mcp.command, args: mcp.args, stderr: 'ignore' }));
    reviewer.start();

    log(`replay ${id}: ${calls.length} tool calls over ${(run.metrics.duration_ms / 1000).toFixed(1)} s (${task.prompt})`);
    const zero = Date.now();
    const mismatches: string[] = [];
    let maxLag = 0;
    for (const call of calls) {
      await sleepUntil(zero + call.t);
      maxLag = Math.max(maxLag, Date.now() - (zero + call.t));
      capture.event(caption(call));
      const result = await client.callTool({ name: call.name, arguments: rewrite(call.input, origBase, server.baseUrl) }, undefined, { timeout: 120_000 }).catch((e: Error) => ({ isError: true, content: [{ type: 'text', text: e.message }] }));
      if (Boolean(result.isError) !== call.isError) mismatches.push(`${call.name}: isError ${String(result.isError)} (run: ${call.isError})`);
    }
    await sleepUntil(zero + run.metrics.duration_ms);
    capture.setZero(zero);
    await capture.stop();

    const review = await reviewer.finish();
    const after = withDb(server.dbPath, profile.readState);
    const facts = withDb(server.dbPath, profile.readFacts);
    const check = profile.checkRun(task, { finalText: run.final_text, facts, before, after, review });
    const reproduced = check.success === run.success && check.detail === run.detail;
    log(`  ${reproduced ? 'reproduced' : 'DIFFERENT'}: ${check.detail}${reproduced ? '' : ` (run: ${run.detail})`}; max lag ${maxLag} ms${mismatches.length ? `; ${mismatches.join('; ')}` : ''}`);
    return { run, id, calls, reproduced, detail: check.detail, mismatches, maxLagMs: maxLag, durationMs: run.metrics.duration_ms };
  } finally {
    reviewer.stop();
    await client.close().catch(() => undefined);
    await chrome.close();
    await server.stop();
    fs.rmSync(work, { recursive: true, force: true });
  }
}
