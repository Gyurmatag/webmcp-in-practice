'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRole } from '@/components/RoleContext';
import { useToast } from '@/components/Toasts';
import { buttonClass } from '@/components/ui';
import type { JobStatus } from '@/domain/calendar';
import type { FreeSlots } from '@/domain/types';
import { jobs, schedule } from '@/lib/api';
import { requestConfirmation } from '@/lib/confirm';
import { on } from '@/lib/events';

/** Buttons on the job page. Cancel uses the same in-page dialog as the cancel_job tool. */
export function JobActions({ job }: { job: { id: string; title: string; customer: string; status: JobStatus; slot: string } }) {
  const role = useRole();
  const toast = useToast();
  const [slots, setSlots] = useState<FreeSlots | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = job.status === 'unassigned' || job.status === 'scheduled';

  useEffect(
    () =>
      on('slots', (result) => {
        setSlots(result);
        if (result) setError(null);
      }),
    [],
  );

  const findSlots = async () => {
    try {
      await schedule.findFreeSlots({ job: job.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const cancel = async () => {
    const ok = await requestConfirmation({
      title: `Cancel ${job.id}?`,
      body: 'The customer will be notified. This cannot be undone.',
      details: [
        ['Job', `${job.id} · ${job.title}`],
        ['Customer', job.customer],
        ['Booked', job.slot],
      ],
      confirmLabel: 'Cancel job',
      cancelLabel: 'Keep job',
      requestedBy: 'dispatcher',
    });
    if (!ok) return;
    try {
      const result = await jobs.cancel(job.id, 'Cancelled by the dispatcher');
      toast({ tone: 'success', title: `${job.id} cancelled`, body: result.customer_notified });
    } catch (e) {
      toast({ tone: 'error', title: 'Could not cancel', body: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <section className="rounded-2xl bg-panel p-5">
      <div className="flex flex-wrap items-center gap-3">
        {open && (
          <button type="button" className={buttonClass.secondary} onClick={findSlots}>
            Find free slots
          </button>
        )}
        {open && (
          <Link href="/board" className={buttonClass.secondary}>
            Schedule on the board
          </Link>
        )}
        {open && role === 'dispatcher' && (
          <button type="button" className={`${buttonClass.secondary} ml-auto border-red/40 text-red-dark hover:border-red`} onClick={cancel} data-testid="cancel-job">
            Cancel job
          </button>
        )}
      </div>
      {error && <p className="mt-3 rounded-xl bg-red/10 px-3 py-2 text-sm font-semibold text-red-dark">{error}</p>}
      {slots && (
        <div className="slot-in mt-4 rounded-xl border-2 border-green bg-white p-4" data-testid="job-slots">
          <div className="text-sm font-bold">
            Free slots for {slots.job ?? 'this job'} · {slots.skill} · {slots.hours} h · {slots.when}
          </div>
          <ul className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-[13px]">
            {slots.slots.map((s) => (
              <li key={`${s.technician}${s.date}${s.from}`} className="flex justify-between gap-2">
                <span className="font-semibold">
                  {s.name} <span className="font-normal text-muted">· {s.region}</span>
                </span>
                <span className="text-muted tabular">
                  {s.day} {s.from}–{s.to}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
