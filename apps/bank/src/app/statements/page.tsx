import { monthLabel } from '@/domain/dates';
import { Main, PageHeader, Panel } from '@/components/ui';
import { listStatements, statementFile, statementUrl } from '@/server/services/statements';
import { currentUser } from '@/server/session';
import { maskIban } from '@/domain/money';
import { StatementsTools } from './StatementsTools';

export const metadata = { title: 'Statements' };

export default async function StatementsPage() {
  const user = await currentUser();
  const groups = await listStatements(user.id);
  return (
    <>
      <StatementsTools />
      <PageHeader title="Statements" subtitle="Monthly PDF statements, issued after each month ends." />
      <Main>
        <div className="grid grid-cols-3 gap-5">
          {groups.map(({ account, months }) => (
            <Panel key={account.id} title={account.name} aside={<span className="font-mono text-xs text-muted">{maskIban(account.iban)}</span>}>
              <ul className="divide-y divide-line">
                {months.map((m) => (
                  <li key={m} className="flex items-center justify-between py-2.5" data-statement={`${account.id}:${m}`}>
                    <span className="text-[15px] font-semibold">{monthLabel(m)}</span>
                    <a href={statementUrl(account.id, m)} download={statementFile(account, m)} className="text-sm font-bold text-red hover:text-red-dark">
                      Download PDF
                    </a>
                  </li>
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      </Main>
    </>
  );
}
