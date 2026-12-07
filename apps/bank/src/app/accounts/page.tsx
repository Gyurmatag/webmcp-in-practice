import Link from 'next/link';
import { formatDate } from '@/domain/dates';
import { formatAmount } from '@/domain/money';
import { Amount, BigAmount, CategoryTag, Main, PageHeader, Panel, StatusPill, buttonClass } from '@/components/ui';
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
          <Link href="/transfers/new" className={buttonClass.primary}>
            New transfer
          </Link>
        }
      />
      <Main>
        <div className="grid grid-cols-4 gap-5">
          <section className="flex flex-col justify-between rounded-2xl bg-navy p-6 text-white">
            <div className="text-sm font-semibold text-white/60">Total balance</div>
            <div>
              <div data-testid="total-balance">
                <BigAmount value={summary.total_in_huf} currency="HUF" className="text-[30px]" />
              </div>
              <div className="mt-2 text-xs text-white/50">EUR at {summary.eur_huf_rate.toFixed(2)} HUF (demo rate)</div>
            </div>
          </section>
          {summary.accounts.map((a) => (
            <section key={a.id} className="rounded-2xl bg-panel p-6" data-testid="account-card">
              <div className="flex items-center justify-between">
                <h2 className="text-base">{a.name}</h2>
                <span className="rounded-full bg-white px-2 py-0.5 text-xs font-bold text-muted">{a.currency}</span>
              </div>
              <div className="mt-1 font-mono text-xs text-muted">{a.iban}</div>
              <BigAmount value={a.balance} currency={a.currency} className="mt-8 text-[30px]" />
            </section>
          ))}
        </div>

        <div className="mt-5 grid grid-cols-3 gap-5">
          <Panel
            title="Recent activity"
            className="col-span-2"
            aside={
              <Link href="/transactions" className="text-sm font-semibold text-muted hover:text-black">
                All transactions →
              </Link>
            }
          >
            <ul className="divide-y divide-line">
              {recent.rows.map((t) => (
                <li key={t.id} className="flex items-center gap-4 py-3">
                  <div className="w-24 shrink-0 text-sm text-muted">{formatDate(t.booked_on)}</div>
                  <div className="min-w-0 flex-1 truncate text-[15px] font-semibold" title={t.description}>
                    {t.description}
                  </div>
                  <CategoryTag category={t.category} />
                  <Amount value={t.amount_minor / 100} currency={t.currency} sign className="w-32 text-right text-[15px] font-bold" />
                </li>
              ))}
            </ul>
          </Panel>

          <div className="flex flex-col gap-5">
            <Panel
              title="Payees"
              aside={
                <Link href="/payees" className="text-sm font-semibold text-muted hover:text-black">
                  Manage →
                </Link>
              }
            >
              <ul className="space-y-2.5">
                {payees.map(payeeView).map((p) => (
                  <li key={p.id} className="flex items-center justify-between">
                    <div>
                      <div className="text-[15px] font-semibold">{p.name}</div>
                      <div className="font-mono text-xs text-muted">{p.iban}</div>
                    </div>
                    <Link href={`/transfers/new?to=${p.id}`} className="text-sm font-bold text-red hover:text-red-dark">
                      Pay
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
            {plans.length > 0 && (
              <Panel title="Prepared transfers">
                <ul className="space-y-3">
                  {plans.map((p) => (
                    <li key={p.plan_id}>
                      <Link href={p.review_url} className="flex items-center justify-between gap-3 hover:opacity-80">
                        <div className="min-w-0">
                          <div className="truncate text-[15px] font-semibold">
                            {p.to} · {formatAmount(p.amount, p.currency)}
                          </div>
                          <div className="text-xs text-muted">{p.created_by === 'agent' ? 'Prepared by your assistant' : 'Prepared by you'}</div>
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
