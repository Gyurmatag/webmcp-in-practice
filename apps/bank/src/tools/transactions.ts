import { defineTool } from '@webmcp-in-practice/webmcp-kit';
import { SearchTransactionsInput, SpendingSummaryInput } from '@/domain/schemas';
import { spending, tx } from '@/lib/api';

type Params = Record<string, string | number | undefined>;

/** /transactions: search and spending insights. The screen follows what the agent asked for. */
export function transactionsTools(ui: { showSearch(params: Params): void; showInsights(params: Params): void }) {
  const searchTransactions = defineTool({
    name: 'search_transactions',
    description:
      "Search the user's past transactions and spending. Use for questions about payments, merchants, transfers or income in a period, e.g. the largest card payment last month.",
    input: SearchTransactionsInput,
    annotations: { readOnlyHint: true, untrustedContentHint: true }, // merchant names are third-party text
    async execute({ query, period, type, sort, page }, { signal }) {
      ui.showSearch({ query, period, type, sort, page });
      return JSON.stringify(await tx.search({ query, period, type, sort, page, signal }));
    },
  });

  const getSpendingSummary = defineTool({
    name: 'get_spending_summary',
    description:
      'Total spending for a period, by category or by month. Use for "how much did I spend on X" questions. Excludes income and moves to own savings.',
    input: SpendingSummaryInput,
    annotations: { readOnlyHint: true },
    async execute({ period, group_by, category }, { signal }) {
      ui.showInsights({ ins: period, ins_cat: category });
      return spending.summary({ period, group_by, category, signal });
    },
  });

  return [searchTransactions, getSpendingSummary];
}
