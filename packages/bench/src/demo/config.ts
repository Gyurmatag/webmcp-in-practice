/**
 * Demo day (DEMO.md): ports, folders and windows shared by the pnpm demo:* scripts. Everything the demos write
 * (databases, logs, Chrome profiles, MCP configs) lives in .demo/ at the repo root, which git ignores.
 */
import path from 'node:path';
import type { AppName } from '../app.ts';
import { REPO_DIR } from '../paths.ts';

export const DEMO_DIR = path.join(REPO_DIR, '.demo');

export interface DemoApp {
  /** Which app's build it runs. */
  app: AppName;
  /** What the scripts call it. */
  label: string;
  port: number;
  dbPath: string;
  logPath: string;
}

/**
 * dispatch :3000 (mini demos, both live demos' WebMCP side), bank :3001 (the loan demo), and a second dispatch on
 * :3002 with its own database for the UI-automation side of live demo 1, so the two agents never see each other's
 * proposals (as in the benchmark, where every run has its own database).
 */
export const DEMO_APPS: DemoApp[] = [
  { app: 'dispatch', label: 'dispatch', port: 3000, dbPath: path.join(DEMO_DIR, 'data/dispatch.db'), logPath: path.join(DEMO_DIR, 'logs/dispatch.log') },
  { app: 'bank', label: 'bank', port: 3001, dbPath: path.join(DEMO_DIR, 'data/bank.db'), logPath: path.join(DEMO_DIR, 'logs/bank.log') },
  { app: 'dispatch', label: 'dispatch (UI automation)', port: 3002, dbPath: path.join(DEMO_DIR, 'data/dispatch-ui.db'), logPath: path.join(DEMO_DIR, 'logs/dispatch-ui.log') },
];

export const url = (port: number, route = '') => `http://localhost:${port}${route}`;

export type WindowKind = 'webmcp' | 'ui-automation';

export interface DemoWindow {
  kind: WindowKind;
  title: string;
  /** Chrome's remote debugging port: Playwright MCP attaches here. */
  cdpPort: number;
  profileDir: string;
  webmcp: boolean;
  /** Tabs in this order; Playwright MCP starts on the first one. */
  tabs: string[];
  position: [number, number];
}

export const WINDOWS: Record<WindowKind, DemoWindow> = {
  webmcp: {
    kind: 'webmcp',
    title: 'demo Chrome (WebMCP on)',
    cdpPort: 9240,
    profileDir: path.join(DEMO_DIR, 'chrome-webmcp'),
    webmcp: true,
    tabs: [url(3000, '/board'), url(3000, '/team'), url(3000, '/jobs/J-1042'), url(3001, '/loans/apply')],
    position: [0, 0],
  },
  'ui-automation': {
    kind: 'ui-automation',
    title: 'UI-automation Chrome (WebMCP off)',
    cdpPort: 9241,
    profileDir: path.join(DEMO_DIR, 'chrome-ui-automation'),
    webmcp: false,
    tabs: [url(3002, '/board')],
    position: [80, 60],
  },
};

export const cdpUrl = (w: DemoWindow) => `http://127.0.0.1:${w.cdpPort}`;

/** Which of a window's start tabs a URL belongs to (/jobs/J-1042 may be redirected to /jobs/1042). */
export const tabKey = (u: string) => new URL(u).origin + new URL(u).pathname.split('/').slice(0, 2).join('/');

/**
 * True when something answers on the port (a demo server, or a dev server in the way). Tried twice: a pooled
 * keep-alive socket the server closed while idle fails once with ECONNRESET although the server is fine.
 */
export async function answers(target: string): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await fetch(target, { signal: AbortSignal.timeout(3000) });
      return true;
    } catch {
      // try once more on a fresh connection
    }
  }
  return false;
}
