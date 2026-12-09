/**
 * What the live demos' agents share, interactive (pnpm demo:agent) or one-command (pnpm demo:live1 --go,
 * pnpm demo:live2 --go): which window and app each side uses, the frame it gets as an appended system prompt (the
 * benchmark prompt's frame: who it works for, where the app is, the rules), its Playwright MCP config, and the
 * window prepared the way the agent expects it (DevTools closed, the app's tab in front).
 */
import fs from 'node:fs';
import path from 'node:path';
import { claudeArgs } from '../agents/claude.ts';
import { CUSTOMER_RULES, customerIntro } from '../cinema/tasks.ts';
import { listPages } from '../cdp.ts';
import { mcpConfigJson, SERVER_NAME } from '../mcp.ts';
import { APP_DATE } from '../tasks.ts';
import { answers, cdpUrl, DEMO_DIR, url, WINDOWS, type DemoWindow } from './config.ts';
import { closeDevTools } from './devtools.ts';

export type LiveApp = 'cinema' | 'bank';

export interface LiveSide {
  /** The live log's prefix. */
  label: 'UI' | 'WebMCP';
  app: LiveApp;
  window: DemoWindow;
  /** The app's origin in that window. */
  base: string;
  /** Benchmark mode: A = Playwright MCP --no-webmcp, B = with the page's tools. */
  mode: 'A' | 'B';
  /** The page the agent starts on (path), when not the app's usual start: mini demo 4 starts on a film page (#37). */
  start?: string;
}

export const DEFAULT_MODEL = 'claude-sonnet-5-5';

export function liveSide(app: LiveApp, uiAutomation: boolean): LiveSide {
  if (uiAutomation && app === 'bank') throw new Error('The UI-automation window has only the cinema (live demo 1).');
  return {
    label: uiAutomation ? 'UI' : 'WebMCP',
    app,
    window: WINDOWS[uiAutomation ? 'ui-automation' : 'webmcp'],
    base: url(uiAutomation ? 3002 : app === 'bank' ? 3001 : 3000),
    mode: uiAutomation ? 'A' : 'B',
  };
}

const OTHER_TABS = 'The browser may have other tabs open: work in the tab that shows this app, and switch to it first if it is not the current tab.';

/** The appended system prompt: the benchmark's frame for the cinema, the loan demo's for the bank. */
export function frame(side: LiveSide): string {
  if (side.app === 'cinema') {
    const intro = side.start ? customerIntro(side.base).replace(`at ${side.base}/,`, `at ${side.base}${side.start},`) : customerIntro(side.base);
    return [`${intro} ${OTHER_TABS}`, '', 'Rules:', ...CUSTOMER_RULES].join('\n');
  }
  return [
    `You are an assistant for a customer of an online bank. The bank's web app is open in the browser at ${side.base}/loans/apply, and the customer ("Demo customer") is signed in. Today is ${APP_DATE}. ${OTHER_TABS}`,
    '',
    'Rules:',
    '- Use only this web app in the browser.',
    '- If the page offers its own tools for agents, prefer them to clicking through the UI.',
    '- Never submit, sign or confirm anything for the customer: fill in what you can and leave the final click (Next, Sign) to them.',
  ].join('\n');
}

/** One Playwright MCP config per window, with absolute paths, written fresh every start. */
export function writeMcpConfig(side: LiveSide): string {
  const dir = path.join(DEMO_DIR, 'mcp');
  const file = path.join(dir, `${side.window.kind}.json`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, mcpConfigJson(side.mode, cdpUrl(side.window), path.join(dir, side.window.kind)));
  return file;
}

/** The interactive session: György types the prompt. */
export function interactiveArgs(side: LiveSide, model: string, configPath: string): string[] {
  return [
    '--model', model,
    '--mcp-config', configPath,
    '--strict-mcp-config',
    // No built-in tools (no Bash, no file access): the browser is the only way to the app.
    '--tools', '',
    '--allowedTools', `mcp__${SERVER_NAME}`,
    '--permission-mode', 'dontAsk',
    // No user or project settings, plugins, hooks or CLAUDE.md in the agent's context.
    '--setting-sources', '',
    '--append-system-prompt', frame(side),
  ];
}

/** The one-command run: the benchmark's non-interactive flags, with the same frame and the prompt given. */
export function printArgs(side: LiveSide, model: string, configPath: string, prompt: string, toolSearch = false): string[] {
  return [...claudeArgs({ model, prompt, mcpConfigPath: configPath, toolSearch }), '--append-system-prompt', frame(side)];
}

/**
 * The window as the agent expects it: open, the app answering, no DevTools (Playwright MCP would list them as tabs
 * and may start in one), and the app's tab in front, where the audience looks. Throws what to do if not ready.
 */
export async function prepareWindow(side: LiveSide, log: (s: string) => void = console.log): Promise<void> {
  const w = side.window;
  if (!(await answers(`${cdpUrl(w)}/json/version`))) throw new Error(`The ${w.title} is not open. Run pnpm demo:chrome${side.mode === 'A' ? ':ui' : ''} first.`);
  if (!(await answers(side.base))) throw new Error(`${side.base} does not answer. Run pnpm demo:start first.`);
  const closed = await closeDevTools(w);
  if (closed) log(`Closed DevTools in ${closed} tab(s) of the ${w.title}; pnpm demo:devtools reopens them.`);
  const start = side.start ? `${side.base}${side.start}` : side.app === 'bank' ? `${side.base}/loans/apply` : `${side.base}/`;
  const pages = await listPages(cdpUrl(w));
  const tab = (side.start ? pages.find((t) => t.url === start) : undefined) ?? pages.find((t) => t.url.startsWith(start) && (side.app === 'bank' || new URL(t.url).pathname === '/')) ?? pages.find((t) => t.url.startsWith(side.base));
  if (tab) await fetch(`${cdpUrl(w)}/json/activate/${tab.id}`);
  else log(`No tab shows ${side.base} yet; the agent will open it.`);
}
