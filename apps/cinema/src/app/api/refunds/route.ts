import { RefundInput } from '@/domain/schemas';
import { handler, initiator, parseInput, readJson } from '@/server/http';
import { requestRefund } from '@/server/services/bookings';
import { currentUser } from '@/server/session';

export const POST = handler(async (request) => requestRefund(await currentUser(), parseInput(RefundInput, await readJson(request)), initiator(request)));
