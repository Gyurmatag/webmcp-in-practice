/**
 * The Worker side of the public demo (see the app's worker.ts): the visitor cookie, the public-site headers, and a
 * SQLite Durable Object per visitor that holds that visitor's own copy of the seeded data.
 */
import { DurableObject } from 'cloudflare:workers';
import { VISITOR_COOKIE, VISITOR_ID, type SqlValue, type Statement } from './shared';

export interface Seed {
  /** The CREATE statements; run as one script. */
  schema: string;
  /** Bump it and every visitor's data is seeded again on their next request. */
  version: string;
  /** Inserts the rows through run(), as the local node:sqlite backend does. */
  seed(run: (sql: string, ...params: SqlValue[]) => unknown): void;
}

/** A visitor's data is deleted after this long without a request; their next request seeds a fresh copy. */
export const IDLE_MS = 3 * 60 * 60 * 1000;

class ClaimLost extends Error {}

/** A Durable Object class (export it from the Worker entry) whose instances each hold one visitor's data. */
export function visitorDbClass(seed: Seed) {
  return class VisitorDb extends DurableObject {
    #ready = false;
    #alarmSetAt = 0;

    get #sql(): SqlStorage {
      return this.ctx.storage.sql;
    }

    /** Seed on first use (and after a seed change or the idle deletion); push the idle deletion back. */
    #prepare(): void {
      if (!this.#ready) {
        const hasMeta = this.#sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").toArray().length > 0;
        const version = hasMeta ? this.#sql.exec<{ value: string }>("SELECT value FROM meta WHERE key = 'seed_version'").toArray()[0]?.value : undefined;
        if (version !== seed.version) this.#reseed();
        this.#ready = true;
      }
      const now = Date.now();
      if (now - this.#alarmSetAt > 60_000) {
        this.#alarmSetAt = now;
        void this.ctx.storage.setAlarm(now + IDLE_MS);
      }
    }

    #reseed(): void {
      this.ctx.storage.transactionSync(() => {
        this.#sql.exec('PRAGMA defer_foreign_keys = ON');
        const tables = this.#sql
          .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND substr(name, 1, 7) != 'sqlite_' AND substr(name, 1, 4) != '_cf_'")
          .toArray();
        for (const { name } of tables) this.#sql.exec(`DROP TABLE "${name}"`);
        this.#sql.exec(seed.schema);
        seed.seed((sql, ...params) => this.#sql.exec(sql, ...params).toArray());
      });
    }

    #changes(): number {
      return Number(this.#sql.exec<{ n: number }>('SELECT changes() AS n').one().n);
    }

    all(sql: string, params: SqlValue[] = []) {
      this.#prepare();
      return this.#sql.exec(sql, ...params).toArray();
    }

    first(sql: string, params: SqlValue[] = []) {
      this.#prepare();
      const row = this.#sql.exec(sql, ...params).next();
      return row.done ? null : row.value;
    }

    run(sql: string, params: SqlValue[] = []) {
      this.#prepare();
      this.#sql.exec(sql, ...params).toArray();
      return { changes: this.#changes() };
    }

    /** Atomic, like the local backend's BEGIN IMMEDIATE … COMMIT (a Durable Object runs one call at a time). */
    batch(statements: Statement[], claim = false): boolean {
      this.#prepare();
      try {
        this.ctx.storage.transactionSync(() => {
          statements.forEach(([sql, ...params], i) => {
            this.#sql.exec(sql, ...params).toArray();
            if (i === 0 && claim && this.#changes() !== 1) throw new ClaimLost();
          });
        });
        return true;
      } catch (error) {
        if (error instanceof ClaimLost) return false;
        throw error;
      }
    }

    /** Idle for IDLE_MS: delete this visitor's data. */
    override async alarm(): Promise<void> {
      // First, so a call that runs while the data is deleted seeds a fresh copy instead of finding no tables
      this.#ready = false;
      this.#alarmSetAt = 0;
      await this.ctx.storage.deleteAll();
    }
  };
}

export interface DemoEnv {
  /** Chrome origin-trial tokens for WebMCP, separated by spaces or commas (a secret, so a deploy keeps it). */
  ORIGIN_TRIAL_TOKENS?: string;
}

type Handler = { fetch(request: Request, env: never, ctx: ExecutionContext): Response | Promise<Response> };

const ROBOTS = 'User-agent: *\nDisallow: /\n';

/** The request's cookies as name/value pairs, in order (values as sent). */
function cookiePairs(request: Request): [string, string][] {
  return (request.headers.get('cookie') ?? '')
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const eq = p.indexOf('=');
      return eq < 0 ? [p, ''] : [p.slice(0, eq), p.slice(eq + 1)];
    });
}

/** noindex and the origin-trial tokens, on every response. */
function publicHeaders(response: Response, env: DemoEnv): Response {
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  for (const token of (env.ORIGIN_TRIAL_TOKENS ?? '').split(/[\s,]+/).filter(Boolean)) response.headers.append('Origin-Trial', token);
  return response;
}

/**
 * Wraps OpenNext's handler. Only a request with a valid visitor cookie reaches Next.js (and so a visitor's Durable
 * Object, which seeds its data on first use). Without one the Worker answers itself: a GET or HEAD is sent back to
 * the same URL with a new visitor id in the cookie (a browser follows that at once), anything else gets 403. So a
 * client that keeps no cookies, such as a crawler or a script, can't make the demo seed data. Every response gets
 * noindex and the origin-trial tokens; /robots.txt disallows everything.
 */
export function demoWorker<Env extends DemoEnv>(handler: Handler): ExportedHandler<Env> {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (url.pathname === '/robots.txt') return publicHeaders(new Response(ROBOTS, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }), env);

      const pairs = cookiePairs(request);
      const id = pairs.find(([name, value]) => name === VISITOR_COOKIE && VISITOR_ID.test(value))?.[1];
      if (!id) {
        const noStore = { 'Cache-Control': 'no-store' };
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          return publicHeaders(new Response('This demo needs cookies. Reload the page and try again.', { status: 403, headers: { ...noStore, 'Content-Type': 'text/plain; charset=utf-8' } }), env);
        }
        const response = new Response(null, { status: 307, headers: { ...noStore, Location: url.toString() } });
        response.headers.append('Set-Cookie', `${VISITOR_COOKIE}=${crypto.randomUUID()}; Path=/; HttpOnly; Secure; SameSite=Lax`);
        return publicHeaders(response, env);
      }

      // Exactly one visitor cookie reaches Next.js: the one checked here
      const headers = new Headers(request.headers);
      headers.set('cookie', [...pairs.filter(([name]) => name !== VISITOR_COOKIE).map(([name, value]) => `${name}=${value}`), `${VISITOR_COOKIE}=${id}`].join('; '));
      const response = await handler.fetch(new Request(request, { headers }), env as never, ctx);
      return publicHeaders(new Response(response.body, response), env);
    },
  };
}
