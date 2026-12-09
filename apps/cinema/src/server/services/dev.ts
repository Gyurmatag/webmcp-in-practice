import 'server-only';
import { getDb, localDb, resetDatabase } from '../db';
import { onWorkers } from '@webmcp-in-practice/cloudflare-kit/next';
import { forbidden } from '../errors';

/** Dev-only endpoints (CINEMA_DEV_ENDPOINTS=1, never on the public deploy): reset the seed, and a DB probe for tests and the benchmark. */
export function assertDevEndpoints(): void {
  if (onWorkers() || process.env.CINEMA_DEV_ENDPOINTS !== '1') throw forbidden('Dev endpoints are off. Start the app with CINEMA_DEV_ENDPOINTS=1.');
}

export function reset(): { ok: true } {
  resetDatabase(localDb().raw);
  return { ok: true };
}

/** What changed since the seed: bookings, holds, refunds, the customer's tickets and the audit log. */
export async function state() {
  const db = getDb();
  return {
    bookings: await db.all('SELECT id, show_id, seats, total, status, created_by, cancel_reason FROM bookings ORDER BY num'),
    holds: await db.all('SELECT id, show_id, seats, total, hash, status, created_by, booking_id FROM holds ORDER BY seq'),
    refunds: await db.all('SELECT id, booking_id, reason, note, status, created_by FROM refunds ORDER BY seq'),
    tickets: await db.all('SELECT show_id, seat, booking_id FROM tickets WHERE booking_id IS NOT NULL ORDER BY booking_id, show_id, seat'),
    audit: await db.all('SELECT actor, source, action, ref, ok, detail FROM audit ORDER BY id'),
  };
}
