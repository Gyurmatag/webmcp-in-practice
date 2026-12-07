import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Panel, PriorityBadge, SkillTag, StatusPill } from '@/components/ui';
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
      <header className="flex items-end justify-between gap-6 px-8 pt-6 pb-4">
        <div>
          <Link href="/jobs" className="text-sm font-semibold text-muted hover:text-black">
            ← Jobs
          </Link>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="text-[30px] leading-tight">{job.title}</h1>
            <span className="text-[22px] font-bold text-muted tabular">{job.id}</span>
          </div>
          <div className="mt-1 flex items-center gap-2">
            <StatusPill status={job.status} />
            <PriorityBadge priority={job.priority} />
          </div>
        </div>
      </header>
      <main className="grid grid-cols-[1fr_400px] gap-5 px-8 pb-10">
        <div className="space-y-5">
          <Panel title="Details">
            <dl className="grid grid-cols-2 gap-x-8 gap-y-3 text-[15px]">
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
          <section className="rounded-2xl border border-line bg-white p-5" data-testid="customer-note">
            <div className="mb-2 flex items-center gap-2">
              <h2 className="text-[17px]">Customer note</h2>
              <span className="rounded-full bg-panel px-2 py-0.5 text-[11px] font-bold text-muted">Written by the customer · untrusted text</span>
            </div>
            <blockquote className="border-l-4 border-line pl-4 text-[16px] leading-relaxed">{job.note ? `“${job.note}”` : <span className="text-muted">No note.</span>}</blockquote>
          </section>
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
        <div className="space-y-5">
          <Panel title="Activity" aside={<Link href="/audit" className="text-xs font-semibold text-muted hover:text-black">Audit log →</Link>}>
            {audit.length === 0 && outbox.length === 0 ? (
              <p className="text-sm text-muted">Nothing yet.</p>
            ) : (
              <ul className="space-y-2.5 text-sm" data-testid="job-activity">
                {outbox.map((o) => (
                  <li key={`o${o.id}`} className="rounded-xl bg-white p-3">
                    <div className="text-[11px] font-bold text-green">Customer notified</div>
                    <div>{o.message}</div>
                  </li>
                ))}
                {audit.map((a) => (
                  <li key={a.id} className="rounded-xl bg-white p-3">
                    <div className="flex items-center gap-2 text-[11px] font-bold">
                      <span className={a.ok ? 'text-navy' : 'text-red-dark'}>{a.action}</span>
                      <span className="font-normal text-muted">{a.actor}</span>
                      <span className="ml-auto font-normal text-muted tabular">{a.at.slice(11, 19)}</span>
                    </div>
                    {a.detail && <div className="mt-0.5 text-[13px] break-words text-muted">{a.detail}</div>}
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
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd className="mt-0.5 font-semibold">{value}</dd>
    </div>
  );
}
