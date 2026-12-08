import { FindSeatsInput } from '@/domain/schemas';
import { handler, parseInput, query } from '@/server/http';
import { findSeats } from '@/server/services/seats';
import { currentUser } from '@/server/session';

export const dynamic = 'force-dynamic';
export const GET = handler(async (request) => findSeats(await currentUser(), parseInput(FindSeatsInput, query(request))));
