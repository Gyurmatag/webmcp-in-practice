import type { Metadata } from 'next';
import { Page, PageTitle } from '@/components/common';
import { listAudit } from '@/server/services/audit';
import { currentUser } from '@/server/session';

export const metadata: Metadata = { title: 'Audit log' };
export const dynamic = 'force-dynamic';

/** Every tool call the page saw (refused ones too) and every change the app made, newest first. */
export default async function AuditPage() {
  await currentUser();
  const entries = await listAudit({ limit: 200 });
  return (
    <Page>
      <PageTitle title="Audit log" subtitle="Your assistant’s tool calls and every change, newest first." />
      {entries.length === 0 ? (
        <p className="text-lg text-muted-foreground">Nothing yet. Tool calls and changes appear here as they happen.</p>
      ) : (
        <table className="w-full text-left text-base" data-testid="audit-table">
          <thead className="text-sm text-muted-foreground">
            <tr>
              <th className="pb-3 pr-6 font-semibold">Time (UTC)</th>
              <th className="pb-3 pr-6 font-semibold">Who</th>
              <th className="pb-3 pr-6 font-semibold">What</th>
              <th className="pb-3 pr-6 font-semibold">Outcome</th>
              <th className="pb-3 font-semibold">Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-foreground/[0.07]">
            {entries.map((e) => (
              <tr key={e.id} className="align-top" data-testid="audit-row" data-action={e.action} data-ok={e.ok}>
                <td className="py-3 pr-6 text-muted-foreground tabular">{e.at.slice(11, 19)}</td>
                <td className="py-3 pr-6">
                  <span className={e.source === 'tool' ? 'font-semibold text-blue' : 'font-semibold'}>{e.source === 'tool' ? 'Assistant' : e.actor}</span>
                  <span className="block text-sm text-muted-foreground">{e.source === 'tool' ? 'tool call' : 'change'}</span>
                </td>
                <td className="py-3 pr-6 font-mono text-sm">
                  {e.action}
                  {e.ref && <span className="block text-muted-foreground">{e.ref}</span>}
                </td>
                <td className={`py-3 pr-6 text-sm font-semibold ${e.ok ? 'text-green-dark' : 'text-red-dark'}`}>{e.ok ? 'done' : 'refused'}</td>
                <td className="max-w-[560px] py-3 text-sm break-words text-muted-foreground">{e.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Page>
  );
}
