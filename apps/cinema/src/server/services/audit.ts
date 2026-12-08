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
  /** The booking, show or hold it is about. */
  ref?: string | null;
  ok: boolean;
  detail?: string | null;
}

export async function record(entry: AuditEntry): Promise<void> {
  await getDb().run(
    'INSERT INTO audit (at, actor, source, action, ref, ok, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
    new Date().toISOString(),
    entry.actor,
    entry.source,
    entry.action,
    entry.ref ?? null,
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
  ref: string | null;
  ok: number;
  detail: string | null;
}

export async function listAudit(options: { ref?: string; limit?: number } = {}): Promise<AuditRow[]> {
  const limit = Math.min(options.limit ?? 100, 500);
  if (options.ref) return getDb().all<AuditRow>('SELECT * FROM audit WHERE ref = ? ORDER BY id DESC LIMIT ?', options.ref, limit);
  return getDb().all<AuditRow>('SELECT * FROM audit ORDER BY id DESC LIMIT ?', limit);
}
