import path from 'node:path';
import type { Mode } from './chrome.ts';
import { DEVTOOLS_MCP, PLAYWRIGHT_MCP } from './paths.ts';

/** The agent sees one MCP server called "browser" in both modes, attached to the harness's Chrome over CDP. */
export const SERVER_NAME = 'browser';

export interface McpServer {
  command: string;
  args: string[];
}

/**
 * A: Playwright MCP with its default tools. The browser runs without WebMCP, so page tools do not exist.
 * B: Chrome DevTools MCP with the WebMCP category, in a browser with WebMCP on. Categories the tasks never
 *    need (performance, network, emulation, memory) are off so both agents get a toolset of similar size:
 *    navigation, snapshot, input, script evaluation, plus list/execute for page tools in B.
 */
export function mcpServer(mode: Mode, cdpUrl: string, runDir: string): McpServer {
  if (mode === 'A') {
    return {
      command: process.execPath,
      args: [PLAYWRIGHT_MCP, '--cdp-endpoint', cdpUrl, '--output-dir', path.join(runDir, 'playwright-mcp')],
    };
  }
  return {
    command: process.execPath,
    args: [
      DEVTOOLS_MCP,
      '--browserUrl', cdpUrl,
      '--categoryExperimentalWebmcp',
      '--no-category-performance',
      '--no-category-network',
      '--no-category-emulation',
      '--no-category-memory',
      '--no-usage-statistics',
      '--no-performance-crux',
    ],
  };
}

export function mcpConfigJson(mode: Mode, cdpUrl: string, runDir: string): string {
  const server = mcpServer(mode, cdpUrl, runDir);
  return JSON.stringify({ mcpServers: { [SERVER_NAME]: { type: 'stdio', ...server } } }, null, 2);
}
