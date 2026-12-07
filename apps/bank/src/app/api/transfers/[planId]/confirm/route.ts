import { ConfirmTransferInput } from '@/domain/schemas';
import { handler, parseInput, readJson } from '@/server/http';
import { confirmTransfer } from '@/server/services/transfers';
import { currentUser } from '@/server/session';

type Ctx = { params: Promise<{ planId: string }> };

/** The only place money moves. No WebMCP tool calls this. */
export const POST = handler<Ctx>(async (request, { params }) => {
  const user = await currentUser();
  const { code } = parseInput(ConfirmTransferInput, await readJson(request));
  return confirmTransfer(user.id, (await params).planId, code);
});
