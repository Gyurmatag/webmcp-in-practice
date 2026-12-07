'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useRole } from '@/components/RoleContext';
import { useToast } from '@/components/Toasts';
import { PriorityBadge, SKILL_COLOR, buttonClass } from '@/components/ui';
import { DAY_END, DAY_START, TODAY, formatDay, hhmm, jobNumber, timeRange, type ISODate } from '@/domain/calendar';
import type { Absence, FreeSlots, Job, Proposal, Technician } from '@/domain/types';
import { proposals as proposalsApi } from '@/lib/api';
import { on } from '@/lib/events';
import { ScheduleDialog } from './ScheduleDialog';

export interface BoardData {
  week: 'this' | 'next';
  days: ISODate[];
  technicians: Technician[];
  jobs: Job[];
  backlog: Job[];
  absences: Absence[];
  proposals: Proposal[];
}

const HOURS = DAY_END - DAY_START;
const left = (hour: number) => `calc(${((hour - DAY_START) / HOURS) * 100}% + 1px)`;
const width = (hours: number) => `calc(${(hours / HOURS) * 100}% - 2px)`;
const toHour = (hhmmText: string) => Number(hhmmText.slice(0, 2));

type Drag = { job: Job; from: 'backlog' | 'board' | 'proposal' };
type Preview = { technician: string; date: ISODate; start: number; hours: number; ok: boolean };

export function Board({ data }: { data: BoardData }) {
  const role = useRole();
  const canEdit = role === 'dispatcher';
  const router = useRouter();
  const toast = useToast();
  const [slots, setSlots] = useState<(FreeSlots & { searchedAt: number }) | null>(null);
  const [searching, setSearching] = useState(false);
  const [dialogJob, setDialogJob] = useState<Job | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  // find_free_slots (tool or UI) lights up the matching windows
  useEffect(() => {
    const a = on('slots-searching', () => setSearching(true));
    const b = on('slots', (result) => {
      setSearching(false);
      setSlots(result);
      if (result?.slots.length && !result.slots.some((s) => data.days.includes(s.date))) {
        router.push(`/board?week=${data.week === 'this' ? 'next' : 'this'}`); // the slots are in the other week
      }
    });
    return () => {
      a();
      b();
    };
  }, [data.days, data.week, router]);

  const jobsById = useMemo(() => new Map([...data.jobs, ...data.backlog].map((j) => [j.id, j])), [data.jobs, data.backlog]);
  const proposalByJob = useMemo(() => new Map(data.proposals.map((p) => [p.job, p])), [data.proposals]);
  const qualifiedCount = (job: Job) => data.technicians.filter((t) => t.skills.includes(job.skill)).length;

  async function propose(job: Job, technician: string, date: ISODate, start: number) {
    setPending(job.id);
    try {
      const result = await proposalsApi.create({
        kind: job.status === 'scheduled' ? 'reschedule' : 'assign',
        job: job.id,
        technician,
        when: `${date} ${hhmm(start)}`,
      });
      toast({ tone: 'success', title: `Proposal ${result.proposal} is on the board`, body: `${result.change}. Apply it to book.` });
    } catch (error) {
      toast({ tone: 'error', title: 'Not possible', body: error instanceof Error ? error.message : String(error), ttl: 8000 });
    } finally {
      setPending(null);
    }
  }

  async function decide(p: Proposal, action: 'apply' | 'reject') {
    setPending(p.proposal);
    try {
      if (action === 'apply') {
        const result = await proposalsApi.apply(p.proposal, p.hash);
        toast({ tone: 'success', title: `Applied ${p.proposal}`, body: `Customer notified. ${result.notified}` });
      } else {
        await proposalsApi.reject(p.proposal);
        toast({ tone: 'info', title: `Rejected ${p.proposal}`, body: p.change });
      }
    } catch (error) {
      toast({ tone: 'error', title: `Could not ${action} ${p.proposal}`, body: error instanceof Error ? error.message : String(error), ttl: 8000 });
    } finally {
      setPending(null);
    }
  }

  function onDragOver(e: React.DragEvent<HTMLDivElement>, technician: Technician, date: ISODate) {
    if (!drag || !canEdit || date < TODAY) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const hourAtCursor = DAY_START + Math.floor(((e.clientX - rect.left) / rect.width) * HOURS);
    const start = Math.min(Math.max(hourAtCursor, DAY_START), DAY_END - drag.job.hours);
    const ok = technician.skills.includes(drag.job.skill) && !data.absences.some((a) => a.technician_id === technician.id && a.date === date);
    if (preview?.technician !== technician.id || preview.date !== date || preview.start !== start)
      setPreview({ technician: technician.id, date, start, hours: drag.job.hours, ok });
  }

  function onDrop(e: React.DragEvent<HTMLDivElement>, technician: Technician, date: ISODate) {
    e.preventDefault();
    const target = preview;
    const dragged = drag;
    setPreview(null);
    setDrag(null);
    if (!dragged || !target || target.technician !== technician.id || target.date !== date) return;
    void propose(dragged.job, technician.id, date, target.start);
  }

  const dragProps = (job: Job, from: Drag['from']) =>
    canEdit
      ? {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', job.id);
            setDrag({ job, from });
          },
          onDragEnd: () => {
            setDrag(null);
            setPreview(null);
          },
        }
      : {};

  return (
    <div className="flex gap-5 px-6 pb-8">
      {/* The grid: technicians × days, 08:00–18:00 */}
      <div className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-line bg-white" data-testid="board-grid">
        <div className="grid border-b border-line" style={{ gridTemplateColumns: '148px repeat(5, minmax(0, 1fr))' }}>
          <div className="px-3 py-2 text-xs font-semibold text-muted">Technician</div>
          {data.days.map((date) => (
            <div key={date} className={`border-l border-line px-2 pt-2 pb-1 ${date < TODAY ? 'bg-canvas' : ''}`}>
              <div className="flex items-center gap-2 text-sm font-bold">
                {formatDay(date)}
                {date === TODAY && <span className="rounded-full bg-red px-1.5 py-px text-[10px] font-bold text-white">Today</span>}
              </div>
              <div className="relative mt-0.5 h-3 text-[9px] text-muted tabular">
                {[8, 10, 12, 14, 16].map((h) => (
                  <span key={h} className="absolute" style={{ left: `${((h - DAY_START) / HOURS) * 100}%` }}>
                    {h}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>

        {data.technicians.map((tech) => (
          <div
            key={tech.id}
            className="grid border-b border-line last:border-b-0"
            style={{ gridTemplateColumns: '148px repeat(5, minmax(0, 1fr))' }}
            data-testid={`row-${tech.id}`}
          >
            <div className="flex flex-col justify-center px-3 py-1.5">
              <div className="text-sm font-bold">{tech.label}</div>
              <div className="flex items-center gap-1.5 text-[11px] text-muted">
                {tech.region}
                {tech.skills.map((s) => (
                  <span key={s} className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: SKILL_COLOR[s] }} />
                    {s}
                  </span>
                ))}
              </div>
            </div>
            {data.days.map((date) => {
              const absence = data.absences.find((a) => a.technician_id === tech.id && a.date === date);
              const cellJobs = data.jobs.filter((j) => j.technician_id === tech.id && j.date === date);
              const cellProposals = data.proposals.filter((p) => p.technician === tech.id && p.date === date);
              const cellSlots = slots?.slots.filter((s) => s.technician === tech.id && s.date === date) ?? [];
              const past = date < TODAY;
              return (
                <div
                  key={date}
                  className={`hour-grid relative h-[64px] border-l border-line ${past ? 'bg-canvas' : ''}`}
                  data-testid="cell"
                  data-technician={tech.id}
                  data-date={date}
                  onDragOver={(e) => onDragOver(e, tech, date)}
                  onDragLeave={() => setPreview((p) => (p?.technician === tech.id && p.date === date ? null : p))}
                  onDrop={(e) => onDrop(e, tech, date)}
                >
                  {absence && (
                    <div className="absent-hatch absolute inset-0 z-[1] flex items-center justify-center" data-testid="absent">
                      <span className="rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-bold text-muted">Absent · {absence.reason}</span>
                    </div>
                  )}
                  {cellSlots.map((s) => (
                    <div
                      key={`${s.from}`}
                      className="slot-in absolute top-1 bottom-1 z-[2] flex items-end rounded-md border-2 border-green bg-green/15 px-1"
                      style={{ left: left(toHour(s.from)), width: width(toHour(s.to) - toHour(s.from)) }}
                      data-testid="free-slot"
                      title={`${s.name}: free ${s.from}–${s.to}`}
                    >
                      <span className="truncate text-[10px] font-bold text-green">free {toHour(s.from)}–{toHour(s.to)}</span>
                    </div>
                  ))}
                  {cellJobs.map((job) => {
                    const moving = proposalByJob.get(job.id);
                    const done = job.status === 'done';
                    const conflict = !!absence && !done;
                    return (
                      <button
                        key={job.id}
                        type="button"
                        {...(done ? {} : dragProps(job, 'board'))}
                        onClick={() => setDialogJob(job)}
                        className={`absolute top-1.5 bottom-1.5 z-[3] overflow-hidden rounded-md border text-left transition-opacity ${
                          done ? 'border-black/10 bg-black/[0.04] text-muted' : 'border-black/10 bg-white hover:border-black/40'
                        } ${moving ? 'opacity-40' : ''} ${conflict ? 'ring-2 ring-red' : ''}`}
                        style={{
                          left: left(job.start_hour!),
                          width: width(job.hours),
                          borderLeft: `3px solid ${done ? 'rgb(0 0 0 / 0.2)' : SKILL_COLOR[job.skill]}`,
                        }}
                        title={`${job.id} · ${job.title} · ${timeRange(job.start_hour!, job.start_hour! + job.hours)} · ${job.customer}`}
                        data-testid="job-block"
                        data-job={job.id}
                      >
                        <span className="block overflow-hidden whitespace-nowrap px-[3px] pt-0.5 text-[11px] leading-tight font-bold tracking-tight tabular">
                          {jobNumber(job.id)}
                          {job.priority === 'urgent' && !done && <span className="ml-0.5 inline-block h-1.5 w-1.5 rounded-full bg-red align-middle" />}
                        </span>
                        {job.hours >= 3 && <span className="block truncate px-1 text-[10px] leading-tight text-muted">{job.title}</span>}
                      </button>
                    );
                  })}
                  {cellProposals.map((p) => (
                    <div
                      key={p.proposal}
                      className="ghost-in absolute top-1 bottom-1 z-[5] rounded-md border-2 border-dashed border-red bg-[#FCE4E8]"
                      style={{ left: left(toHour(p.start)), width: width(toHour(p.end) - toHour(p.start)) }}
                      data-testid="ghost-block"
                      data-proposal={p.proposal}
                      data-job={p.job}
                      title={p.change}
                      {...(jobsById.get(p.job) ? dragProps(jobsById.get(p.job)!, 'proposal') : {})}
                    >
                      <span className="block overflow-hidden whitespace-nowrap px-[3px] pt-0.5 text-[11px] leading-tight font-bold tracking-tight text-red-dark tabular">{jobNumber(p.job)}</span>
                      <span className="block truncate px-1 text-[9px] leading-tight font-bold text-red-dark">proposal</span>
                      {canEdit && (
                        <div className="absolute -top-[26px] left-0 z-20 flex gap-1 whitespace-nowrap">
                          <button
                            type="button"
                            className={`${buttonClass.small} bg-red text-white hover:bg-red-dark`}
                            disabled={pending === p.proposal}
                            onClick={() => decide(p, 'apply')}
                          >
                            Apply
                          </button>
                          <button
                            type="button"
                            className={`${buttonClass.small} border border-black/15 bg-white hover:border-black/40`}
                            disabled={pending === p.proposal}
                            onClick={() => decide(p, 'reject')}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                  {preview && preview.technician === tech.id && preview.date === date && (
                    <div
                      className={`pointer-events-none absolute top-1 bottom-1 z-[6] rounded-md border-2 border-dashed ${preview.ok ? 'border-navy bg-navy/10' : 'border-red bg-red/10'}`}
                      style={{ left: left(preview.start), width: width(preview.hours) }}
                    >
                      <span className="px-1 text-[10px] font-bold">{hhmm(preview.start)}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Side column: free slots, proposals, backlog */}
      <aside className="flex w-[300px] shrink-0 flex-col gap-4">
        {(searching || slots) && (
          <section className="rounded-2xl border-2 border-green bg-white p-4" data-testid="slots-panel">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px]">{searching ? 'Finding free slots…' : `Free slots · ${slots!.slots.length}${slots!.more ? `+${slots!.more}` : ''}`}</h2>
              {slots && (
                <button type="button" className={buttonClass.ghost} onClick={() => setSlots(null)}>
                  Clear
                </button>
              )}
            </div>
            {slots && (
              <>
                <p className="mt-0.5 text-xs text-muted">
                  {slots.job ? `${slots.job} · ` : ''}
                  {slots.skill} · {slots.hours} h · {slots.when}
                </p>
                <ul className="mt-2 space-y-1 text-[13px]">
                  {slots.slots.slice(0, 6).map((s) => (
                    <li key={`${s.technician}${s.date}${s.from}`} className="flex justify-between gap-2">
                      <span className="font-semibold">{s.name}</span>
                      <span className="text-muted tabular">
                        {s.day} {s.from}–{s.to}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        {data.proposals.length > 0 && (
          <section className="rounded-2xl border-2 border-dashed border-red bg-white p-4" data-testid="proposals-panel">
            <h2 className="text-[15px]">Proposals · {data.proposals.length}</h2>
            <p className="text-xs text-muted">Nothing is booked and no customer is told until you apply.</p>
            <ul className="mt-3 space-y-3">
              {data.proposals.map((p) => (
                <li key={p.proposal} className="rounded-xl bg-panel p-3" data-testid="proposal" data-proposal={p.proposal}>
                  <div className="flex items-center gap-2 text-[11px] font-bold">
                    <span className="text-red-dark">{p.proposal}</span>
                    {p.created_by === 'assistant' && <span className="rounded-full bg-blue/10 px-2 py-px text-blue">by assistant</span>}
                    <span className="ml-auto font-mono font-normal text-muted" title="Bound to a hash of the exact values">
                      #{p.hash.slice(0, 8)}
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] leading-snug font-semibold">{p.change}</p>
                  {canEdit && (
                    <div className="mt-2 flex gap-2">
                      <button type="button" className={`${buttonClass.small} bg-red px-3 text-white hover:bg-red-dark`} disabled={pending === p.proposal} onClick={() => decide(p, 'apply')}>
                        Apply
                      </button>
                      <button type="button" className={`${buttonClass.small} border border-black/15 bg-white px-3`} disabled={pending === p.proposal} onClick={() => decide(p, 'reject')}>
                        Reject
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="flex min-h-0 flex-col rounded-2xl bg-panel p-4" data-testid="backlog">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[15px]">Unassigned · {data.backlog.length}</h2>
            <Link href="/jobs?status=unassigned" className="text-xs font-semibold text-muted hover:text-black">
              All jobs →
            </Link>
          </div>
          <p className="text-xs text-muted">{canEdit ? 'Drag a job onto the board, or click it to schedule.' : 'Read-only: you are signed in as a viewer.'}</p>
          <ul className="mt-3 max-h-[470px] space-y-2 overflow-y-auto pr-1">
            {data.backlog.map((job) => {
              const proposed = proposalByJob.get(job.id);
              return (
                <li key={job.id}>
                  <button
                    type="button"
                    {...dragProps(job, 'backlog')}
                    onClick={() => setDialogJob(job)}
                    className={`w-full rounded-xl border bg-white p-2.5 text-left transition-colors hover:border-black/40 ${proposed ? 'border-dashed border-red' : 'border-transparent'} ${pending === job.id ? 'opacity-50' : ''}`}
                    style={{ borderLeft: `3px solid ${SKILL_COLOR[job.skill]}` }}
                    data-testid="backlog-job"
                    data-job={job.id}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-bold tabular">{job.id}</span>
                      <PriorityBadge priority={job.priority} />
                      <span className="ml-auto text-[11px] text-muted">due {formatDay(job.due_date)}</span>
                    </div>
                    <div className="mt-0.5 text-[13px] font-semibold">{job.title}</div>
                    <div className="text-[11px] text-muted">
                      {job.skill} · {job.hours} h · {job.region} · {qualifiedCount(job)} qualified
                      {proposed && <span className="font-bold text-red-dark"> · {proposed.proposal} proposed</span>}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </aside>

      {dialogJob && (
        <ScheduleDialog
          job={dialogJob}
          technicians={data.technicians}
          canEdit={canEdit}
          onClose={() => setDialogJob(null)}
          onPropose={async (technician, date, start) => {
            await propose(dialogJob, technician, date, start);
            setDialogJob(null);
          }}
        />
      )}
    </div>
  );
}
