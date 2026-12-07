import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CdpPage } from './cdp.ts';
import { launchChrome, waitForApp } from './chrome.ts';
import { mcpServer, PAGE_TOOL_PREFIX, SERVER_NAME } from './mcp.ts';

/**
 * Slide 8: how many tools /board registers and how big their definitions are, measured twice on the live page:
 *  - as the page registers them (`document.modelContext.getTools()`: name, description, inputSchema, annotations);
 *  - as the mode-B agent receives them: Playwright MCP's `webmcp_*` tools after it looked at the page, next to its
 *    25 default browser tools, which both modes get.
 * Tokens are counted only when ANTHROPIC_API_KEY is set, with the Messages API's count_tokens endpoint
 * (with the tools minus without); otherwise they stay null.
 */
export interface ToolDefinitions {
  route: string;
  count: number;
  names: string[];
  /** JSON of name, description, inputSchema and annotations, as the page registers them. */
  definition_chars: number;
  /** The `webmcp_*` MCP tool definitions the agent gets in mode B (Playwright MCP adds a prefix to each description). */
  agent_page_tools_chars: number;
  /** Playwright MCP's own tools, the same in both modes. */
  agent_browser_tools: number;
  agent_browser_tools_chars: number;
  tokens: { page_tools: number; browser_tools: number } | null;
  tokens_model: string | null;
  tokens_note: string;
}

type Listed = { name: string; description?: string; inputSchema?: unknown; annotations?: unknown };

export async function boardToolDefinitions(baseUrl: string, cdpPort: number, route = '/board'): Promise<ToolDefinitions> {
  const chrome = await launchChrome({ mode: 'B', port: cdpPort, startUrl: baseUrl + route, headed: false });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-tooldefs-'));
  try {
    await waitForApp(chrome.cdpUrl, 'B', route);
    const page = (await CdpPage.open(chrome.cdpUrl, (u) => u.includes(route)))!;
    let registered: Listed[];
    try {
      registered = await page.evaluate<Listed[]>(`document.modelContext.getTools().then((ts) => ts.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: typeof t.inputSchema === 'string' ? JSON.parse(t.inputSchema) : t.inputSchema,
        annotations: t.annotations,
      })))`);
    } finally {
      page.close();
    }
    const definitions = registered.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, ...(t.annotations ? { annotations: t.annotations } : {}) }));

    // What the agent gets: Playwright MCP adds the page tools once it has looked at the page.
    const server = mcpServer('B', chrome.cdpUrl, work);
    const client = new Client({ name: 'bench-tooldefs', version: '0.0.0' });
    await client.connect(new StdioClientTransport({ command: server.command, args: server.args, stderr: 'ignore' }));
    let agentTools: Listed[];
    try {
      await client.callTool({ name: 'browser_snapshot', arguments: {} });
      agentTools = (await client.listTools()).tools as Listed[];
    } finally {
      await client.close();
    }
    const pageTools = agentTools.filter((t) => t.name.startsWith(PAGE_TOOL_PREFIX));
    const browserTools = agentTools.filter((t) => !t.name.startsWith(PAGE_TOOL_PREFIX));
    if (pageTools.length !== definitions.length) throw new Error(`Playwright MCP offers ${pageTools.length} page tools, the page registers ${definitions.length}`);

    const tokens = await countTokens({ page_tools: pageTools, browser_tools: browserTools });
    return {
      route,
      count: definitions.length,
      names: definitions.map((d) => d.name).sort(),
      definition_chars: JSON.stringify(definitions).length,
      agent_page_tools_chars: JSON.stringify(pageTools).length,
      agent_browser_tools: browserTools.length,
      agent_browser_tools_chars: JSON.stringify(browserTools).length,
      ...tokens,
    };
  } finally {
    await chrome.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
}

async function countTokens<K extends string>(sets: Record<K, Listed[]>) {
  const key = process.env.ANTHROPIC_API_KEY;
  const model = process.env.BENCH_TOKEN_MODEL ?? 'claude-sonnet-5-5';
  if (!key) return { tokens: null, tokens_model: null, tokens_note: 'not counted: set ANTHROPIC_API_KEY to count with the count_tokens endpoint' };
  const count = async (tools?: Listed[]) => {
    const res = await fetch('https://api.anthropic.com/v1/messages/count_tokens', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Hi' }],
        // Named as Claude Code names MCP tools for the model: mcp__<server>__<tool>
        ...(tools ? { tools: tools.map((t) => ({ name: `mcp__${SERVER_NAME}__${t.name}`, description: t.description ?? '', input_schema: t.inputSchema ?? { type: 'object' } })) } : {}),
      }),
    });
    if (!res.ok) throw new Error(`count_tokens ${res.status}: ${await res.text()}`);
    return ((await res.json()) as { input_tokens: number }).input_tokens;
  };
  const without = await count();
  const tokens = {} as Record<K, number>;
  for (const k of Object.keys(sets) as K[]) tokens[k] = (await count(sets[k])) - without;
  return { tokens, tokens_model: model, tokens_note: 'count_tokens with the tools minus without (includes the API tool-use preamble), names as mcp__browser__<tool>' };
}
