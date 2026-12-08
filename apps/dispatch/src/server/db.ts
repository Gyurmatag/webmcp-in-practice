import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { SCHEMA_SQL, SEED_VERSION, seedDatabase } from './seed';

/**
 * The async, D1-shaped interface every service uses. Locally it is backed by node:sqlite;
 * a Cloudflare D1 adapter implements the same four methods.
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

function dbPath(): string {
  // Runtime-only path (local SQLite); keep it out of build-time file tracing.
  return path.resolve(/*turbopackIgnore: true*/ process.cwd(), process.env.DISPATCH_DB_PATH ?? '.data/dispatch.db');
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
  const raw = new DatabaseSync(file);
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

const globalForDb = globalThis as unknown as { __dispatchDb?: SqliteDb };

export function getDb(): SqliteDb {
  globalForDb.__dispatchDb ??= open();
  return globalForDb.__dispatchDb;
}
