import { formatAmount } from '@/domain/money';
import { Main, PageHeader, Panel } from '@/components/common';
import { accountsSummary } from '@/server/services/accounts';
import { listPayees, payeeView } from '@/server/services/payees';
import { currentUser } from '@/server/session';
import { NewTransferForm } from './NewTransferForm';

export const metadata = { title: 'New transfer' };

export default async function NewTransferPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await currentUser();
  const sp = await searchParams;
  const [summary, payees] = await Promise.all([accountsSummary(user.id), listPayees(user.id)]);
  return (
    <>
      <PageHeader title="New transfer" subtitle="Step 1 of 2: enter the details. Step 2: review and confirm." />
      <Main>
        <div className="grid grid-cols-3 items-start gap-6">
          <Panel className="col-span-2">
            <NewTransferForm
              accounts={summary.accounts.map((a) => ({ id: a.id, name: a.name, currency: a.currency, balance: formatAmount(a.balance, a.currency) }))}
              payees={payees.map(payeeView)}
              initial={{ to: sp.to, amount: sp.amount, reference: sp.reference, from: sp.from }}
            />
          </Panel>
          <Panel title="How transfers work">
            <ol className="list-decimal space-y-3 pl-5 text-base text-muted-foreground">
              <li>You, or your assistant, prepare a transfer. Nothing moves yet.</li>
              <li>You review the exact values on the next screen.</li>
              <li>You confirm with the 6-digit code from your phone. Only then is the money sent.</li>
            </ol>
          </Panel>
        </div>
      </Main>
    </>
  );
}
