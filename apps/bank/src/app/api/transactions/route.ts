import { SearchTransactionsInput } from '@/domain/schemas';
import { handler, parseInput } from '@/server/http';
import { searchTransactions } from '@/server/services/transactions';
import { currentUser } from '@/server/session';

export const GET = handler(async (request) => {
  const user = await currentUser();
  const q = new URL(request.url).searchParams;
  const input = parseInput(SearchTransactionsInput, {
    query: q.get('query') ?? undefined,
    period: q.get('period') ?? undefined,
    type: q.get('type') ?? undefined,
    sort: q.get('sort') ?? undefined,
    page: q.get('page') ? Number(q.get('page')) : undefined,
  });
  return searchTransactions(user.id, input);
});
