import 'server-only';
import { z } from 'zod';
import { getDb } from '../db';

export const AuditEntry = z.object({
  tool: z.string().max(60),
  ok: z.boolean(),
  ms: z.number().int().min(0).max(600_000),
  message: z.string().max(500).optional(),
});

/** Audit log: every tool execute() the page saw, per user. */
export async function recordToolCall(userId: string, entry: z.output<typeof AuditEntry>) {
  await getDb().run(
    'INSERT INTO tool_audit (user_id, at, tool, ok, ms, message) VALUES (?, ?, ?, ?, ?, ?)',
    userId,
    new Date().toISOString(),
    entry.tool,
    entry.ok ? 1 : 0,
    entry.ms,
    entry.message ?? null,
  );
}
