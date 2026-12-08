import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { CdpPage, waitFor } from './cdp.ts';

export type Mode = 'A' | 'B';
export const MODES: Mode[] = ['A', 'B'];
export const MODE_LABEL: Record<Mode, string> = { A: 'ui_automation', B: 'webmcp' };

export interface Chrome {
  cdpUrl: string;
  version: string;
  close(): Promise<void>;
}

export interface PageProbe {
  url: string;
  hydrated: boolean;
  pending: string | null;
  modelContext: boolean;
}

const PROBE = `(() => {
  const d = document.documentElement.dataset;
  return {
    url: location.href,
    hydrated: d.webmcpHydrated === '1',
    pending: d.webmcpPending ?? null,
    modelContext: typeof (document.modelContext ?? navigator.modelContext) !== 'undefined',
  };
})()`;

/**
 * One fresh Chrome per run, the same binary in both modes. The only difference between the modes is the
 * WebMCP feature: on in B, explicitly off in A. The page starts on `startUrl`, so both agents begin from the
 * same open tab.
 */
export async function launchChrome(opts: {
  mode: Mode;
  port: number;
  startUrl: string;
  headed: boolean;
  executablePath?: string;
  /** More Chrome flags (the recordings set the UI language). */
  extraArgs?: string[];
}): Promise<Chrome> {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `bench-chrome-${opts.mode}-`));
  const executable = opts.executablePath ?? chromium.executablePath();
  const args = [
    `--remote-debugging-port=${opts.port}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-search-engine-choice-screen',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-default-apps',
    '--disable-sync',
    '--password-store=basic',
    '--use-mock-keychain',
    '--window-size=1440,900',
    opts.mode === 'B' ? '--enable-features=WebMCP' : '--disable-features=WebMCP',
    ...(opts.headed ? [] : ['--headless']),
    ...(opts.extraArgs ?? []),
    opts.startUrl,
  ];
  const child = spawn(executable, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)));
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));

  const cdpUrl = `http://127.0.0.1:${opts.port}`;
  const close = async () => {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
    fs.rmSync(userDataDir, { recursive: true, force: true });
  };

  try {
    const version = await waitFor(async () => {
      if (child.exitCode !== null) throw new Error(`Chrome exited: ${stderr}`);
      const res = await fetch(`${cdpUrl}/json/version`);
      return ((await res.json()) as { Browser: string }).Browser;
    }, 20_000);
    return { cdpUrl, version, close };
  } catch (e) {
    await close();
    throw e;
  }
}

/** Wait until the app page in the browser hydrated (and, with WebMCP on, registered its tools). */
export async function waitForApp(cdpUrl: string, mode: Mode, urlPart: string, timeoutMs = 20_000): Promise<PageProbe> {
  return waitFor(async () => {
    const page = await CdpPage.open(cdpUrl, (u) => u.includes(urlPart));
    if (!page) return null;
    try {
      const probe = await page.evaluate<PageProbe>(PROBE);
      if (!probe.hydrated) return null;
      if (mode === 'B' && probe.pending !== '0') return null;
      return probe;
    } finally {
      page.close();
    }
  }, timeoutMs, 250);
}

/** The mode is what we claim it is: page tools invisible in A, registered in B. Throws otherwise. */
export function assertMode(mode: Mode, probe: PageProbe) {
  if (mode === 'A' && probe.modelContext) throw new Error('Mode A: document.modelContext exists, WebMCP is not off');
  if (mode === 'B' && !probe.modelContext) throw new Error('Mode B: document.modelContext is missing, WebMCP is not on');
}
