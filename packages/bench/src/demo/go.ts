/**
 * The one-command live demos (pnpm demo:live1 --go, pnpm demo:live2 --go): each side's agent starts
 * non-interactively (claude -p with the benchmark's flags, and the same model, frame and MCP config as
 * pnpm demo:agent, see live.ts), all sides at the same moment. The terminal shows one line per tool call as it
 * happens, then a scoreboard counted the way the benchmark counts:
 *
 *   time         the CLI's duration_ms
 *   model calls  distinct assistant messages
 *   tokens       input + cache reads + cache writes + output (modelUsage)
 *
 * While a declarative form tool waits for the customer's click (live demo 2), the log says so. Playwright MCP gives
 * up on a page tool call after 30 s.
 *
 * Every run is saved to .demo/go/<time>-<demo>/: <side>.raw.jsonl (the stream as it came) and <side>.jsonl (the
 * fields the log and scoreboard read, with each line's arrival time `_t` in ms). --save-fixtures copies the latter
 * to fixtures/, which --dry-run replays (replay-claude.ts) instead of calling a model: the same log and scoreboard,
 * at --speed N, nothing sent to the browser. pnpm demo:check runs both dry runs.
 *
 * Ctrl-C stops the agents (and their Playwright MCP) and leaves the windows as they are.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { agentEnv } from '../agents/claude.ts';
import { CdpPage, listPages, waitFor } from '../cdp.ts';
import { SERVER_NAME } from '../mcp.ts';
import { REPO_DIR } from '../paths.ts';
import { humanClick } from '../review.ts';
import { cdpUrl, DEMO_DIR } from './config.ts';
import { printArgs, writeMcpConfig, type LiveSide } from './live.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURES_DIR = path.join(here, 'fixtures');

/** The bank's declarative forms: filling one leaves Next glowing until the customer clicks it. */
const FORM_TOOLS = new Set(['loan_details', 'personal_details', 'income_details', 'report_lost_card']);
const CLICK_WAIT_S = 30;
/** Page tools that ask the customer in the page (mini demo 4): the log shows what the customer answered. */
const ASK_TOOLS = new Set(['cancel_booking']);

export interface GoSide {
  side: LiveSide;
  prompt: string;
  /** Fixture name for --dry-run and --save-fixtures, e.g. live1-ui. */
  fixture: string;
}

export interface GoOptions {
  demo: 'live1' | 'live2' | 'mini4';
  model: string;
  /** Claude Code's tool search (ToolSearch, MCP tools deferred), as in the benchmark since #27. Mini demo 4 (#37). */
  toolSearch?: boolean;
  dryRun: boolean;
  /** Replay speed for --dry-run. */
  speed: number;
  /**
   * Testing only (no person at the keyboard): the script clicks Next when a form waits; in mini demo 4 it declines
   * a confirmation the page asks (Keep booking), never confirms one.
   */
  autoClick: boolean;
  saveFixtures: boolean;
}

export interface Score {
  label: string;
  ok: boolean;
  durationMs?: number;
  modelCalls: number;
  tokens?: number;
  costUsd?: number;
  answer?: string;
  error?: string;
}

type Block = { type: string; id?: string; name?: string; input?: Record<string, unknown>; text?: string; tool_use_id?: string; is_error?: boolean; content?: unknown };
type Usage = { inputTokens?: number; outputTokens?: number; cacheReadInputTokens?: number; cacheCreationInputTokens?: number };
type Line = {
  _t?: number;
  type: string;
  subtype?: string;
  model?: string;
  mcp_servers?: { name: string; status: string }[];
  message?: { id?: string; content?: Block[] | string; usage?: unknown };
  result?: string;
  is_error?: boolean;
  duration_ms?: number;
  num_turns?: number;
  total_cost_usd?: number;
  modelUsage?: Record<string, Usage>;
};

const tty = process.stdout.isTTY;
const paint = (code: string, s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = (s: string) => paint('1', s);
const dim = (s: string) => paint('2', s);
const red = (s: string) => paint('31', s);
const green = (s: string) => paint('32', s);
const labelColor = (label: string) => (label === 'WebMCP' ? '1;34' : '1;35');

/** `{count: 2, area: "middle"}`: keys bare, values as JSON, long strings and long lists cut, URLs without origin. */
export function compactArgs(input: Record<string, unknown> | undefined, base: string): string {
  const entries = Object.entries(input ?? {});
  if (!entries.length) return '';
  const value = (v: unknown): string => {
    if (typeof v === 'string') {
      const s = v.startsWith(base) ? v.slice(base.length) || '/' : v;
      return JSON.stringify(s.length > 40 ? `${s.slice(0, 39)}…` : s);
    }
    if (Array.isArray(v)) return `[${v.slice(0, 4).map(value).join(', ')}${v.length > 4 ? ', …' : ''}]`;
    if (v && typeof v === 'object') return '{…}';
    return JSON.stringify(v);
  };
  const out = `{${entries.map(([k, v]) => `${k}: ${value(v)}`).join(', ')}}`;
  return out.length > 100 ? `${out.slice(0, 99)}…}` : out;
}

/** browser_click → click, webmcp_find_seats → find_seats (a page tool, shown bold). */
function toolLabel(name: string): { short: string; pageTool: boolean } {
  const n = name.replace(`mcp__${SERVER_NAME}__`, '');
  if (n.startsWith('webmcp_')) return { short: n.slice('webmcp_'.length), pageTool: true };
  return { short: n.replace(/^browser_/, ''), pageTool: false };
}

const resultText = (content: unknown): string =>
  typeof content === 'string' ? content : Array.isArray(content) ? content.map((c: { text?: string }) => c.text ?? '').join('\n') : '';

/** What the log and the scoreboard read, plus the arrival time: no paths, session ids or long page snapshots. */
function slim(m: Line, t: number): Line {
  const keep: Line = { _t: t, type: m.type };
  if (m.subtype) keep.subtype = m.subtype;
  if (m.type === 'system' && m.subtype === 'init') Object.assign(keep, { model: m.model, mcp_servers: m.mcp_servers });
  if ((m.type === 'assistant' || m.type === 'user') && m.message) {
    const content = Array.isArray(m.message.content)
      ? m.message.content.map((b) => {
          if (b.type === 'tool_use') return { type: b.type, id: b.id, name: b.name, input: b.input };
          if (b.type === 'text') return { type: b.type, text: b.text };
          if (b.type === 'tool_result') return { type: b.type, tool_use_id: b.tool_use_id, is_error: b.is_error, content: resultText(b.content).slice(0, 400) };
          return { type: b.type };
        })
      : m.message.content;
    keep.message = { id: m.message.id, content };
  }
  if (m.type === 'result') {
    for (const k of ['result', 'is_error', 'duration_ms', 'num_turns', 'total_cost_usd', 'modelUsage'] as const) (keep as Record<string, unknown>)[k] = m[k];
  }
  return keep;
}

class Side {
  readonly score: Score;
  child: ChildProcess | null = null;
  private buffer = '';
  private ids = new Set<string>();
  private waiting = new Map<string, { short: string; since: number }>();
  private asking = new Set<string>();
  private raw: fs.WriteStream;
  private slimOut: fs.WriteStream;

  readonly go: GoSide;
  private readonly started: number;
  private readonly dir: string;
  private readonly o: GoOptions;
  private readonly print: (s: string) => void;

  constructor(go: GoSide, started: number, dir: string, o: GoOptions, print: (s: string) => void) {
    this.go = go;
    this.started = started;
    this.dir = dir;
    this.o = o;
    this.print = print;
    this.score = { label: go.side.label, ok: false, modelCalls: 0 };
    this.raw = fs.createWriteStream(path.join(dir, `${go.fixture}.raw.jsonl`));
    this.slimOut = fs.createWriteStream(path.join(dir, `${go.fixture}.jsonl`));
  }

  get slimPath() {
    return path.join(this.dir, `${this.go.fixture}.jsonl`);
  }

  private prefix(t: number) {
    const label = paint(labelColor(this.go.side.label), this.go.side.label.padEnd(6));
    return `${label}  ${dim(`${(t / 1000).toFixed(1)}s`.padStart(6))}  `;
  }

  start(): Promise<void> {
    const { side, prompt, fixture } = this.go;
    let cmd: string;
    let args: string[];
    if (this.o.dryRun) {
      cmd = process.execPath;
      args = [path.join(here, 'replay-claude.ts'), path.join(FIXTURES_DIR, `${fixture}.jsonl`), '--speed', String(this.o.speed)];
    } else {
      cmd = 'claude';
      args = printArgs(side, this.o.model, writeMcpConfig(side), prompt, this.o.toolSearch === true);
    }
    // Its own process group, so Ctrl-C reaches this script only and it stops each agent with its Playwright MCP.
    const child = spawn(cmd, args, { cwd: REPO_DIR, env: agentEnv({ toolSearch: this.o.toolSearch === true }), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    this.child = child;
    let stderr = '';
    child.stdout!.on('data', (chunk: Buffer) => this.onData(chunk));
    child.stderr!.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-2000)));
    return new Promise((resolve) => {
      child.once('close', (code) => {
        if (!this.score.ok && !this.score.error) this.score.error = `exited (${code ?? 'signal'}) without a result${stderr.trim() ? `: ${stderr.trim().split('\n').pop()}` : ''}`;
        this.raw.end();
        this.slimOut.end();
        void Promise.all([finished(this.raw), finished(this.slimOut)]).then(() => resolve());
      });
    });
  }

  stop() {
    if (this.child?.pid && this.child.exitCode === null) {
      try {
        process.kill(-this.child.pid, 'SIGTERM');
      } catch {
        // already gone
      }
    }
  }

  private onData(chunk: Buffer) {
    this.raw.write(chunk);
    this.buffer += chunk.toString();
    let nl: number;
    while ((nl = this.buffer.indexOf('\n')) >= 0) {
      const text = this.buffer.slice(0, nl).trim();
      this.buffer = this.buffer.slice(nl + 1);
      if (!text) continue;
      let m: Line;
      try {
        m = JSON.parse(text) as Line;
      } catch {
        continue;
      }
      // A replayed line carries the original arrival time; a live one gets it now.
      const t = m._t ?? Date.now() - this.started;
      this.slimOut.write(`${JSON.stringify(slim(m, t))}\n`);
      this.onLine(m, t);
    }
  }

  private onLine(m: Line, t: number) {
    if (m.type === 'system' && m.subtype === 'init') {
      const browser = m.mcp_servers?.find((s) => s.name === SERVER_NAME);
      if (browser?.status !== 'connected') this.print(`${this.prefix(t)}${red(`Playwright MCP ${browser?.status ?? 'missing'}`)}`);
    }
    if (m.type === 'assistant' && m.message && Array.isArray(m.message.content)) {
      if (m.message.id) this.ids.add(m.message.id);
      this.score.modelCalls = this.ids.size;
      for (const b of m.message.content) {
        if (b.type !== 'tool_use' || !b.name) continue;
        const { short, pageTool } = toolLabel(b.name);
        this.print(`${this.prefix(t)}${pageTool ? bold(short) : short} ${compactArgs(b.input, this.go.side.base)}`.trimEnd());
        if (pageTool && FORM_TOOLS.has(short) && b.id) {
          this.waiting.set(b.id, { short, since: t });
          this.print(`${' '.repeat(16)}${bold(`waiting for your click (${CLICK_WAIT_S} s)`)}`);
          if (this.o.autoClick && !this.o.dryRun) void autoClick(this.go.side).catch((e) => this.print(`${' '.repeat(16)}${red(`auto-click: ${(e as Error).message}`)}`));
        }
        if (pageTool && ASK_TOOLS.has(short) && b.id) this.asking.add(b.id);
      }
    }
    if (m.type === 'user' && m.message && Array.isArray(m.message.content)) {
      for (const b of m.message.content) {
        if (b.type !== 'tool_result') continue;
        const wait = b.tool_use_id ? this.waiting.get(b.tool_use_id) : undefined;
        const body = resultText(b.content);
        if (b.tool_use_id && this.asking.delete(b.tool_use_id)) {
          // What the page answered after asking the customer (kept or cancelled), not an error to show in red
          const text = body.replace(/^### \w+\s*$/gm, '').replace(/^Called WebMCP tool[^\n]*$/m, '').replace(/\s+/g, ' ').trim();
          this.print(`${' '.repeat(16)}→ ${text.length > 110 ? `${text.slice(0, 109)}…` : text}`);
        } else if (wait) {
          this.waiting.delete(b.tool_use_id!);
          const after = `${((t - wait.since) / 1000).toFixed(1)} s`;
          this.print(`${' '.repeat(16)}${b.is_error ? red(`${wait.short}: no click (${after})`) : green(`clicked after ${after}`)}`);
        } else if (b.is_error) {
          this.print(`${' '.repeat(16)}${red(`error: ${body.replace(/\s+/g, ' ').slice(0, 100)}`)}`);
        }
      }
    }
    if (m.type === 'result') {
      let tokens = 0;
      for (const u of Object.values(m.modelUsage ?? {})) tokens += (u.inputTokens ?? 0) + (u.cacheReadInputTokens ?? 0) + (u.cacheCreationInputTokens ?? 0) + (u.outputTokens ?? 0);
      Object.assign(this.score, {
        ok: !m.is_error,
        durationMs: m.duration_ms,
        tokens,
        costUsd: m.total_cost_usd,
        answer: m.result,
        error: m.is_error ? `${m.subtype ?? 'error'}: ${(m.result ?? '').slice(0, 200)}` : undefined,
      });
      const answer = (m.result ?? '').replace(/\s+/g, ' ');
      this.print(`${this.prefix(t)}${m.is_error ? red('stopped with an error') : green('done')}  ${dim(answer.length > 110 ? `${answer.slice(0, 109)}…` : answer)}`);
    }
  }
}

/** Testing without a person: wait until Next glows, a short pause, then a trusted click (as loan-check.ts does). */
async function autoClick(side: LiveSide): Promise<void> {
  const page = await CdpPage.open(cdpUrl(side.window), (u) => u.startsWith(side.base));
  if (!page) throw new Error(`no tab shows ${side.base}`);
  try {
    await waitFor(() => page.evaluate<boolean>(`!!document.querySelector('[data-testid="next"]')?.matches(':tool-submit-active')`), 15_000, 150);
    await new Promise((r) => setTimeout(r, 1500));
    await humanClick(page, '[data-testid="next"]');
  } finally {
    page.close();
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A CDP answer within `ms`, or null (a tab that closed or navigated mid-poll never answers). */
const within = <T>(p: Promise<T>, ms: number) => Promise.race([p.catch(() => null), sleep(ms).then(() => null)]);

/**
 * Mini demo 4 (#37), testing without a person: the harness plays the customer, who declines. It watches the app's
 * tabs in the agent's window; when the page's confirmation shows (a cancel_booking call, or a cancel clicked in the UI),
 * it waits as a person reading it would, then a trusted click on "Keep booking". It never clicks the confirming
 * button. The "Customer" line is what record/live.ts shows in the clip. Returns the stop function.
 */
export function keepBookingWatcher(side: LiveSide, print: (s: string) => void): () => void {
  let stopped = false;
  const pages = new Map<string, CdpPage>();
  const keepAt = `(() => {
    const b = [...document.querySelectorAll('[data-testid="confirm-dialog"] button')].find((x) => x.textContent.trim() === 'Keep booking');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`;
  void (async () => {
    while (!stopped) {
      const targets = await within(listPages(cdpUrl(side.window)), 2000);
      for (const t of targets ?? []) {
        if (!t.url.startsWith(side.base) || pages.has(t.id)) continue;
        const page = await within(CdpPage.attach(t), 2000);
        if (page) pages.set(t.id, page);
      }
      for (const page of pages.values()) {
        if (stopped || !(await within(page.evaluate<{ x: number; y: number } | null>(keepAt), 1000))) continue;
        await sleep(2500);
        const at = await within(page.evaluate<{ x: number; y: number } | null>(keepAt), 1000);
        if (!at) continue;
        print('Customer  clicks Keep booking');
        for (const type of ['mousePressed', 'mouseReleased'] as const) await page.send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 });
        await waitFor(() => within(page.evaluate<boolean>(`!document.querySelector('[data-testid="confirm-dialog"]')`), 1000), 5000, 150).catch(() =>
          print(`${' '.repeat(16)}${red('auto-click: the confirmation did not close')}`),
        );
      }
      await sleep(250);
    }
    for (const p of pages.values()) p.close();
  })();
  return () => {
    stopped = true;
  };
}

const fmtTokens = (n?: number) => (n === undefined ? '–' : n.toLocaleString('en-US'));

export function scoreboard(scores: Score[]): string[] {
  return scores.map((s) => {
    const label = paint(labelColor(s.label), s.label.padEnd(6));
    if (s.durationMs === undefined) return `${label}  ${red(s.error ?? 'no result')}`;
    const time = `${(s.durationMs / 1000).toFixed(1)} s`.padStart(7);
    const calls = `${String(s.modelCalls).padStart(3)} model calls`;
    return `${label}  ${bold(time)}   ${calls}   ${fmtTokens(s.tokens).padStart(9)} tokens${s.ok ? '' : `   ${red('(error)')}`}`;
  });
}

export async function runGo(sides: GoSide[], o: GoOptions): Promise<Score[]> {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const dir = path.join(DEMO_DIR, 'go', `${stamp}-${o.demo}${o.dryRun ? '-dry-run' : ''}`);
  fs.mkdirSync(dir, { recursive: true });
  if (o.dryRun) {
    for (const s of sides) {
      const f = path.join(FIXTURES_DIR, `${s.fixture}.jsonl`);
      if (!fs.existsSync(f)) throw new Error(`No replay for ${s.side.label}: ${path.relative(REPO_DIR, f)} is missing (a real run with --save-fixtures makes it).`);
    }
  }

  const print = (s: string) => console.log(s);
  const started = Date.now();
  const running = sides.map((g) => new Side(g, started, dir, o, print));
  const header = o.dryRun ? `Replay of a real run (${o.speed}× speed), no model calls` : `${o.model}, ${sides.length > 1 ? 'both agents start now' : 'the agent starts now'}`;
  console.log(`\n${bold(header)}\n`);

  let stopping = false;
  const stopAll = () => {
    if (stopping) return;
    stopping = true;
    console.log(`\n${bold('Stopping the agents')} (the windows stay as they are)…`);
    for (const r of running) r.stop();
  };
  process.on('SIGINT', stopAll);
  process.on('SIGTERM', stopAll);
  const stopWatch = o.demo === 'mini4' && o.autoClick && !o.dryRun ? keepBookingWatcher(sides[0]!.side, print) : undefined;
  try {
    await Promise.all(running.map((r) => r.start()));
  } finally {
    stopWatch?.();
    process.off('SIGINT', stopAll);
    process.off('SIGTERM', stopAll);
  }

  const scores = running.map((r) => r.score);
  console.log('');
  for (const line of scoreboard(scores)) console.log(line);
  console.log(dim(`\nStreams: ${path.relative(REPO_DIR, dir)}/`));
  if (stopping) process.exit(130);

  if (o.saveFixtures && !o.dryRun) {
    if (scores.every((s) => s.ok)) {
      fs.mkdirSync(FIXTURES_DIR, { recursive: true });
      for (const r of running) fs.copyFileSync(r.slimPath, path.join(FIXTURES_DIR, `${r.go.fixture}.jsonl`));
      console.log(dim(`Saved as the --dry-run replay: ${path.relative(REPO_DIR, FIXTURES_DIR)}/`));
    } else console.log(red('Not saved as a replay: a side ended with an error.'));
  }
  return scores;
}
