import { monthLabel } from '@/domain/dates';
import { DownloadIcon } from 'lucide-react';
import { Main, PageHeader, Panel } from '@/components/common';
import { Button } from '@/components/ui/button';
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
        <div className="grid grid-cols-3 items-start gap-6">
          {groups.map(({ account, months }) => (
            <Panel key={account.id} title={account.name} aside={<span className="font-mono text-xs text-muted-foreground">{maskIban(account.iban)}</span>}>
              <ul className="-my-2 divide-y">
                {months.map((m) => (
                  <li key={m} className="flex items-center justify-between py-2.5" data-statement={`${account.id}:${m}`}>
                    <span className="text-base font-semibold">{monthLabel(m)}</span>
                    <Button variant="ghost" size="sm" asChild>
                      <a href={statementUrl(account.id, m)} download={statementFile(account, m)}>
                        <DownloadIcon data-icon="inline-start" /> Download PDF
                      </a>
                    </Button>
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
