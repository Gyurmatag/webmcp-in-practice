import { CancelInput } from '@/domain/schemas';
import { handler, initiator, parseInput, readJson } from '@/server/http';
import { cancelBooking } from '@/server/services/bookings';
import { currentUser } from '@/server/session';

export const POST = handler<{ params: Promise<{ id: string }> }>(async (request, { params }) => {
  const { reason } = parseInput(CancelInput, await readJson(request));
  return cancelBooking(await currentUser(), decodeURIComponent((await params).id), reason, initiator(request));
});
