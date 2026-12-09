import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { onWorkers, visitorDb, type SqlValue, type Statement } from '@webmcp-in-practice/cloudflare-kit/next';
import { SCHEMA_SQL, SEED_VERSION, seedDatabase } from './seed';

/**
 * The async, D1-shaped interface every service uses. Locally it is backed by node:sqlite; in the public demo on
 * Cloudflare Workers, by the visitor's own Durable Object (VisitorDb below).
 */
export interface Db {
  all<T>(sql: string, ...params: SQLInputValue[]): Promise<T[]>;
  first<T>(sql: string, ...params: SQLInputValue[]): Promise<T | null>;
  run(sql: string, ...params: SQLInputValue[]): Promise<{ changes: number }>;
  /**
   * Runs all statements atomically, like D1's batch(). With `claim`, the first statement must change exactly one
   * row (e.g. "UPDATE … WHERE status = 'open'"), or nothing is written and it returns false: of two concurrent
   * requests, one wins. (On D1, write the following statements with a condition on the claimed row instead.)
   */
  batch(statements: [sql: string, ...params: SQLInputValue[]][], options?: { claim?: boolean }): Promise<boolean>;
}

class SqliteDb implements Db {
  constructor(readonly raw: DatabaseSync) {}
  async all<T>(sql: string, ...params: SQLInputValue[]) {
    // node:sqlite rows have a null prototype; React only passes plain objects to client components
    return this.raw.prepare(sql).all(...params).map((row) => ({ ...row })) as T[];
  }
  async first<T>(sql: string, ...params: SQLInputValue[]) {
    const row = this.raw.prepare(sql).get(...params);
    return row ? ({ ...row } as T) : null;
  }
  async run(sql: string, ...params: SQLInputValue[]) {
    const result = this.raw.prepare(sql).run(...params);
    return { changes: Number(result.changes) };
  }
  async batch(statements: [string, ...SQLInputValue[]][], options: { claim?: boolean } = {}) {
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      for (const [i, [sql, ...params]] of statements.entries()) {
        const { changes } = this.raw.prepare(sql).run(...params);
        if (i === 0 && options.claim && Number(changes) !== 1) {
          this.raw.exec('ROLLBACK');
          return false;
        }
      }
      this.raw.exec('COMMIT');
      return true;
    } catch (error) {
      this.raw.exec('ROLLBACK');
      throw error;
    }
  }
}

/** The public demo on Cloudflare Workers: each visitor's queries go to their own seeded copy (cloudflare-kit). */
class VisitorDb implements Db {
  async all<T>(sql: string, ...params: SQLInputValue[]) {
    return (await (await visitorDb()).all(sql, params as SqlValue[])) as T[];
  }
  async first<T>(sql: string, ...params: SQLInputValue[]) {
    return (await (await visitorDb()).first(sql, params as SqlValue[])) as T | null;
  }
  async run(sql: string, ...params: SQLInputValue[]) {
    return (await visitorDb()).run(sql, params as SqlValue[]);
  }
  async batch(statements: [string, ...SQLInputValue[]][], options: { claim?: boolean } = {}) {
    return (await visitorDb()).batch(statements as Statement[], Boolean(options.claim));
  }
}

function dbPath(): string {
  // Runtime-only path (local SQLite); keep it out of build-time file tracing.
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.CINEMA_DB_PATH ?? '.data/cinema.db');
}

/** Drop everything and load the deterministic seed. */
export function resetDatabase(raw: DatabaseSync): void {
  const tables = raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
  raw.exec('PRAGMA foreign_keys = OFF');
  for (const { name } of tables) raw.exec(`DROP TABLE IF EXISTS "${name}"`);
  raw.exec(SCHEMA_SQL);
  raw.exec('BEGIN');
  try {
    seedDatabase((sql, ...params) => raw.prepare(sql).run(...params));
    raw.exec('COMMIT');
  } catch (error) {
    raw.exec('ROLLBACK');
    throw error;
  }
}

function open(): SqliteDb {
  const file = dbPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Loaded at run time, not imported: the Cloudflare build has no node:sqlite and never runs this
  const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
  const raw = new sqlite.DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  let version: string | undefined;
  try {
    version = (raw.prepare("SELECT value FROM meta WHERE key = 'seed_version'").get() as { value: string } | undefined)?.value;
  } catch {
    version = undefined;
  }
  if (version !== SEED_VERSION) resetDatabase(raw);
  return new SqliteDb(raw);
}

const globalForDb = globalThis as unknown as { __cinemaDb?: SqliteDb };
const visitorBackend = new VisitorDb();

/** The Db every service uses: the local database, or in the deployed Worker the visitor's own copy. */
export function getDb(): Db {
  return onWorkers() ? visitorBackend : localDb();
}

/** The local node:sqlite database (the dev endpoints reset it). */
export function localDb(): SqliteDb {
  globalForDb.__cinemaDb ??= open();
  return globalForDb.__cinemaDb;
}
