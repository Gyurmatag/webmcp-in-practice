'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { DatePicker } from '@/components/DatePicker';
import { PriorityBadge, StatusPill, buttonClass, inputClass } from '@/components/ui';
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const starts = Array.from({ length: DAY_END - DAY_START - job.hours + 1 }, (_, i) => DAY_START + i);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-navy/40 p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="schedule-title" className="w-[480px] rounded-2xl bg-white p-6" data-testid="schedule-dialog">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-muted tabular">
              {job.id} <StatusPill status={job.status} /> <PriorityBadge priority={job.priority} />
            </div>
            <h2 id="schedule-title" className="mt-1 text-[22px]">
              {job.title}
            </h2>
            <p className="text-sm text-muted">
              {job.customer} · {job.skill} · {job.hours} h · {job.region}
            </p>
          </div>
          <button type="button" className={buttonClass.ghost} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <p className="mt-3 rounded-xl bg-panel px-3 py-2 text-sm">
          {job.technician_id && job.date && job.start_hour !== null
            ? `Booked: ${technicianLabel(job.technician_id)}, ${formatDay(job.date)}, ${timeRange(job.start_hour, job.start_hour + job.hours)}`
            : `Unassigned, due ${formatDay(job.due_date)}`}
        </p>

        {editable ? (
          <form
            className="mt-5 space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              await onPropose(technician, date, start);
              setBusy(false);
            }}
          >
            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold">Technician</span>
              <select className={inputClass} value={technician} onChange={(e) => setTechnician(e.target.value)} name="technician">
                {technicians.map((t) => {
                  const ok = t.skills.includes(job.skill);
                  return (
                    <option key={t.id} value={t.id} disabled={!ok}>
                      {t.label} · {t.region}
                      {ok ? '' : ` (no ${job.skill})`}
                    </option>
                  );
                })}
              </select>
            </label>
            <div className="grid grid-cols-[1fr_130px] gap-3">
              <div>
                <span className="mb-1.5 block text-sm font-semibold">Date</span>
                <DatePicker value={date} onChange={setDate} min={TODAY} max={HORIZON_END} />
              </div>
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold">Start</span>
                <select className={inputClass} value={start} onChange={(e) => setStart(Number(e.target.value))} name="start">
                  {starts.map((h) => (
                    <option key={h} value={h}>
                      {hhmm(h)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex items-center justify-between gap-3 pt-1">
              <Link href={`/jobs/${jobNumber(job.id)}`} className="text-sm font-semibold text-muted hover:text-black">
                Open job →
              </Link>
              <button className={buttonClass.primary} disabled={busy}>
                {job.status === 'scheduled' ? 'Propose move' : 'Propose booking'}
              </button>
            </div>
            <p className="text-xs text-muted">A proposal appears on the board as a ghost block; it is booked when you apply it.</p>
          </form>
        ) : (
          <div className="mt-5 flex justify-end">
            <Link href={`/jobs/${jobNumber(job.id)}`} className={buttonClass.secondary}>
              Open job
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
