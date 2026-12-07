import 'server-only';
import { getDb, resetDatabase } from '../db';
import { forbidden } from '../errors';

/** Dev-only endpoints (DISPATCH_DEV_ENDPOINTS=1): reset the seed, and a DB probe for tests and the benchmark. */
export function assertDevEndpoints(): void {
  if (process.env.DISPATCH_DEV_ENDPOINTS !== '1') throw forbidden('Dev endpoints are off. Start the app with DISPATCH_DEV_ENDPOINTS=1.');
}

export function reset(): { ok: true } {
  resetDatabase(getDb().raw);
  return { ok: true };
}

export async function state() {
  const db = getDb();
  return {
    jobs: await db.all('SELECT id, status, technician_id, date, start_hour, hours, skill, priority, cancel_reason FROM jobs ORDER BY num'),
    proposals: await db.all('SELECT id, kind, job_id, technician_id, date, start_hour, end_hour, hash, status, created_by FROM proposals ORDER BY seq'),
    absences: await db.all('SELECT technician_id, date, reason, created_by FROM absences ORDER BY date, technician_id'),
    outbox: await db.all('SELECT job_id, customer, message FROM outbox ORDER BY id'),
    audit: await db.all('SELECT actor, source, action, job_id, ok, detail FROM audit ORDER BY id'),
  };
}
