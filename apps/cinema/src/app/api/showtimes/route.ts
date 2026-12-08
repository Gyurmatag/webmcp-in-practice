import { FindShowtimesInput } from '@/domain/schemas';
import { handler, parseInput, query } from '@/server/http';
import { findShowtimes } from '@/server/services/catalog';
import { currentUser } from '@/server/session';

export const dynamic = 'force-dynamic';
export const GET = handler(async (request) => {
  await currentUser();
  return findShowtimes(parseInput(FindShowtimesInput, query(request)));
});
