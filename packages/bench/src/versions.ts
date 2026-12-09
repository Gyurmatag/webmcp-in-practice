/**
 * The versions behind a run. Every bench, e2e and evals run writes them into its meta.json (and the e2e/evals
 * result) and prints them above its summary, so each number on a slide traces back to the exact stack.
 *
 *   node src/versions.ts                   print what is installed now
 *   node src/pin-versions.ts <results dir> add the block to a run that finished before this existed
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { packageVersion, REPO_DIR } from './paths.ts';

export const WEBMCP_SPEC_REPO = 'webmachinelearning/webmcp';
/** The installed Google Chrome, which webmcp-evals launches with --chrome-channel chrome. */
const CHROME_STABLE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export interface Versions {
  /** The browser the run drove, as its binary reports itself. */
  chrome: string | null;
  playwright: string | null;
  playwright_mcp: string | null;
  webmcp_evals: string | null;
  claude_code: string | null;
  /** The model the run used; null when no model was called (smoke tests). */
  model: string | null;
  /** The newest commit of the WebMCP spec repository when the run started. */
  webmcp_spec: { repo: string; commit: string | null; date: string | null; error?: string };
  node: string;
  /** HEAD of this repository, and whether the app's folder had uncommitted changes. */
  app_commit: string | null;
  app_dirty: boolean;
  collected_at: string;
  /** Set when the block was added after the run (node src/versions.ts --pin). */
  pinned_after_run?: string;
}

function sh(cmd: string, args: string[]): string | null {
  try {
    return execFileSync(cmd, args, { cwd: REPO_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000 }).trim() || null;
  } catch {
    return null;
  }
}

const safeVersion = (name: string) => {
  try {
    return packageVersion(name);
  } catch {
    return null;
  }
};

/** Chrome for Testing as Playwright installs it (bench, e2e), or the installed Google Chrome (evals). */
export function chromeVersion(browser: 'bundled' | 'chrome' = 'bundled'): string | null {
  return sh(browser === 'chrome' ? CHROME_STABLE : chromium.executablePath(), ['--version']);
}

/** The spec repository's newest commit at `at` (GitHub's public API, no token; generic user agent). */
export async function specRevision(at?: Date): Promise<Versions['webmcp_spec']> {
  const url = `https://api.github.com/repos/${WEBMCP_SPEC_REPO}/commits?per_page=1${at ? `&until=${at.toISOString()}` : ''}`;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'webmcp-bench', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8_000) });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const [c] = (await res.json()) as { sha: string; commit: { committer: { date: string } } }[];
    if (!c) throw new Error('no commits');
    return { repo: WEBMCP_SPEC_REPO, commit: c.sha.slice(0, 12), date: c.commit.committer.date };
  } catch (e) {
    return { repo: WEBMCP_SPEC_REPO, commit: null, date: null, error: `not looked up: ${(e as Error).message}` };
  }
}

export async function collectVersions(o: { browser?: 'bundled' | 'chrome'; chrome?: string | null; model?: string | null; claudeBin?: string; app?: string; at?: Date } = {}): Promise<Versions> {
  const claude = sh(o.claudeBin ?? 'claude', ['--version']);
  return {
    chrome: o.chrome ?? chromeVersion(o.browser),
    playwright: safeVersion('playwright-core'),
    playwright_mcp: safeVersion('@playwright/mcp'),
    webmcp_evals: safeVersion('webmcp-evals'),
    claude_code: claude ? claude.replace(/\s*\(Claude Code\)\s*$/, '') : null,
    model: o.model ?? null,
    webmcp_spec: await specRevision(o.at),
    node: process.version,
    app_commit: sh('git', ['rev-parse', '--short', 'HEAD']),
    // Uncommitted changes in the app (all apps when none is named) or in the WebMCP kit every app uses
    app_dirty: (sh('git', ['status', '--porcelain', '--', o.app ? `apps/${o.app}` : 'apps', 'packages/webmcp-kit']) ?? '').length > 0,
    collected_at: new Date().toISOString(),
  };
}

export function versionLines(v: Versions): string[] {
  const spec = v.webmcp_spec.commit ? `${v.webmcp_spec.repo}@${v.webmcp_spec.commit} (${v.webmcp_spec.date})` : `${v.webmcp_spec.repo}: ${v.webmcp_spec.error ?? 'unknown'}`;
  const rows: [string, string | null][] = [
    ['Chrome', v.chrome],
    ['Playwright', v.playwright],
    ['Playwright MCP', v.playwright_mcp],
    ['webmcp-evals', v.webmcp_evals],
    ['Claude Code CLI', v.claude_code],
    ['Model', v.model ?? 'none (no model calls)'],
    ['WebMCP spec', spec],
    ['Node', v.node],
    ['App commit', v.app_commit ? `${v.app_commit}${v.app_dirty ? ' + uncommitted app changes' : ''}` : null],
  ];
  return [
    `Versions${v.pinned_after_run ? ` (${v.pinned_after_run})` : ''}`,
    ...rows.map(([k, val]) => `  ${k.padEnd(16)} ${val ?? 'unknown'}`),
  ];
}

export function printVersions(v: Versions, log: (s: string) => void = console.log) {
  for (const line of versionLines(v)) log(line);
  log('');
}

/** The versions of a results folder: its last session's block in meta.json. */
export function readVersions(outDir: string): Versions | null {
  const metaPath = path.join(outDir, 'meta.json');
  if (!fs.existsSync(metaPath)) return null;
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { sessions?: { versions?: Versions }[] };
  return meta.sessions?.at(-1)?.versions ?? null;
}

// node src/versions.ts prints what is installed now
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) printVersions(await collectVersions());
