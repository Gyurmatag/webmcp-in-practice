import { handler, parseInput, readJson } from '@/server/http';
import { AuditEntry, recordToolCall } from '@/server/services/audit';
import { currentUser } from '@/server/session';

export const POST = handler(async (request) => {
  const user = await currentUser();
  await recordToolCall(user.id, parseInput(AuditEntry, await readJson(request)));
  return new Response(null, { status: 204 });
});
