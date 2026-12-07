import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader, Panel } from '@/components/ui';
import { listAudit, listOutbox } from '@/server/services/audit';
import { currentUser } from '@/server/session';

export const metadata: Metadata = { title: 'Audit log' };
export const dynamic = 'force-dynamic';

/** Every tool call the page saw (refused ones too) and every change the app made, newest first. */
export default async function AuditPage() {
  await currentUser();
  const [entries, outbox] = await Promise.all([listAudit({ limit: 200 }), listOutbox({ limit: 50 })]);
  return (
    <>
      <PageHeader title="Audit log" subtitle="WebMCP tool calls, browser tool events and every change, newest first." />
      <main className="grid grid-cols-[1fr_360px] gap-5 px-8 pb-10">
        <div className="overflow-hidden rounded-2xl border border-line bg-white">
          <table className="w-full text-sm" data-testid="audit-table">
            <thead className="bg-panel text-left text-xs font-semibold text-muted">
              <tr>
                <th className="px-4 py-2.5 whitespace-nowrap">Time (UTC)</th>
                <th className="px-4 py-2.5">Source</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Job</th>
                <th className="px-4 py-2.5">Outcome</th>
                <th className="px-4 py-2.5">Detail</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-t border-line align-top" data-testid="audit-row" data-action={e.action} data-ok={e.ok}>
                  <td className="px-4 py-2.5 whitespace-nowrap text-muted tabular">{e.at.slice(11, 19)}</td>
                  <td className="px-4 py-2.5">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${e.source === 'tool' ? 'bg-blue/10 text-blue' : 'bg-panel text-black'}`}>
                      {e.source === 'tool' ? 'tool call' : 'change'}
                    </span>
                    <div className="mt-1 text-xs text-muted">{e.actor}</div>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[13px] whitespace-nowrap">{e.action}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap tabular">
                    {e.job_id && (
                      <Link href={`/jobs/${e.job_id.slice(2)}`} className="font-semibold hover:text-red">
                        {e.job_id}
                      </Link>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={`text-xs font-bold ${e.ok ? 'text-green' : 'text-red-dark'}`}>{e.ok ? 'ok' : 'refused'}</span>
                  </td>
                  <td className="max-w-[520px] px-4 py-2.5 break-words text-muted">{e.detail}</td>
                </tr>
              ))}
              {entries.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    Nothing yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Panel title="Customer notifications (outbox)">
          {outbox.length === 0 ? (
            <p className="text-sm text-muted">None sent. Customers hear about a change only after the dispatcher applies it.</p>
          ) : (
            <ul className="space-y-2 text-sm" data-testid="outbox">
              {outbox.map((o) => (
                <li key={o.id} className="rounded-xl bg-white p-3">
                  <div className="text-[11px] font-bold text-muted">
                    {o.customer} · {o.job_id}
                  </div>
                  {o.message}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </main>
    </>
  );
}
