import { EligibilityInput } from '@/domain/schemas';
import { handler, parseInput } from '@/server/http';
import { checkEligibility } from '@/server/services/loans';
import { currentUser } from '@/server/session';

/** Soft check from the bank's own data. Records nothing. */
export const GET = handler(async (request) => {
  const user = await currentUser();
  const q = new URL(request.url).searchParams;
  return checkEligibility(
    user.id,
    parseInput(EligibilityInput, { amount: q.get('amount') ?? undefined, term_months: q.get('term_months') ?? undefined, product: q.get('product') ?? undefined }),
  );
});
