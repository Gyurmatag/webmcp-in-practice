import { HoldInput } from '@/domain/schemas';
import { handler, initiator, parseInput, readJson } from '@/server/http';
import { holdSeats } from '@/server/services/holds';
import { currentUser } from '@/server/session';

export const POST = handler(async (request) => holdSeats(await currentUser(), parseInput(HoldInput, await readJson(request)), initiator(request)));
