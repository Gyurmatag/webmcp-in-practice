import Link from 'next/link';
import { Suspense } from 'react';
import { categoryLabel } from '@/domain/categories';
import { formatDate, monthLabel } from '@/domain/dates';
import { formatAmount } from '@/domain/money';
import { PeriodError } from '@/domain/period';
import { SearchTransactionsInput, SpendingSummaryInput } from '@/domain/schemas';
import { ArrowLeftIcon, ArrowRightIcon } from 'lucide-react';
import { Amount, CategoryTag, Main, Notice, PageHeader, Panel } from '@/components/common';
import { Button } from '@/components/ui/button';
import { spendingSummary } from '@/server/services/spending';
import { queryTransactions } from '@/server/services/transactions';
import { currentUser } from '@/server/session';
import { Filters } from './Filters';
import { TransactionsTools } from './TransactionsTools';

export const metadata = { title: 'Transactions' };
const PAGE_SIZE = 12;

type SearchParams = Promise<Record<string, string | undefined>>;
type Summary = { period: string; total_spent: { amount: number; currency: string }[]; by_category?: { category: string; amount: number; currency: string; count: number }[]; by_month?: { month: string; amount: number; currency: string }[] };

export default async function TransactionsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await currentUser();
  const sp = await searchParams;
  const parsed = SearchTransactionsInput.safeParse({ query: sp.query, period: sp.period, type: sp.type, sort: sp.sort, page: sp.page ? Number(sp.page) : undefined });
  const input = parsed.success ? parsed.data : {};

  let result: Awaited<ReturnType<typeof queryTransactions>> | null = null;
  let error: string | null = null;
  try {
    result = await queryTransactions(user.id, input, PAGE_SIZE);
  } catch (e) {
    if (!(e instanceof PeriodError)) throw e;
    error = e.message;
  }

  const insightsInput = SpendingSummaryInput.safeParse({ period: sp.ins ?? 'last month', category: sp.ins_cat });
  let insights: Summary | null = null;
  try {
    insights = (await spendingSummary(user.id, insightsInput.success ? insightsInput.data : { period: 'last month' })) as Summary;
  } catch {
    insights = (await spendingSummary(user.id, { period: 'last month' })) as Summary;
  }
  const trend = (await spendingSummary(user.id, { period: 'last 6 months', group_by: 'month' })) as Summary;
  const months = (trend.by_month ?? []).filter((m) => m.currency === 'HUF');
  const maxMonth = Math.max(1, ...months.map((m) => m.amount));
  const cats = (insights.by_category ?? []).filter((c) => c.currency === 'HUF');
  const maxCat = Math.max(1, ...cats.map((c) => c.amount));

  const pageLink = (page: number) => {
    const next = new URLSearchParams(Object.entries(sp).filter(([, v]) => v !== undefined) as [string, string][]);
    next.set('page', String(page));
    return `/transactions?${next.toString()}`;
  };

  return (
    <>
      <Suspense>
        <TransactionsTools />
      </Suspense>
      <PageHeader title="Transactions" subtitle="Search every card payment, transfer and income across your accounts." />
      <Main>
        <div className="grid grid-cols-3 items-start gap-6">
          <Panel className="col-span-2">
            <Suspense>
              <Filters />
            </Suspense>
            {error ? (
              <Notice className="mt-6">Period: {error}</Notice>
            ) : (
              result && (
                <>
                  <div className="mt-5 mb-1 text-sm text-muted-foreground" data-testid="result-summary">
                    {result.total} transactions · {result.period.label.replace('2000-01-01', 'start')}
                    {input.query ? ` · “${input.query}”` : ''}
                  </div>
                  <ul className="divide-y" data-testid="transaction-list">
                    {result.rows.map((t) => (
                      <li key={t.id} className="flex items-center gap-4 py-3">
                        <div className="w-24 shrink-0 text-sm text-muted-foreground">{formatDate(t.booked_on)}</div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-base font-semibold" title={t.description}>
                            {t.description}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">
                            {t.card_last4 ? `Card •• ${t.card_last4}` : t.reference ?? t.kind.replace('_', ' ')}
                            {t.account_id !== 'acc_main' ? ` · ${t.account_name}` : ''}
                          </div>
                        </div>
                        <CategoryTag category={t.category} />
                        <Amount value={t.amount_minor / 100} currency={t.currency} sign className="w-32 text-right text-base font-bold" />
                      </li>
                    ))}
                  </ul>
                  {result.pages > 1 && (
                    <div className="mt-4 flex items-center justify-between border-t pt-4 text-sm">
                      <span className="text-muted-foreground">
                        Page {result.page} of {result.pages}
                      </span>
                      <div className="flex gap-2">
                        {result.page > 1 && (
                          <Button variant="outline" size="sm" asChild>
                            <Link href={pageLink(result.page - 1)} scroll={false}>
                              <ArrowLeftIcon data-icon="inline-start" /> Newer
                            </Link>
                          </Button>
                        )}
                        {result.page < result.pages && (
                          <Button variant="outline" size="sm" asChild>
                            <Link href={pageLink(result.page + 1)} scroll={false}>
                              Older <ArrowRightIcon data-icon="inline-end" />
                            </Link>
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )
            )}
          </Panel>

          <div className="flex flex-col gap-6">
            <Panel title="Spending insights">
              <div className="text-sm text-muted-foreground" data-testid="insights-period">
                {insights.period}
                {sp.ins_cat ? ` · ${categoryLabel(sp.ins_cat)}` : ''}
              </div>
              <div className="tabular mt-1 font-heading text-3xl font-bold">
                {insights.total_spent.map((t) => formatAmount(t.amount, t.currency)).join(' + ') || '0 HUF'}
              </div>
              <ul className="mt-4 space-y-2.5">
                {cats.slice(0, 7).map((c) => (
                  <li key={c.category}>
                    <div className="flex justify-between text-sm">
                      <span className="font-semibold">{categoryLabel(c.category)}</span>
                      <span className="tabular text-muted-foreground">{formatAmount(c.amount, c.currency)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-muted">
                      <div className="h-1.5 rounded-full bg-navy" style={{ width: `${(c.amount / maxCat) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
            <Panel title="By month">
              <div className="flex h-36 items-end gap-3">
                {months.map((m) => (
                  <div key={m.month} className="flex flex-1 flex-col items-center gap-2">
                    <div className="w-full rounded-t-md bg-navy/85 transition-colors hover:bg-navy" style={{ height: `${(m.amount / maxMonth) * 110}px` }} title={formatAmount(m.amount, 'HUF')} />
                    <div className="text-xs text-muted-foreground">{monthLabel(m.month).slice(0, 3)}</div>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        </div>
      </Main>
    </>
  );
}
