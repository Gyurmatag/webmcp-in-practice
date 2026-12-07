import { DraftTransferInput } from '@/domain/schemas';
import { handler, initiator, parseInput, readJson } from '@/server/http';
import { draftTransfer } from '@/server/services/transfers';
import { currentUser } from '@/server/session';

/** Creates a plan only. Money moves in /confirm, after the user's SCA code. */
export const POST = handler(async (request) => {
  const user = await currentUser();
  const input = parseInput(DraftTransferInput, await readJson(request));
  return draftTransfer(user.id, input, initiator(request));
});
