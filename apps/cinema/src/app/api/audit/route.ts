import { normalizeBookingId, normalizeShowId } from '@/domain/calendar';
import { AuditInput } from '@/domain/schemas';
import { handler, parseInput, query, readJson } from '@/server/http';
import { listAudit, record } from '@/server/services/audit';
import { currentUser } from '@/server/session';

export const dynamic = 'force-dynamic';
export const GET = handler(async (request) => {
  await currentUser();
  const q = query(request);
  return { entries: await listAudit({ ref: q.ref, limit: q.limit ? Number(q.limit) : undefined }) };
});

/** The page reports every WebMCP tool call (execute, toolactivated, toolcancel) here. */
export const POST = handler(async (request) => {
  const user = await currentUser();
  const entry = parseInput(AuditInput, await readJson(request));
  const input = entry.input && typeof entry.input === 'object' ? (entry.input as Record<string, unknown>) : {};
  const ref = normalizeBookingId(input.booking) ?? normalizeShowId(input.show);
  const inputText = entry.input === undefined ? '' : JSON.stringify(entry.input).slice(0, 300);
  await record({
    actor: `assistant (${user.label}'s session)`,
    source: 'tool',
    action: entry.event && entry.event !== 'call' ? `${entry.tool} · ${entry.event}` : entry.tool,
    ref,
    ok: entry.ok,
    detail: [inputText && `input ${inputText}`, entry.message].filter(Boolean).join(' → ') || null,
  });
  return new Response(null, { status: 204 });
});
