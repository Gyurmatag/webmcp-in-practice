/**
 * The cookie that keeps a visitor's own copy of the demo data (a browser session cookie). The __Host- prefix makes
 * the browser accept it only with Secure, Path=/ and no Domain, so no other shiwa.io subdomain can set or shadow it.
 */
export const VISITOR_COOKIE = '__Host-demo_visitor';
export const VISITOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type SqlValue = string | number | null;
export type Statement = [sql: string, ...params: SqlValue[]];

/** What the Next.js side calls on a visitor's Durable Object (RPC). */
export interface VisitorDbRpc {
  all(sql: string, params: SqlValue[]): Promise<Record<string, unknown>[]>;
  first(sql: string, params: SqlValue[]): Promise<Record<string, unknown> | null>;
  run(sql: string, params: SqlValue[]): Promise<{ changes: number }>;
  /** Atomic. With claim, the first statement must change exactly one row, or nothing is written and it returns false. */
  batch(statements: Statement[], claim: boolean): Promise<boolean>;
}
