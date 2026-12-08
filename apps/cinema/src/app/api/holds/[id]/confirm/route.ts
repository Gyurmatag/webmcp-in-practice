import { ConfirmInput } from '@/domain/schemas';
import { handler, parseInput, readJson } from '@/server/http';
import { confirmHold } from '@/server/services/holds';
import { currentUser } from '@/server/session';

/** The customer's Confirm click (UI only: no tool calls this). */
export const POST = handler<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { hash } = parseInput(ConfirmInput, await readJson(request));
  return confirmHold(await currentUser(), decodeURIComponent((await params).id), hash);
});
