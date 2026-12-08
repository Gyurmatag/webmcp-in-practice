'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useRole } from '@/components/RoleContext';
import { useToast } from '@/components/Toasts';
import { ArrowRightIcon, BotIcon, XIcon } from 'lucide-react';
import { PriorityBadge, SKILL_COLOR, SkillDot } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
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

  const COLS = { gridTemplateColumns: '152px repeat(5, minmax(0, 1fr))' };

  return (
    <div className="flex items-start gap-6 px-8 pb-10">
      {/* The grid: technicians × days, 08:00–18:00 */}
      <Card className="min-w-0 flex-1 gap-0 overflow-hidden py-0" data-testid="board-grid">
        <div className="grid border-b bg-accent/60" style={COLS}>
          <div className="flex items-end px-4 pb-2 text-xs font-semibold text-muted-foreground">Technician</div>
          {data.days.map((date) => (
            <div key={date} className={cn('border-l px-2 pt-2.5 pb-1', date < TODAY && 'bg-foreground/[0.025]')}>
              <div className={cn('flex items-center gap-2 text-sm font-bold', date < TODAY && 'text-muted-foreground')}>
                {formatDay(date)}
                {date === TODAY && <Badge className="h-4 px-1.5 text-2xs">Today</Badge>}
              </div>
              <div className="relative mt-1 h-4 text-2xs text-muted-foreground tabular">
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
          <div key={tech.id} className="grid border-b last:border-b-0" style={COLS} data-testid={`row-${tech.id}`}>
            <div className="flex flex-col justify-center gap-0.5 px-4 py-2">
              <div className="text-sm font-bold">{tech.label}</div>
              <div className="flex items-center gap-2 text-2xs text-muted-foreground">
                {tech.region}
                {tech.skills.map((s) => (
                  <span key={s} className="inline-flex items-center gap-1">
                    <SkillDot skill={s} className="size-1.5" />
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
                  className={cn('hour-grid relative h-[64px] border-l', past && 'bg-foreground/[0.025]')}
                  data-testid="cell"
                  data-technician={tech.id}
                  data-date={date}
                  onDragOver={(e) => onDragOver(e, tech, date)}
                  onDragLeave={() => setPreview((p) => (p?.technician === tech.id && p.date === date ? null : p))}
                  onDrop={(e) => onDrop(e, tech, date)}
                >
                  {absence && (
                    <div className="absent-hatch absolute inset-0 z-[1] flex items-center justify-center" data-testid="absent">
                      <span className="rounded-full bg-card/95 px-2 py-0.5 text-2xs font-bold text-muted-foreground shadow-xs">Absent · {absence.reason}</span>
                    </div>
                  )}
                  {cellSlots.map((s) => (
                    <div
                      key={`${s.from}`}
                      className="slot-in absolute top-1 bottom-1 z-[2] flex origin-bottom items-end rounded-md border-2 border-green bg-green/12 px-1"
                      style={{ left: left(toHour(s.from)), width: width(toHour(s.to) - toHour(s.from)) }}
                      data-testid="free-slot"
                      title={`${s.name}: free ${s.from}–${s.to}`}
                    >
                      <span className="truncate text-2xs font-bold text-green-dark">free {toHour(s.from)}–{toHour(s.to)}</span>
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
                        className={cn(
                          'absolute top-1.5 bottom-1.5 z-[3] overflow-hidden rounded-md text-left outline-none transition-[box-shadow,opacity,transform] duration-150 focus-visible:ring-2 focus-visible:ring-ring/40',
                          done ? 'bg-card/75 text-muted-foreground ring-1 ring-foreground/10' : 'bg-card shadow-xs ring-1 ring-foreground/12 hover:shadow-md hover:ring-foreground/25 active:scale-[0.98]',
                          moving && 'opacity-40',
                          conflict && 'ring-2 ring-red',
                        )}
                        style={{ left: left(job.start_hour!), width: width(job.hours) }}
                        title={`${job.id} · ${job.title} · ${timeRange(job.start_hour!, job.start_hour! + job.hours)} · ${job.customer}`}
                        data-testid="job-block"
                        data-job={job.id}
                      >
                        <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: done ? 'rgb(14 17 38 / 0.18)' : SKILL_COLOR[job.skill] }} aria-hidden />
                        <span className="block overflow-hidden pt-1 pr-1 pl-[7px] text-2xs leading-tight font-bold whitespace-nowrap tabular">
                          {jobNumber(job.id)}
                          {job.priority === 'urgent' && !done && <span className="ml-1 inline-block size-1.5 rounded-full bg-red align-middle" />}
                        </span>
                        {job.hours >= 3 && <span className="block truncate pr-1 pl-[7px] text-2xs leading-tight text-muted-foreground">{job.title}</span>}
                      </button>
                    );
                  })}
                  {cellProposals.map((p) => (
                    <div
                      key={p.proposal}
                      className="ghost-in absolute top-1 bottom-1 z-[5] rounded-md border-2 border-dashed border-red bg-red-tint shadow-[0_0_0_3px_rgb(229_31_64/0.12)]"
                      style={{ left: left(toHour(p.start)), width: width(toHour(p.end) - toHour(p.start)) }}
                      data-testid="ghost-block"
                      data-proposal={p.proposal}
                      data-job={p.job}
                      title={p.change}
                      {...(jobsById.get(p.job) ? dragProps(jobsById.get(p.job)!, 'proposal') : {})}
                    >
                      <span className="block overflow-hidden px-1 pt-0.5 text-2xs leading-tight font-bold whitespace-nowrap text-red-dark tabular">{jobNumber(p.job)}</span>
                      <span className="block truncate px-1 text-2xs leading-tight font-semibold text-red-dark/80">proposal</span>
                      {canEdit && (
                        <div className="absolute -top-[30px] left-0 z-20 flex gap-1 whitespace-nowrap">
                          <Button size="xs" className="shadow-md" disabled={pending === p.proposal} onClick={() => decide(p, 'apply')}>
                            Apply
                          </Button>
                          <Button size="xs" variant="outline" className="shadow-md" disabled={pending === p.proposal} onClick={() => decide(p, 'reject')}>
                            Reject
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                  {preview && preview.technician === tech.id && preview.date === date && (
                    <div
                      className={cn(
                        'pointer-events-none absolute top-1 bottom-1 z-[6] rounded-md border-2 border-dashed',
                        preview.ok ? 'border-navy bg-navy/8' : 'border-red bg-red/10',
                      )}
                      style={{ left: left(preview.start), width: width(preview.hours) }}
                    >
                      <span className="px-1 text-2xs font-bold tabular">{hhmm(preview.start)}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </Card>

      {/* Side column: free slots, proposals, backlog */}
      <aside className="flex w-[304px] shrink-0 flex-col gap-4">
        {(searching || slots) && (
          <Card size="sm" className="gap-0 ring-2 ring-green" data-testid="slots-panel">
            <div className="flex items-center justify-between gap-2 px-4">
              <h2 className="text-base">{searching ? 'Finding free slots…' : `Free slots · ${slots!.slots.length}${slots!.more ? `+${slots!.more}` : ''}`}</h2>
              {slots && (
                <Button variant="ghost" size="icon-sm" onClick={() => setSlots(null)} aria-label="Clear">
                  <XIcon />
                </Button>
              )}
            </div>
            {searching && !slots && (
              <div className="mt-3 space-y-2 px-4">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-4 w-3/5" />
              </div>
            )}
            {slots && (
              <div className="px-4">
                <p className="text-xs text-muted-foreground">
                  {slots.job ? `${slots.job} · ` : ''}
                  {slots.skill} · {slots.hours} h · {slots.when}
                </p>
                {slots.slots.length === 0 ? (
                  <p className="mt-3 text-sm text-muted-foreground">No free window. Try a longer period or another skill.</p>
                ) : (
                  <ul className="mt-3 divide-y text-sm">
                    {slots.slots.slice(0, 6).map((s) => (
                      <li key={`${s.technician}${s.date}${s.from}`} className="flex justify-between gap-2 py-1.5">
                        <span className="font-semibold">{s.name}</span>
                        <span className="text-muted-foreground tabular">
                          {s.day} {s.from}–{s.to}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Card>
        )}

        {data.proposals.length > 0 && (
          <Card size="sm" className="gap-0 shadow-sm ring-0 outline-2 -outline-offset-2 outline-red outline-dashed" data-testid="proposals-panel">
            <div className="px-4">
              <h2 className="text-base">Proposals · {data.proposals.length}</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">Nothing is booked and no customer is told until you apply.</p>
            </div>
            <ul className="mt-3 space-y-2 px-4">
              {data.proposals.map((p) => (
                <li key={p.proposal} className="rounded-xl bg-red-tint/50 p-3 ring-1 ring-red/15" data-testid="proposal" data-proposal={p.proposal}>
                  <div className="flex items-center gap-2 text-2xs font-bold">
                    <span className="text-red-dark">{p.proposal}</span>
                    {p.created_by === 'assistant' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue/10 px-2 py-px text-blue">
                        <BotIcon className="size-3" aria-hidden /> by assistant
                      </span>
                    )}
                    <span className="ml-auto font-mono font-normal text-muted-foreground" title="Bound to a hash of the exact values">
                      #{p.hash.slice(0, 8)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm leading-snug font-semibold">{p.change}</p>
                  {canEdit && (
                    <div className="mt-2.5 flex gap-2">
                      <Button size="sm" disabled={pending === p.proposal} onClick={() => decide(p, 'apply')}>
                        Apply
                      </Button>
                      <Button size="sm" variant="outline" disabled={pending === p.proposal} onClick={() => decide(p, 'reject')}>
                        Reject
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card size="sm" className="min-h-0 gap-0 bg-secondary shadow-none ring-0" data-testid="backlog">
          <div className="flex items-baseline justify-between px-4">
            <h2 className="text-base">Unassigned · {data.backlog.length}</h2>
            <Link href="/jobs?status=unassigned" className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
              All jobs <ArrowRightIcon className="size-3" aria-hidden />
            </Link>
          </div>
          <p className="px-4 text-xs text-muted-foreground">{canEdit ? 'Drag a job onto the board, or click it to schedule.' : 'Read-only: you are signed in as a viewer.'}</p>
          <ul className="mt-3 max-h-[470px] space-y-2 overflow-y-auto px-4 pb-0.5">
            {data.backlog.length === 0 && <li className="rounded-xl border border-dashed border-foreground/15 px-3 py-6 text-center text-sm text-muted-foreground">All jobs are scheduled.</li>}
            {data.backlog.map((job) => {
              const proposed = proposalByJob.get(job.id);
              return (
                <li key={job.id}>
                  <button
                    type="button"
                    {...dragProps(job, 'backlog')}
                    onClick={() => setDialogJob(job)}
                    className={cn(
                      'relative w-full overflow-hidden rounded-xl bg-card py-3 pr-3 pl-4 text-left shadow-xs ring-1 outline-none transition-[box-shadow,transform] duration-150 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring/40 active:scale-[0.99]',
                      proposed ? 'ring-red/50' : 'ring-foreground/8',
                      pending === job.id && 'opacity-50',
                    )}
                    data-testid="backlog-job"
                    data-job={job.id}
                  >
                    <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: SKILL_COLOR[job.skill] }} aria-hidden />
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold tabular">{job.id}</span>
                      <PriorityBadge priority={job.priority} />
                      <span className="ml-auto text-2xs text-muted-foreground">due {formatDay(job.due_date)}</span>
                    </div>
                    <div className="mt-1 text-sm font-semibold">{job.title}</div>
                    <div className="mt-0.5 text-2xs text-muted-foreground">
                      {job.skill} · {job.hours} h · {job.region} · {qualifiedCount(job)} qualified
                      {proposed && <span className="font-bold text-red-dark"> · {proposed.proposal} proposed</span>}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>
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
