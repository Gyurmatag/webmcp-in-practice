/**
 * The Next.js side of the public demo: on Cloudflare Workers, the app's Db sends each query to the visitor's own
 * Durable Object (worker.ts). Under next dev / next start nothing here runs: the app uses local node:sqlite.
 */
import { getCloudflareContext } from '@opennextjs/cloudflare';
import { cookies } from 'next/headers';
import { VISITOR_COOKIE, VISITOR_ID, type VisitorDbRpc } from './shared';

export type { SqlValue, Statement, VisitorDbRpc } from './shared';

/** True in the deployed Worker, false under Node.js (next dev, next start, the tests and the benchmark). */
export function onWorkers(): boolean {
  return typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers';
}

interface VisitorDbNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): VisitorDbRpc;
}

/** The Durable Object that holds this request's visitor's data. */
export async function visitorDb(): Promise<VisitorDbRpc> {
  const id = (await cookies()).get(VISITOR_COOKIE)?.value;
  // The Worker lets only requests with a valid visitor id through to Next.js, so this is a bug, not a visitor
  if (!id || !VISITOR_ID.test(id)) throw new Error('This request has no visitor id');
  const { VISITOR_DB } = getCloudflareContext().env as unknown as { VISITOR_DB: VisitorDbNamespace };
  return VISITOR_DB.get(VISITOR_DB.idFromName(id));
}
