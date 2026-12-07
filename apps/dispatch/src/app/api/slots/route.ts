import { FindSlotsInput } from '@/domain/schemas';
import { handler, parseInput, query } from '@/server/http';
import { findFreeSlots } from '@/server/services/schedule';
import { currentUser } from '@/server/session';

export const GET = handler(async (request) => findFreeSlots(await currentUser(), parseInput(FindSlotsInput, query(request))));
