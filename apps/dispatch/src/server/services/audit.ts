import 'server-only';
import { getDb } from '../db';

/**
 * Audit log: every change the app makes (source "app") and every WebMCP tool call the page reports
 * (source "tool": execute() calls, toolactivated, toolcancel), including the refused ones.
 */
export interface AuditEntry {
  actor: string;
  source: 'app' | 'tool';
  action: string;
  job_id?: string | null;
  ok: boolean;
  detail?: string | null;
}

export async function record(entry: AuditEntry): Promise<void> {
  await getDb().run(
    'INSERT INTO audit (at, actor, source, action, job_id, ok, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
    new Date().toISOString(),
    entry.actor,
    entry.source,
    entry.action,
    entry.job_id ?? null,
    entry.ok ? 1 : 0,
    entry.detail ?? null,
  );
}

export interface AuditRow {
  id: number;
  at: string;
  actor: string;
  source: 'app' | 'tool';
  action: string;
  job_id: string | null;
  ok: number;
  detail: string | null;
}

export async function listAudit(options: { job?: string; limit?: number } = {}): Promise<AuditRow[]> {
  const limit = Math.min(options.limit ?? 100, 500);
  if (options.job) return getDb().all<AuditRow>('SELECT * FROM audit WHERE job_id = ? ORDER BY id DESC LIMIT ?', options.job, limit);
  return getDb().all<AuditRow>('SELECT * FROM audit ORDER BY id DESC LIMIT ?', limit);
}

export async function listOutbox(options: { job?: string; limit?: number } = {}) {
  const limit = Math.min(options.limit ?? 50, 200);
  type Row = { id: number; job_id: string; customer: string; message: string; created_at: string };
  if (options.job) return getDb().all<Row>('SELECT * FROM outbox WHERE job_id = ? ORDER BY id DESC LIMIT ?', options.job, limit);
  return getDb().all<Row>('SELECT * FROM outbox ORDER BY id DESC LIMIT ?', limit);
}
