import Link from 'next/link';
import { formatDate } from '@/domain/dates';
import { formatAmount } from '@/domain/money';
import { Amount, BigAmount, CategoryTag, Main, PageHeader, Panel, StatusPill } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { accountsSummary } from '@/server/services/accounts';
import { listPayees, payeeView } from '@/server/services/payees';
import { queryTransactions } from '@/server/services/transactions';
import { recentPlans } from '@/server/services/transfers';
import { currentUser } from '@/server/session';
import { AccountsTools } from './AccountsTools';

export const metadata = { title: 'Overview' };

export default async function AccountsPage() {
  const user = await currentUser();
  const [summary, payees, recent, plans] = await Promise.all([
    accountsSummary(user.id),
    listPayees(user.id),
    queryTransactions(user.id, { period: 'all' }, 6),
    recentPlans(user.id, 3),
  ]);

  return (
    <>
      <AccountsTools />
      <PageHeader
        title="Overview"
        subtitle={`Balances as of ${formatDate(summary.as_of)}.`}
        actions={
          <Button size="lg" asChild>
            <Link href="/loans/apply">Apply for a loan</Link>
          </Button>
        }
      />
      <Main>
        {/* Four cards with one structure: what it is, the amount, one quiet line. */}
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4 xl:gap-6">
          <section className="flex flex-col rounded-2xl bg-navy p-6 text-white">
            <h2 className="text-base text-white">Total balance</h2>
            <div data-testid="total-balance" className="mt-6">
              <BigAmount value={summary.total_in_huf} currency="HUF" className="text-2xl xl:text-3xl" />
            </div>
            <div className="mt-2 text-sm text-white/60">EUR at {summary.eur_huf_rate.toFixed(2)} HUF (demo rate)</div>
          </section>
          {summary.accounts.map((a) => (
            <Card key={a.id} className="gap-0 px-6" data-testid="account-card">
              <h2 className="text-base">{a.name}</h2>
              <BigAmount value={a.balance} currency={a.currency} className="mt-6 text-2xl xl:text-3xl" />
              <div className="mt-2 text-sm text-muted-foreground tabular">{a.iban}</div>
            </Card>
          ))}
        </div>

        <div className="mt-6 grid items-start gap-6 xl:grid-cols-3">
          <Panel title="Recent activity" className="xl:col-span-2">
            <ul className="-my-3 divide-y">
              {recent.rows.map((t) => (
                <li key={t.id} className="flex items-baseline gap-4 py-3">
                  <div className="w-24 shrink-0 text-sm text-muted-foreground">{formatDate(t.booked_on)}</div>
                  <div className="min-w-0 flex-1 text-base font-semibold">{t.description}</div>
                  <CategoryTag category={t.category} />
                  <Amount value={t.amount_minor / 100} currency={t.currency} sign className="w-32 text-right text-base font-bold" />
                </li>
              ))}
            </ul>
          </Panel>

          <div className="flex flex-col gap-6">
            <Panel title="Payees">
              <ul className="space-y-3">
                {payees.map(payeeView).map((p) => (
                  <li key={p.id}>
                    <div className="text-base font-semibold">{p.name}</div>
                    <div className="text-sm text-muted-foreground tabular">{p.iban}</div>
                  </li>
                ))}
              </ul>
            </Panel>
            {plans.length > 0 && (
              <Panel title="Prepared transfers">
                <ul className="space-y-3">
                  {plans.map((p) => (
                    <li key={p.plan_id}>
                      <Link href={p.review_url} className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent">
                        <div className="min-w-0">
                          <div className="text-base font-semibold">
                            {p.to} · {formatAmount(p.amount, p.currency)}
                          </div>
                          <div className={p.created_by === 'agent' ? 'text-sm text-blue' : 'text-sm text-muted-foreground'}>
                            {p.created_by === 'agent' ? 'Prepared by your assistant' : 'Prepared by you'}
                          </div>
                        </div>
                        <StatusPill status={p.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </div>
        </div>
      </Main>
    </>
  );
}
