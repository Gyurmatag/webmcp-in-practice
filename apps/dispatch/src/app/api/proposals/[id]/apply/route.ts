import { ApplyInput } from '@/domain/schemas';
import { handler, parseInput, readJson } from '@/server/http';
import { applyProposal } from '@/server/services/proposals';
import { currentUser } from '@/server/session';

export const POST = handler<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { hash } = parseInput(ApplyInput, await readJson(request));
  return applyProposal(await currentUser(), (await params).id, hash);
});
