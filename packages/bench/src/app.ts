import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { waitFor } from './cdp.ts';
import { BANK_DIR, REPO_DIR } from './paths.ts';

/** The demo customer's session token (apps/bank/src/domain/session.ts). */
export const DEMO_SESSION = 'demo-session-u1';
export const DEMO_USER = 'u_1';

export interface BankServer {
  baseUrl: string;
  dbPath: string;
  stop(): Promise<void>;
}

export async function buildBank(log: (s: string) => void): Promise<void> {
  log('Building apps/bank (next build)…');
  await new Promise<void>((resolve, reject) => {
    const child = spawn('pnpm', ['--filter', 'bank', 'build'], { cwd: REPO_DIR, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (out += d.toString()));
    child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`next build failed:\n${out.slice(-3000)}`))));
  });
}

/** A production server of the bank app with its own database file, so workers never share state. */
export async function startBank(opts: { port: number; dbPath: string; logPath: string }): Promise<BankServer> {
  fs.mkdirSync(path.dirname(opts.dbPath), { recursive: true });
  const logFd = fs.openSync(opts.logPath, 'a');
  const child = spawn(path.join(BANK_DIR, 'node_modules/.bin/next'), ['start', '--port', String(opts.port)], {
    cwd: BANK_DIR,
    env: { ...process.env, BANK_DEV_ENDPOINTS: '1', BANK_DB_PATH: opts.dbPath, NODE_ENV: 'production' },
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

/** Call the app's own HTTP API as the signed-in demo customer (used for setup and the scripted agents). */
export async function api<T = unknown>(baseUrl: string, route: string, init: { method?: string; body?: unknown; agent?: boolean } = {}): Promise<T> {
  const res = await fetch(`${baseUrl}${route}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: {
      cookie: `bank_session=${DEMO_SESSION}`,
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(init.agent ? { 'x-initiator': 'agent' } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const type = res.headers.get('content-type') ?? '';
  const data = type.includes('json') ? await res.json() : await res.arrayBuffer();
  if (!res.ok) throw new Error(`${route} → ${res.status} ${JSON.stringify(data)}`);
  return data as T;
}

export async function resetBank(baseUrl: string): Promise<void> {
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
