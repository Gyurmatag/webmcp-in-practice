'use client';

import { ArrowRightIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { DatePicker } from '@/components/DatePicker';
import { PriorityBadge, StatusPill } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { DAY_END, DAY_START, HORIZON_END, TODAY, formatDay, hhmm, isWorkday, addDays, jobNumber, technicianLabel, timeRange, type ISODate } from '@/domain/calendar';
import type { Job, Technician } from '@/domain/types';

function firstWorkdayFrom(date: ISODate): ISODate {
  let d = date < TODAY ? TODAY : date;
  while (!isWorkday(d)) d = addDays(d, 1);
  return d;
}

/** Schedule or reschedule a job by hand: technician, a custom date picker, a start time → a proposal. */
export function ScheduleDialog({
  job,
  technicians,
  canEdit,
  onClose,
  onPropose,
}: {
  job: Job;
  technicians: Technician[];
  canEdit: boolean;
  onClose(): void;
  onPropose(technician: string, date: ISODate, start: number): Promise<void>;
}) {
  const qualified = technicians.filter((t) => t.skills.includes(job.skill));
  const [technician, setTechnician] = useState(job.technician_id ?? qualified[0]?.id ?? '');
  const [date, setDate] = useState<ISODate>(firstWorkdayFrom(job.date ?? job.due_date));
  const [start, setStart] = useState(job.start_hour ?? DAY_START);
  const [busy, setBusy] = useState(false);
  const editable = canEdit && (job.status === 'unassigned' || job.status === 'scheduled');

  const starts = Array.from({ length: DAY_END - DAY_START - job.hours + 1 }, (_, i) => DAY_START + i);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[480px]" data-testid="schedule-dialog" aria-describedby="schedule-summary">
        <DialogHeader className="pr-8">
          <div className="flex items-center gap-2 text-sm font-bold text-muted-foreground tabular">
            {job.id} <StatusPill status={job.status} /> <PriorityBadge priority={job.priority} />
          </div>
          <DialogTitle>{job.title}</DialogTitle>
          <DialogDescription>
            {job.customer} · {job.skill} · {job.hours} h · {job.region}
          </DialogDescription>
        </DialogHeader>
        <p className="rounded-lg bg-accent px-3 py-2 text-sm font-semibold" id="schedule-summary">
          {job.technician_id && job.date && job.start_hour !== null
            ? `Booked: ${technicianLabel(job.technician_id)}, ${formatDay(job.date)}, ${timeRange(job.start_hour, job.start_hour + job.hours)}`
            : `Unassigned, due ${formatDay(job.due_date)}`}
        </p>

        {editable ? (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              await onPropose(technician, date, start);
              setBusy(false);
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="schedule-technician">Technician</Label>
              <NativeSelect id="schedule-technician" className="w-full" value={technician} onChange={(e) => setTechnician(e.target.value)} name="technician">
                {technicians.map((t) => {
                  const ok = t.skills.includes(job.skill);
                  return (
                    <option key={t.id} value={t.id} disabled={!ok}>
                      {t.label} · {t.region}
                      {ok ? '' : ` (no ${job.skill})`}
                    </option>
                  );
                })}
              </NativeSelect>
            </div>
            <div className="grid grid-cols-[1fr_136px] gap-3">
              <div className="space-y-2">
                <Label htmlFor="schedule-date">Date</Label>
                <DatePicker id="schedule-date" value={date} onChange={setDate} min={TODAY} max={HORIZON_END} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="schedule-start">Start</Label>
                <NativeSelect id="schedule-start" className="w-full" value={start} onChange={(e) => setStart(Number(e.target.value))} name="start">
                  {starts.map((h) => (
                    <option key={h} value={h}>
                      {hhmm(h)}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 pt-2">
              <Link href={`/jobs/${jobNumber(job.id)}`} className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground">
                Open job <ArrowRightIcon className="size-3.5" aria-hidden />
              </Link>
              <Button disabled={busy}>{job.status === 'scheduled' ? 'Propose move' : 'Propose booking'}</Button>
            </div>
            <p className="text-xs text-muted-foreground">A proposal appears on the board as a ghost block; it is booked when you apply it.</p>
          </form>
        ) : (
          <div className="flex justify-end">
            <Button variant="outline" asChild>
              <Link href={`/jobs/${jobNumber(job.id)}`}>Open job</Link>
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
