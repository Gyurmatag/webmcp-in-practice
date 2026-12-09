import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { SERVER_NAME } from '../mcp.ts';
import type { AgentOutcome, Metrics } from './types.ts';

export interface ClaudeOptions {
  bin: string;
  model: string;
  effort?: string;
  prompt: string;
  mcpConfigPath: string;
  cwd: string;
  logPath: string;
  timeoutMs: number;
  maxBudgetUsd?: number;
  /**
   * Claude Code's default tool search (#27): ENABLE_TOOL_SEARCH unset and ToolSearch available, so MCP tools are
   * deferred. Off by default: every tool definition upfront, as in the benchmark of 8 Dec.
   */
  toolSearch?: boolean;
}

/**
 * A clean environment for the headless agent: nothing inherited from a surrounding Claude Code session
 * (effort, telemetry, host sockets), so the run is the same from a terminal and from inside an agent.
 */
export function agentEnv({ toolSearch = false }: { toolSearch?: boolean } = {}): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key === 'CLAUDE_CODE_OAUTH_TOKEN' || key === 'CLAUDE_CONFIG_DIR') continue;
    if (/^(CLAUDE|MCP_|ENABLE_TOOL_SEARCH)/.test(key)) delete env[key];
  }
  // Bound any single browser tool call. Tasks 6 and 10 wait for the dispatcher's click; the reviewer makes it in seconds.
  env.MCP_TOOL_TIMEOUT = '120000';
  // Every tool definition in the context from the first turn, in both modes: no deferred tools (tool search), so
  // the page tools Playwright MCP adds in mode B (tools/list_changed) reach the model directly, like its own tools.
  // With toolSearch the variable stays unset: Claude Code's default.
  if (!toolSearch) env.ENABLE_TOOL_SEARCH = 'false';
  return env;
}

export function claudeArgs(o: Pick<ClaudeOptions, 'model' | 'effort' | 'prompt' | 'mcpConfigPath' | 'maxBudgetUsd' | 'toolSearch'>): string[] {
  return [
    '-p', o.prompt,
    '--output-format', 'stream-json',
    '--verbose',
    '--model', o.model,
    ...(o.effort ? ['--effort', o.effort] : []),
    '--mcp-config', o.mcpConfigPath,
    '--strict-mcp-config',
    // No built-in tools (no Bash, no WebFetch): the browser is the only way to the app. With toolSearch, only
    // ToolSearch: left out of --tools, Claude Code loads MCP tools upfront.
    '--tools', o.toolSearch ? 'ToolSearch' : '',
    '--allowedTools', o.toolSearch ? `mcp__${SERVER_NAME},ToolSearch` : `mcp__${SERVER_NAME}`,
    '--permission-mode', 'dontAsk',
    // No user or project settings, plugins, skills, hooks or CLAUDE.md in the agent's context.
    '--setting-sources', '',
    '--disable-slash-commands',
    '--no-session-persistence',
    ...(o.maxBudgetUsd ? ['--max-budget-usd', String(o.maxBudgetUsd)] : []),
  ];
}

type StreamMessage = {
  type: string;
  subtype?: string;
  message?: { id?: string; content?: { type: string; name?: string }[]; usage?: Usage };
  tools?: string[];
  mcp_servers?: { name: string; status: string }[];
  model?: string;
  result?: string;
  is_error?: boolean;
  num_turns?: number;
  duration_ms?: number;
  total_cost_usd?: number;
  usage?: Usage;
  modelUsage?: Record<string, { inputTokens?: number; outputTokens?: number; cacheReadInputTokens?: number; cacheCreationInputTokens?: number }>;
  terminal_reason?: string;
  api_error_status?: number | null;
  permission_denials?: unknown[];
};

type Usage = { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };

const promptTokens = (u: Usage) => (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);

export async function runClaude(o: ClaudeOptions): Promise<AgentOutcome> {
  const started = Date.now();
  const log = fs.createWriteStream(o.logPath);
  const child = spawn(o.bin, claudeArgs(o), { cwd: o.cwd, env: agentEnv({ toolSearch: o.toolSearch }), stdio: ['ignore', 'pipe', 'pipe'] });

  const toolCalls: string[] = [];
  const apiCalls = new Map<string, Usage>();
  let init: StreamMessage | null = null;
  let result: StreamMessage | null = null;
  let stderr = '';
  let buffer = '';

  child.stdout.on('data', (chunk: Buffer) => {
    log.write(chunk);
    buffer += chunk.toString();
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let m: StreamMessage;
      try {
        m = JSON.parse(line) as StreamMessage;
      } catch {
        continue;
      }
      if (m.type === 'system' && m.subtype === 'init') init = m;
      if (m.type === 'assistant' && m.message) {
        if (m.message.id && m.message.usage) apiCalls.set(m.message.id, m.message.usage);
        for (const block of m.message.content ?? []) if (block.type === 'tool_use' && block.name) toolCalls.push(block.name.replace(`mcp__${SERVER_NAME}__`, ''));
      }
      if (m.type === 'result') result = m;
    }
  });
  child.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)));

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill('SIGTERM');
    setTimeout(() => child.exitCode === null && child.kill('SIGKILL'), 5000);
  }, o.timeoutMs);
  await new Promise<void>((resolve) => child.once('close', () => resolve()));
  clearTimeout(timer);
  log.end();

  const initMsg = init as StreamMessage | null;
  const res = result as StreamMessage | null;
  const browser = initMsg?.mcp_servers?.find((s) => s.name === SERVER_NAME);
  const base = {
    toolCalls,
    agentTools: (initMsg?.tools ?? []).map((t) => t.replace(`mcp__${SERVER_NAME}__`, '')),
    model: initMsg?.model,
  };

  if (initMsg && browser?.status !== 'connected') {
    return { ...base, finalText: '', metrics: {}, error: `MCP server "${SERVER_NAME}" ${browser?.status ?? 'missing'}`, fatal: true };
  }

  if (!res) {
    // Timeout or crash: count what the model calls cost so far, from the per-message usage.
    const usages = [...apiCalls.values()];
    const input = usages.reduce((s, u) => s + promptTokens(u), 0);
    const output = usages.reduce((s, u) => s + (u.output_tokens ?? 0), 0);
    const metrics: Metrics = { input_tokens: input, output_tokens: output, total_tokens: input + output, duration_ms: Date.now() - started, turns: apiCalls.size };
    return { ...base, finalText: '', metrics, error: timedOut ? `timeout after ${Math.round(o.timeoutMs / 1000)} s` : `claude exited without a result: ${stderr.trim().slice(-500)}` };
  }

  let input = 0;
  let output = 0;
  const perModel = Object.values(res.modelUsage ?? {});
  if (perModel.length) {
    for (const u of perModel) {
      input += (u.inputTokens ?? 0) + (u.cacheReadInputTokens ?? 0) + (u.cacheCreationInputTokens ?? 0);
      output += u.outputTokens ?? 0;
    }
  } else if (res.usage) {
    input = promptTokens(res.usage);
    output = res.usage.output_tokens ?? 0;
  }
  const metrics: Metrics = {
    input_tokens: input,
    output_tokens: output,
    total_tokens: input + output,
    duration_ms: res.duration_ms ?? Date.now() - started,
    turns: res.num_turns,
    cost_usd: res.total_cost_usd,
    api_calls: apiCalls.size,
  };

  if (res.is_error) {
    const text = res.result ?? '';
    const status = res.api_error_status ?? null;
    if (/authenticat|log ?in|setup-token|api key/i.test(text) || status === 401 || status === 403) {
      return { ...base, finalText: text, metrics, error: `auth: ${text.slice(0, 300)}`, fatal: true };
    }
    if (res.terminal_reason === 'api_error' || (status !== null && status >= 429)) {
      return { ...base, finalText: text, metrics, error: `api_error ${status ?? ''}: ${text.slice(0, 300)}`, retryable: true };
    }
    return { ...base, finalText: text, metrics, error: `${res.subtype ?? 'error'}: ${text.slice(0, 300)}` };
  }
  const denials = res.permission_denials?.length ?? 0;
  return { ...base, finalText: res.result ?? '', metrics, error: denials ? `${denials} permission denial(s)` : null };
}
