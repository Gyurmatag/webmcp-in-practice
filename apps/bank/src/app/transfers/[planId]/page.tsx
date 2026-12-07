import { notFound } from 'next/navigation';
import { formatAmount } from '@/domain/money';
import { Main, PageHeader, Panel, StatusPill } from '@/components/ui';
import { ServiceError } from '@/server/errors';
import { getTransfer } from '@/server/services/transfers';
import { currentUser } from '@/server/session';
import { TransferActions } from './TransferActions';
import { TransferTools } from './TransferTools';

export const metadata = { title: 'Review transfer' };

export default async function TransferReviewPage({ params }: { params: Promise<{ planId: string }> }) {
  const user = await currentUser();
  const { planId } = await params;
  let plan;
  try {
    plan = await getTransfer(user.id, planId);
  } catch (e) {
    if (e instanceof ServiceError && e.status === 404) notFound();
    throw e;
  }
  const amount = formatAmount(plan.amount, plan.currency);
  const summary = `${amount} to ${plan.to}`;
  const edit = new URLSearchParams({ to: plan.to, amount: String(plan.amount), reference: plan.reference });
  const pending = plan.status === 'awaiting_confirmation';

  return (
    <>
      <TransferTools />
      <PageHeader title={pending ? 'Review transfer' : 'Transfer'} subtitle={pending ? 'Step 2 of 2: check every value, then confirm with your code.' : undefined} />
      <Main>
        <div className="grid grid-cols-3 gap-5">
          <Panel className="col-span-2">
            {plan.created_by === 'agent' && pending && (
              <div className="mb-6 flex items-start gap-3 rounded-xl border border-blue/25 bg-blue/5 px-4 py-3" data-testid="agent-banner">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue" />
                <div className="text-sm">
                  <span className="font-bold">Prepared by your assistant.</span> Nothing has been sent. Check the values below before you confirm.
                </div>
              </div>
            )}
            <div className="flex items-start justify-between">
              <div>
                <div className="text-sm font-semibold text-muted">Amount</div>
                <div className="tabular font-heading text-[44px] leading-tight font-bold" data-testid="review-amount">
                  {amount}
                </div>
              </div>
              <StatusPill status={plan.status} />
            </div>
            <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-5 border-t border-line pt-6">
              <div>
                <dt className="text-sm text-muted">From</dt>
                <dd className="text-[17px] font-semibold" data-testid="review-from">
                  {plan.from}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted">To</dt>
                <dd className="text-[17px] font-semibold" data-testid="review-to">
                  {plan.to} <span className="font-mono text-sm font-normal text-muted">{plan.to_iban}</span>
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Reference</dt>
                <dd className="text-[17px] font-semibold" data-testid="review-reference">
                  {plan.reference || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Plan</dt>
                <dd className="font-mono text-sm">
                  {plan.plan_id} · <span title="Hash of the exact values you sign">#{plan.hash.slice(0, 12)}</span>
                </dd>
              </div>
            </dl>
            <div className="mt-8 border-t border-line pt-6">
              {pending ? (
                <TransferActions planId={plan.plan_id} summary={summary} editHref={`/transfers/new?${edit.toString()}`} />
              ) : (
                <p className="text-[15px] text-muted">
                  {plan.status === 'completed' ? `Sent on ${plan.decided_at?.slice(0, 10)}.` : 'This transfer was cancelled. Nothing was sent.'}
                </p>
              )}
            </div>
          </Panel>
          <Panel title="Why the extra step?">
            <p className="text-[15px] text-muted">
              Assistants can prepare transfers, but only you can send them. Your code signs these exact values. If anything changes, a new plan is
              created and you confirm again.
            </p>
          </Panel>
        </div>
      </Main>
    </>
  );
}
