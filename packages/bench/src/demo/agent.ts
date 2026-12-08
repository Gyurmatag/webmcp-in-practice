/**
 * pnpm demo:agent [cinema|bank]: a live demo's agent as an interactive Claude Code session whose only tool is
 * Playwright MCP (the benchmark's version and flags), attached over CDP to the visible demo Chrome, so the audience
 * watches it work in that window. György types the prompt (DEMO.md). The one-command way is pnpm demo:live1 --go
 * and pnpm demo:live2 --go, which start the same agent with the prompt given.
 *
 * pnpm demo:agent:ui (--ui-automation): the UI-automation side of live demo 1. Playwright MCP --no-webmcp, attached
 * to the second window (WebMCP off, cinema on :3002).
 *
 * The session gets what a benchmark run gets: the same model, a clean environment, no built-in tools, no settings or
 * CLAUDE.md, every tool in context (no tool search), and the benchmark prompt's frame (who it works for, where the
 * app is, the rules) as an appended system prompt (live.ts). --model <id> picks another model, --print shows the
 * command without starting it.
 *
 * Before it starts, the window's DevTools are closed: Playwright MCP would list them as tabs (pnpm demo:devtools).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { agentEnv } from '../agents/claude.ts';
import { REPO_DIR } from '../paths.ts';
import { DEFAULT_MODEL, interactiveArgs, liveSide, prepareWindow, writeMcpConfig, type LiveApp } from './live.ts';

const args = process.argv.slice(2);
const opt = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const app: LiveApp = args.includes('bank') ? 'bank' : 'cinema';
const model = opt('--model') ?? DEFAULT_MODEL;

let side;
try {
  side = liveSide(app, args.includes('--ui-automation'));
} catch (e) {
  console.error((e as Error).message);
  process.exit(2);
}
const configPath = writeMcpConfig(side);
const claudeArgs = interactiveArgs(side, model, configPath);

if (args.includes('--print')) {
  const q = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);
  console.log(`# ${configPath}\n${fs.readFileSync(configPath, 'utf8')}`);
  console.log(`ENABLE_TOOL_SEARCH=false MCP_TOOL_TIMEOUT=120000 claude ${claudeArgs.map(q).join(' ')}`);
  process.exit(0);
}

try {
  await prepareWindow(side);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}

console.log(`Live demo agent: ${model}, Playwright MCP ${side.mode === 'A' ? '--no-webmcp (UI automation)' : 'with page tools (WebMCP)'} on the ${side.window.title}, app ${side.base}.`);
// Ctrl-C belongs to Claude Code (it clears the input or stops the agent); this wrapper just waits for it to exit.
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => undefined);
const child = spawn('claude', claudeArgs, { cwd: REPO_DIR, env: agentEnv(), stdio: 'inherit' });
child.once('exit', (code) => process.exit(code ?? 0));
