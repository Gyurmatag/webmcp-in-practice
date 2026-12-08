import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeftIcon, ArrowRightIcon, MessageSquareQuoteIcon } from 'lucide-react';
import { Panel, PriorityBadge, SkillTag, StatusPill } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { formatDayLong, jobNumber, normalizeJobId, technicianLabel, timeRange } from '@/domain/calendar';
import type { Job } from '@/domain/types';
import { getDb } from '@/server/db';
import { listAudit, listOutbox } from '@/server/services/audit';
import { listOpenProposals } from '@/server/services/proposals';
import { currentUser } from '@/server/session';
import { JobActions } from './JobActions';
import { JobTools } from './JobTools';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = normalizeJobId(decodeURIComponent((await params).id));
  return { title: id ?? 'Job' };
}

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  await currentUser();
  const raw = decodeURIComponent((await params).id);
  const id = normalizeJobId(raw);
  if (!id) notFound();
  if (raw !== jobNumber(id)) redirect(`/jobs/${jobNumber(id)}`); // canonical URL: /jobs/1042
  const job = await getDb().first<Job>('SELECT * FROM jobs WHERE id = ?', id);
  if (!job) notFound();
  const [proposal, audit, outbox] = await Promise.all([
    listOpenProposals().then((all) => all.find((p) => p.job === id) ?? null),
    listAudit({ job: id, limit: 20 }),
    listOutbox({ job: id, limit: 10 }),
  ]);
  const booked =
    job.status !== 'cancelled' && job.technician_id && job.date && job.start_hour !== null
      ? `${technicianLabel(job.technician_id)} · ${formatDayLong(job.date)} · ${timeRange(job.start_hour, job.start_hour + job.hours)}`
      : null;

  return (
    <>
      <header className="flex items-end justify-between gap-6 px-8 pt-6 pb-6">
        <div>
          <Link href="/jobs" className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground">
            <ArrowLeftIcon className="size-3.5" aria-hidden /> Jobs
          </Link>
          <div className="mt-2 flex items-baseline gap-3">
            <h1 className="text-3xl">{job.title}</h1>
            <span className="font-heading text-2xl font-bold text-muted-foreground tabular">{job.id}</span>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <StatusPill status={job.status} />
            <PriorityBadge priority={job.priority} />
          </div>
        </div>
      </header>
      <main className="grid grid-cols-[1fr_400px] items-start gap-6 px-8 pb-10">
        <div className="space-y-6">
          <Panel title="Details">
            <dl className="grid grid-cols-2 gap-x-8 gap-y-4 text-base">
              <Row label="Customer" value={job.customer} />
              <Row label="Skill" value={<SkillTag skill={job.skill} />} />
              <Row label="Length" value={`${job.hours} h`} />
              <Row label="Region" value={job.region} />
              <Row label="Due" value={formatDayLong(job.due_date)} />
              <Row label="Booked" value={booked ?? (job.status === 'cancelled' ? '—' : 'Not yet')} />
              {job.cancel_reason && <Row label="Cancelled because" value={job.cancel_reason} />}
              {proposal && <Row label="Open proposal" value={<span className="font-semibold text-red-dark">{`${proposal.proposal}: ${proposal.change}`}</span>} />}
            </dl>
          </Panel>
          <Panel
            data-testid="customer-note"
            title={
              <span className="flex items-center gap-2">
                <MessageSquareQuoteIcon className="size-4 text-muted-foreground" aria-hidden /> Customer note
              </span>
            }
            aside={<Badge variant="secondary">Written by the customer · untrusted text</Badge>}
          >
            <blockquote className="border-l-[3px] border-foreground/12 pl-4 text-base leading-relaxed">{job.note ? `“${job.note}”` : <span className="text-muted-foreground">No note.</span>}</blockquote>
          </Panel>
          <JobActions
            job={{
              id: job.id,
              title: job.title,
              customer: job.customer,
              status: job.status,
              slot: booked ?? 'not booked yet',
            }}
          />
        </div>
        <div className="space-y-6">
          <Panel
            title="Activity"
            aside={
              <Link href="/audit" className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
                Audit log <ArrowRightIcon className="size-3" aria-hidden />
              </Link>
            }
          >
            {audit.length === 0 && outbox.length === 0 ? (
              <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">Nothing yet. Tool calls and changes for this job show up here.</p>
            ) : (
              <ul className="-mx-2 divide-y text-sm" data-testid="job-activity">
                {outbox.map((o) => (
                  <li key={`o${o.id}`} className="px-2 py-2.5">
                    <div className="text-2xs font-bold text-green-dark">Customer notified</div>
                    <div className="mt-0.5">{o.message}</div>
                  </li>
                ))}
                {audit.map((a) => (
                  <li key={a.id} className="px-2 py-2.5">
                    <div className="flex items-center gap-2 text-2xs font-bold">
                      <span className={a.ok ? 'text-navy' : 'text-red-dark'}>{a.action}</span>
                      <span className="font-normal text-muted-foreground">{a.actor}</span>
                      <span className="ml-auto font-normal text-muted-foreground tabular">{a.at.slice(11, 19)}</span>
                    </div>
                    {a.detail && <div className="mt-0.5 text-sm break-words text-muted-foreground">{a.detail}</div>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </main>
      <JobTools job={{ id: job.id, title: job.title, customer: job.customer, slot: booked ?? 'not booked yet' }} />
    </>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-semibold">{value}</dd>
    </div>
  );
}
