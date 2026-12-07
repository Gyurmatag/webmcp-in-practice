import { CompareInput } from '@/domain/schemas';
import { handler, parseInput } from '@/server/http';
import { compareOffers } from '@/server/services/loans';
import { currentUser } from '@/server/session';

export const GET = handler(async (request) => {
  const user = await currentUser();
  const q = new URL(request.url).searchParams;
  return compareOffers(user.id, parseInput(CompareInput, { amount: q.get('amount') ?? undefined, term_months: q.get('term_months') ?? undefined }));
});
