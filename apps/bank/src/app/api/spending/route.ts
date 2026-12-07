import { SpendingSummaryInput } from '@/domain/schemas';
import { handler, parseInput } from '@/server/http';
import { spendingSummary } from '@/server/services/spending';
import { currentUser } from '@/server/session';

export const GET = handler(async (request) => {
  const user = await currentUser();
  const q = new URL(request.url).searchParams;
  const input = parseInput(SpendingSummaryInput, {
    period: q.get('period') ?? undefined,
    group_by: q.get('group_by') ?? undefined,
    category: q.get('category') ?? undefined,
  });
  return spendingSummary(user.id, input);
});
