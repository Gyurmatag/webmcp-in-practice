import { CancelInput } from '@/domain/schemas';
import { handler, initiator, parseInput, readJson } from '@/server/http';
import { cancelJob } from '@/server/services/jobs';
import { currentUser } from '@/server/session';

export const POST = handler<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { reason } = parseInput(CancelInput, await readJson(request));
  return cancelJob(await currentUser(), decodeURIComponent((await params).id), reason, initiator(request));
});
