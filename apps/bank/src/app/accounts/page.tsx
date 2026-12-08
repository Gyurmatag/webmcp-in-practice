import Link from 'next/link';
import { formatDate } from '@/domain/dates';
import { formatAmount } from '@/domain/money';
import { ArrowRightIcon, BotIcon } from 'lucide-react';
import { Amount, BigAmount, CategoryTag, Main, PageHeader, Panel, StatusPill } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { accountsSummary } from '@/server/services/accounts';
import { listPayees, payeeView } from '@/server/services/payees';
import { queryTransactions } from '@/server/services/transactions';
import { recentPlans } from '@/server/services/transfers';
import { currentUser } from '@/server/session';
import { AccountsTools } from './AccountsTools';

export const metadata = { title: 'Accounts' };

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
        title="Accounts"
        subtitle={`Balances as of ${formatDate(summary.as_of)}.`}
        actions={
          <Button size="lg" asChild>
            <Link href="/transfers/new">New transfer</Link>
          </Button>
        }
      />
      <Main>
        <div className="grid grid-cols-4 gap-6">
          <section className="flex flex-col justify-between rounded-2xl bg-navy p-6 text-white shadow-md">
            <div className="text-sm font-semibold text-white/60">Total balance</div>
            <div>
              <div data-testid="total-balance">
                <BigAmount value={summary.total_in_huf} currency="HUF" className="text-3xl" />
              </div>
              <div className="mt-2 text-xs text-white/50">EUR at {summary.eur_huf_rate.toFixed(2)} HUF (demo rate)</div>
            </div>
          </section>
          {summary.accounts.map((a) => (
            <Card key={a.id} className="justify-between px-6" data-testid="account-card">
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="text-base">{a.name}</h2>
                  <Badge variant="outline" className="text-muted-foreground">
                    {a.currency}
                  </Badge>
                </div>
                <div className="mt-1 font-mono text-xs text-muted-foreground">{a.iban}</div>
              </div>
              <BigAmount value={a.balance} currency={a.currency} className="mt-6 text-3xl" />
            </Card>
          ))}
        </div>

        <div className="mt-6 grid grid-cols-3 items-start gap-6">
          <Panel
            title="Recent activity"
            className="col-span-2"
            aside={
              <Link href="/transactions" className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground">
                All transactions <ArrowRightIcon className="size-3.5" aria-hidden />
              </Link>
            }
          >
            <ul className="-my-3 divide-y">
              {recent.rows.map((t) => (
                <li key={t.id} className="flex items-center gap-4 py-3">
                  <div className="w-24 shrink-0 text-sm text-muted-foreground">{formatDate(t.booked_on)}</div>
                  <div className="min-w-0 flex-1 truncate text-base font-semibold" title={t.description}>
                    {t.description}
                  </div>
                  <CategoryTag category={t.category} />
                  <Amount value={t.amount_minor / 100} currency={t.currency} sign className="w-32 text-right text-base font-bold" />
                </li>
              ))}
            </ul>
          </Panel>

          <div className="flex flex-col gap-6">
            <Panel
              title="Payees"
              aside={
                <Link href="/payees" className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground">
                  Manage <ArrowRightIcon className="size-3.5" aria-hidden />
                </Link>
              }
            >
              <ul className="space-y-3">
                {payees.map(payeeView).map((p) => (
                  <li key={p.id} className="flex items-center justify-between">
                    <div>
                      <div className="text-base font-semibold">{p.name}</div>
                      <div className="font-mono text-xs text-muted-foreground">{p.iban}</div>
                    </div>
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/transfers/new?to=${p.id}`}>Pay</Link>
                    </Button>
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
                          <div className="truncate text-base font-semibold">
                            {p.to} · {formatAmount(p.amount, p.currency)}
                          </div>
                          <div className="flex items-center gap-1 text-xs text-muted-foreground">
                            {p.created_by === 'agent' && <BotIcon className="size-3 text-blue" aria-hidden />}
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
