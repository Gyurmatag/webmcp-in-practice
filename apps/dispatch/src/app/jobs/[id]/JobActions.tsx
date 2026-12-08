'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRole } from '@/components/RoleContext';
import { useToast } from '@/components/Toasts';
import { CalendarRangeIcon, SearchIcon } from 'lucide-react';
import { Notice } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
    <Card>
      <CardContent>
        <div className="flex flex-wrap items-center gap-3">
          {open && (
            <Button variant="outline" onClick={findSlots}>
              <SearchIcon data-icon="inline-start" /> Find free slots
            </Button>
          )}
          {open && (
            <Button variant="outline" asChild>
              <Link href="/board">
                <CalendarRangeIcon data-icon="inline-start" /> Schedule on the board
              </Link>
            </Button>
          )}
          {open && role === 'dispatcher' && (
            <Button variant="destructive" className="ml-auto" onClick={cancel} data-testid="cancel-job">
              Cancel job
            </Button>
          )}
          {!open && <p className="text-sm text-muted-foreground">This job is {job.status}; there is nothing left to schedule.</p>}
        </div>
        {error && <Notice className="mt-4">{error}</Notice>}
        {slots && (
          <div className="slot-in mt-4 origin-top rounded-xl bg-green/6 p-4 ring-2 ring-green" data-testid="job-slots">
            <div className="text-sm font-bold">
              Free slots for {slots.job ?? 'this job'} · {slots.skill} · {slots.hours} h · {slots.when}
            </div>
            <ul className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
              {slots.slots.map((s) => (
                <li key={`${s.technician}${s.date}${s.from}`} className="flex justify-between gap-2">
                  <span className="font-semibold">
                    {s.name} <span className="font-normal text-muted-foreground">· {s.region}</span>
                  </span>
                  <span className="text-muted-foreground tabular">
                    {s.day} {s.from}–{s.to}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
