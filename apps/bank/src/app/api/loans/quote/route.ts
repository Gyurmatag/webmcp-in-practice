import { QuoteInput } from '@/domain/schemas';
import { handler, parseInput } from '@/server/http';
import { calculateInstallment } from '@/server/services/loans';
import { currentUser } from '@/server/session';

/** Read-only: installment, APR and total cost. calculate_installment and the page's calculator. */
export const GET = handler(async (request) => {
  const user = await currentUser();
  const q = new URL(request.url).searchParams;
  return calculateInstallment(user.id, parseInput(QuoteInput, { amount: q.get('amount') ?? undefined, term_months: q.get('term_months') ?? undefined, product: q.get('product') ?? undefined }));
});
