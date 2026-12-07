import Link from 'next/link';
import { categoryLabel } from '@/domain/categories';
import { Main, PageHeader, Panel } from '@/components/ui';
import { listPayees, payeeView } from '@/server/services/payees';
import { currentUser } from '@/server/session';

export const metadata = { title: 'Payees' };

export default async function PayeesPage() {
  const user = await currentUser();
  const payees = await listPayees(user.id);
  return (
    <>
      <PageHeader title="Payees" subtitle="Transfers can only go to saved payees. New payees are added by you, never by an assistant." />
      <Main>
        <Panel>
          <table className="w-full text-left">
            <thead className="text-xs tracking-wide text-muted uppercase">
              <tr>
                <th className="pb-3 font-semibold">Name</th>
                <th className="pb-3 font-semibold">IBAN</th>
                <th className="pb-3 font-semibold">Category</th>
                <th className="pb-3 font-semibold">Default reference</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {payees.map((p) => {
                const v = payeeView(p);
                return (
                  <tr key={p.id}>
                    <td className="py-3.5 text-[15px] font-semibold">{v.name}</td>
                    <td className="py-3.5 font-mono text-sm text-muted">{v.iban}</td>
                    <td className="py-3.5 text-sm">{categoryLabel(p.category)}</td>
                    <td className="py-3.5 text-sm text-muted">{v.default_reference ?? '—'}</td>
                    <td className="py-3.5 text-right">
                      <Link href={`/transfers/new?to=${p.id}`} className="text-sm font-bold text-red hover:text-red-dark">
                        Pay
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      </Main>
    </>
  );
}
