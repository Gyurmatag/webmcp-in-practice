import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { waitFor } from './cdp.ts';
import { DISPATCH_DIR, REPO_DIR } from './paths.ts';

/** The dispatcher's session token (apps/dispatch/src/domain/session.ts). */
export const DISPATCHER_SESSION = 'demo-dispatcher';

export interface AppServer {
  baseUrl: string;
  dbPath: string;
  stop(): Promise<void>;
}

export type AppName = 'dispatch' | 'bank';
const APP_DIR = (app: AppName) => (app === 'dispatch' ? DISPATCH_DIR : path.join(REPO_DIR, 'apps/bank'));
/** Each app's dev endpoints (/api/dev/reset, /api/dev/state) and database path come from its own variables. */
const APP_ENV = (app: AppName, dbPath: string) =>
  app === 'dispatch' ? { DISPATCH_DEV_ENDPOINTS: '1', DISPATCH_DB_PATH: dbPath } : { BANK_DEV_ENDPOINTS: '1', BANK_DB_PATH: dbPath };

export async function buildApp(log: (s: string) => void, app: AppName = 'dispatch'): Promise<void> {
  log(`Building apps/${app} (next build)…`);
  await new Promise<void>((resolve, reject) => {
    const child = spawn('pnpm', ['--filter', app, 'build'], { cwd: REPO_DIR, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (out += d.toString()));
    child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`next build failed:\n${out.slice(-3000)}`))));
  });
}

export function hasBuild(app: AppName = 'dispatch'): boolean {
  return fs.existsSync(path.join(APP_DIR(app), '.next/BUILD_ID'));
}

/** A production server of an app (dispatch by default) with its own database file, so workers never share state. */
export async function startApp(opts: { port: number; dbPath: string; logPath: string; app?: AppName }): Promise<AppServer> {
  const app = opts.app ?? 'dispatch';
  fs.mkdirSync(path.dirname(opts.dbPath), { recursive: true });
  const logFd = fs.openSync(opts.logPath, 'a');
  const child = spawn(path.join(APP_DIR(app), 'node_modules/.bin/next'), ['start', '--port', String(opts.port)], {
    cwd: APP_DIR(app),
    env: { ...process.env, ...APP_ENV(app, opts.dbPath), NODE_ENV: 'production' },
    stdio: ['ignore', logFd, logFd],
  });
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
  const baseUrl = `http://localhost:${opts.port}`;
  const stop = async () => {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
    fs.closeSync(logFd);
  };
  try {
    await waitFor(async () => {
      if (child.exitCode !== null) throw new Error(`next start exited, see ${opts.logPath}`);
      return (await fetch(`${baseUrl}/api/dev/state`)).ok;
    }, 60_000, 300);
  } catch (e) {
    await stop();
    throw e;
  }
  return { baseUrl, dbPath: opts.dbPath, stop };
}

/** Call the app's own HTTP API as the signed-in dispatcher (used for setup and the scripted agents). */
export async function api<T = unknown>(baseUrl: string, route: string, init: { method?: string; body?: unknown; agent?: boolean } = {}): Promise<T> {
  const request = () =>
    fetch(`${baseUrl}${route}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: {
        cookie: `dispatch_session=${DISPATCHER_SESSION}`,
        ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(init.agent ? { 'x-initiator': 'agent' } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  // A pooled keep-alive socket the server closed while idle fails with ECONNRESET before the request is
  // processed: send it once more on a fresh connection.
  const res = await request().catch((e: Error & { cause?: { code?: string } }) => {
    if (e.cause?.code === 'ECONNRESET') return request();
    throw e;
  });
  const type = res.headers.get('content-type') ?? '';
  const data = type.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error(`${route} → ${res.status} ${JSON.stringify(data)}`);
  return data as T;
}

export async function resetApp(baseUrl: string): Promise<void> {
  await api(baseUrl, '/api/dev/reset', { method: 'POST' });
}

/** Read the worker's database directly: the checker never trusts the agent or the app's services. */
export function withDb<T>(dbPath: string, fn: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    return fn(db);
  } finally {
    db.close();
  }
}
