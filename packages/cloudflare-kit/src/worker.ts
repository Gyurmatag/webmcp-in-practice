/**
 * The Worker side of the public demo (see the app's worker.ts): the visitor cookie, the public-site headers, and a
 * SQLite Durable Object per visitor that holds that visitor's own copy of the seeded data.
 */
import { DurableObject } from 'cloudflare:workers';
import { VISITOR_COOKIE, VISITOR_ID, type SqlValue, type Statement } from './shared';

export interface Seed {
  /** CREATE statements separated by semicolons (none inside a statement). */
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
        for (const statement of seed.schema.split(';').map((s) => s.trim()).filter(Boolean)) this.#sql.exec(statement);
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
      return this.#sql.exec(sql, ...params).toArray()[0] ?? null;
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
      await this.ctx.storage.deleteAll();
      this.#ready = false;
      this.#alarmSetAt = 0;
    }
  };
}

export interface DemoEnv {
  /** Chrome origin-trial tokens for WebMCP, separated by spaces or commas (a secret, so a deploy keeps it). */
  ORIGIN_TRIAL_TOKENS?: string;
}

type Handler = { fetch(request: Request, env: never, ctx: ExecutionContext): Response | Promise<Response> };

/**
 * Wraps OpenNext's handler: every request gets a visitor id (a session cookie, issued on the first request and
 * passed on to Next.js on that same request), and every response gets noindex and the origin-trial tokens.
 */
export function demoWorker<Env extends DemoEnv>(handler: Handler): ExportedHandler<Env> {
  return {
    async fetch(request, env, ctx) {
      const pairs = (request.headers.get('cookie') ?? '').split(';').map((p) => p.trim()).filter(Boolean);
      const mine = (p: string) => p.startsWith(`${VISITOR_COOKIE}=`);
      const current = pairs.find(mine)?.slice(VISITOR_COOKIE.length + 1);
      let forward: Request = request;
      let issued: string | undefined;
      if (!current || !VISITOR_ID.test(current)) {
        issued = crypto.randomUUID();
        const headers = new Headers(request.headers);
        headers.set('cookie', [...pairs.filter((p) => !mine(p)), `${VISITOR_COOKIE}=${issued}`].join('; '));
        forward = new Request(request, { headers });
      }
      const response = await handler.fetch(forward, env as never, ctx);
      const out = new Response(response.body, response);
      if (issued) out.headers.append('Set-Cookie', `${VISITOR_COOKIE}=${issued}; Path=/; HttpOnly; Secure; SameSite=Lax`);
      out.headers.set('X-Robots-Tag', 'noindex, nofollow');
      for (const token of (env.ORIGIN_TRIAL_TOKENS ?? '').split(/[\s,]+/).filter(Boolean)) out.headers.append('Origin-Trial', token);
      return out;
    },
  };
}
