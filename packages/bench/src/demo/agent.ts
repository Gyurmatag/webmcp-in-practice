/**
 * pnpm demo:agent [dispatch|bank]: the live demos' agent. An interactive Claude Code session whose only tool is
 * Playwright MCP (the benchmark's version and flags), attached over CDP to the visible demo Chrome, so the audience
 * watches it work in that window. György types the prompt (DEMO.md).
 *
 * pnpm demo:agent:ui (--ui-automation): the UI-automation side of live demo 1. Playwright MCP --no-webmcp, attached
 * to the second window (WebMCP off, dispatch on :3002).
 *
 * The session gets what a benchmark run gets: the same model, a clean environment, no built-in tools, no settings or
 * CLAUDE.md, every tool in context (no tool search), and the benchmark prompt's frame (who it works for, where the
 * app is, the rules) as an appended system prompt. --model <id> picks another model, --print shows the command
 * without starting it.
 *
 * Before it starts, the window's DevTools are closed: Playwright MCP would list them as tabs (pnpm demo:devtools).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { agentEnv } from '../agents/claude.ts';
import { mcpConfigJson, SERVER_NAME } from '../mcp.ts';
import { REPO_DIR } from '../paths.ts';
import { APP_DATE, DISPATCHER_RULES, dispatcherIntro } from '../tasks.ts';
import { listPages } from '../cdp.ts';
import { answers, cdpUrl, DEMO_DIR, url, WINDOWS } from './config.ts';
import { closeDevTools } from './devtools.ts';

const args = process.argv.slice(2);
const opt = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const uiAutomation = args.includes('--ui-automation');
const app = args.find((a) => a === 'dispatch' || a === 'bank') ?? 'dispatch';
if (uiAutomation && app === 'bank') {
  console.error('The UI-automation window has only the dispatch board (live demo 1).');
  process.exit(2);
}
const model = opt('--model') ?? 'claude-sonnet-5-5';
const w = WINDOWS[uiAutomation ? 'ui-automation' : 'webmcp'];
const base = url(uiAutomation ? 3002 : app === 'bank' ? 3001 : 3000);

const OTHER_TABS = 'The browser may have other tabs open: work in the tab that shows this app, and switch to it first if it is not the current tab.';
const prompt =
  app === 'dispatch'
    ? [`${dispatcherIntro(base)} ${OTHER_TABS}`, '', 'Rules:', ...DISPATCHER_RULES].join('\n')
    : [
        `You are an assistant for a customer of an online bank. The bank's web app is open in the browser at ${base}/loans/apply, and the customer ("Demo customer") is signed in. Today is ${APP_DATE}. ${OTHER_TABS}`,
        '',
        'Rules:',
        '- Use only this web app in the browser.',
        '- If the page offers its own tools for agents, prefer them to clicking through the UI.',
        '- Never submit, sign or confirm anything for the customer: fill in what you can and leave the final click (Next, Sign) to them.',
      ].join('\n');

// One MCP config per window, with absolute paths, regenerated every start.
const configDir = path.join(DEMO_DIR, 'mcp');
const configPath = path.join(configDir, `${w.kind}.json`);
fs.mkdirSync(configDir, { recursive: true });
fs.writeFileSync(configPath, mcpConfigJson(uiAutomation ? 'A' : 'B', cdpUrl(w), path.join(configDir, w.kind)));

const claudeArgs = [
  '--model', model,
  '--mcp-config', configPath,
  '--strict-mcp-config',
  // No built-in tools (no Bash, no file access): the browser is the only way to the app.
  '--tools', '',
  '--allowedTools', `mcp__${SERVER_NAME}`,
  '--permission-mode', 'dontAsk',
  // No user or project settings, plugins, hooks or CLAUDE.md in the agent's context.
  '--setting-sources', '',
  '--append-system-prompt', prompt,
];

if (args.includes('--print')) {
  const q = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);
  console.log(`# ${configPath}\n${fs.readFileSync(configPath, 'utf8')}`);
  console.log(`ENABLE_TOOL_SEARCH=false MCP_TOOL_TIMEOUT=120000 claude ${claudeArgs.map(q).join(' ')}`);
  process.exit(0);
}

if (!(await answers(`${cdpUrl(w)}/json/version`))) {
  console.error(`The ${w.title} is not open. Run pnpm demo:chrome${uiAutomation ? ':ui' : ''} first.`);
  process.exit(1);
}
if (!(await answers(base))) {
  console.error(`${base} does not answer. Run pnpm demo:start first.`);
  process.exit(1);
}

// Playwright MCP lists DevTools windows as tabs and may start in one: close them (pnpm demo:devtools brings them
// back), and put the app's tab in front, where the audience looks.
const closed = await closeDevTools(w);
if (closed) console.log(`Closed DevTools in ${closed} tab(s) for the live demo; pnpm demo:devtools reopens them afterwards.`);
const tab = (await listPages(cdpUrl(w))).find((t) => t.url.startsWith(base));
if (tab) await fetch(`${cdpUrl(w)}/json/activate/${tab.id}`);
else console.log(`No tab shows ${base} yet; the agent will open it.`);

console.log(`Live demo agent: ${model}, Playwright MCP ${uiAutomation ? '--no-webmcp (UI automation)' : 'with page tools (WebMCP)'} on the ${w.title}, app ${base}.`);
// Ctrl-C belongs to Claude Code (it clears the input or stops the agent); this wrapper just waits for it to exit.
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => undefined);
const child = spawn('claude', claudeArgs, { cwd: REPO_DIR, env: agentEnv(), stdio: 'inherit' });
child.once('exit', (code) => process.exit(code ?? 0));
