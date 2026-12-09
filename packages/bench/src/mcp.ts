import path from 'node:path';
import type { Mode } from './chrome.ts';
import { PLAYWRIGHT_MCP } from './paths.ts';

/** The agent sees one MCP server called "browser" in both modes, attached to the harness's Chrome over CDP. */
export const SERVER_NAME = 'browser';

export interface McpServer {
  command: string;
  args: string[];
}

/**
 * The same Playwright MCP in both modes (slide 23). Its 25 default tools drive the UI (snapshot, click, type, …).
 * A: `--no-webmcp`, in a Chrome with WebMCP disabled: the agent can only drive the UI.
 * B: page tools on (the default), in a Chrome with --enable-features=WebMCP. After each navigation, snapshot or
 *    click, Playwright MCP reads the page's WebMCP tools and offers each one as an MCP tool of its own,
 *    `webmcp_<name>` (e.g. `webmcp_find_free_slots`), announced with `notifications/tools/list_changed`.
 *    They follow the page: when its tools change (a route change on the dispatch board, also a client-side one;
 *    on the cinema only the role and the refund form), the list changes. (`browser_webmcp_list` /
 *    `browser_webmcp_call` exist only for the Playwright CLI, not as MCP tools.)
 */
export function mcpServer(mode: Mode, cdpUrl: string, runDir: string): McpServer {
  return {
    command: process.execPath,
    args: [
      PLAYWRIGHT_MCP,
      '--cdp-endpoint', cdpUrl,
      '--output-dir', path.join(runDir, 'playwright-mcp'),
      ...(mode === 'A' ? ['--no-webmcp'] : []),
    ],
  };
}

export function mcpConfigJson(mode: Mode, cdpUrl: string, runDir: string): string {
  const server = mcpServer(mode, cdpUrl, runDir);
  return JSON.stringify({ mcpServers: { [SERVER_NAME]: { type: 'stdio', ...server } } }, null, 2);
}

/** Playwright MCP's name for a page tool (`find_free_slots` → `webmcp_find_free_slots`). */
export const PAGE_TOOL_PREFIX = 'webmcp_';

/** A page tool call in the agent's transcript (the earlier bank runs used Chrome DevTools MCP's execute_webmcp_tool). */
export function isPageToolCall(name: string): boolean {
  return name.startsWith(PAGE_TOOL_PREFIX) || name === 'execute_webmcp_tool';
}
