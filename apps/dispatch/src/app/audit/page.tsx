import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader, Panel } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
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
      <main className="grid grid-cols-[1fr_360px] items-start gap-6 px-8 pb-10">
        <Card className="gap-0 overflow-hidden py-0">
          <Table data-testid="audit-table">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Time (UTC)</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Job</TableHead>
                <TableHead>Outcome</TableHead>
                <TableHead>Detail</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((e) => (
                <TableRow key={e.id} className="align-top" data-testid="audit-row" data-action={e.action} data-ok={e.ok}>
                  <TableCell className="text-muted-foreground tabular">{e.at.slice(11, 19)}</TableCell>
                  <TableCell>
                    <Badge variant="secondary" className={e.source === 'tool' ? 'bg-blue/10 text-blue' : ''}>
                      {e.source === 'tool' ? 'tool call' : 'change'}
                    </Badge>
                    <div className="mt-1 text-xs text-muted-foreground">{e.actor}</div>
                  </TableCell>
                  <TableCell className="font-mono text-sm">{e.action}</TableCell>
                  <TableCell className="tabular">
                    {e.job_id && (
                      <Link href={`/jobs/${e.job_id.slice(2)}`} className="font-semibold hover:text-red-dark">
                        {e.job_id}
                      </Link>
                    )}
                  </TableCell>
                  <TableCell>
                    <span className={`text-xs font-bold ${e.ok ? 'text-green-dark' : 'text-red-dark'}`}>{e.ok ? 'ok' : 'refused'}</span>
                  </TableCell>
                  <TableCell className="max-w-[520px] break-words whitespace-normal text-muted-foreground">{e.detail}</TableCell>
                </TableRow>
              ))}
              {entries.length === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={6} className="py-12 text-center text-muted-foreground">
                    Nothing yet. Tool calls and changes appear here as they happen.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
        <Panel title="Customer notifications" aside={<Badge variant="secondary">outbox</Badge>}>
          {outbox.length === 0 ? (
            <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">None sent. Customers hear about a change only after the dispatcher applies it.</p>
          ) : (
            <ul className="-mx-2 divide-y text-sm" data-testid="outbox">
              {outbox.map((o) => (
                <li key={o.id} className="px-2 py-2.5">
                  <div className="text-2xs font-bold text-muted-foreground">
                    {o.customer} · {o.job_id}
                  </div>
                  <div className="mt-0.5">{o.message}</div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </main>
    </>
  );
}
