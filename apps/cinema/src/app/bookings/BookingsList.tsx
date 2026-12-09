'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { Notice } from '@/components/common';
import { Button } from '@/components/ui/button';
import { formatHuf, formatSeats } from '@/domain/calendar';
import type { BookingView } from '@/domain/types';
import { bookings as api } from '@/lib/api';
import { requestConfirmation } from '@/lib/confirm';
import { cn } from '@/lib/utils';

/** Upcoming bookings with Cancel (the same dialog cancel_booking uses), then past and cancelled ones. */
export function BookingsList({ upcoming, earlier }: { upcoming: BookingView[]; earlier: BookingView[] }) {
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const cancel = (b: BookingView) =>
    startTransition(async () => {
      setMessage(null);
      const ok = await requestConfirmation({
        title: `Cancel booking ${b.booking}?`,
        body: 'Your seats are released and the ticket price goes back to your card.',
        details: [
          ['Film', b.film],
          ['When', `${b.day}, ${b.time}, ${b.screen}`],
          ['Seats', formatSeats(b.seats)],
        ],
        confirmLabel: 'Cancel booking',
        cancelLabel: 'Keep booking',
        requestedBy: 'customer',
      });
      if (!ok) return;
      try {
        setMessage({ ok: true, text: (await api.cancel(b.booking, undefined)).message });
      } catch (e) {
        setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) });
      }
    });

  return (
    <div className="space-y-12">
      {message && (
        <Notice tone={message.ok ? 'success' : 'error'} role="status" data-testid="bookings-message">
          {message.text}
        </Notice>
      )}
      {upcoming.length ? (
        <ul className="divide-y divide-foreground/[0.07]" data-testid="upcoming">
          {upcoming.map((b) => (
            <Row key={b.booking} b={b}>
              <Button variant="ghost" onClick={() => cancel(b)} disabled={pending} aria-label={`Cancel booking ${b.booking}`}>
                Cancel
              </Button>
            </Row>
          ))}
        </ul>
      ) : (
        <p className="text-lg text-muted-foreground">
          No upcoming bookings.{' '}
          <Link href="/" className="font-semibold text-foreground underline-offset-4 hover:underline">
            See what’s on
          </Link>
        </p>
      )}
      {earlier.length > 0 && (
        <section>
          <h2 className="text-xl text-muted-foreground">Past and cancelled</h2>
          <ul className="mt-2 divide-y divide-foreground/[0.07]" data-testid="earlier">
            {earlier.map((b) => (
              <Row key={b.booking} b={b} muted>
                <span className="text-sm text-muted-foreground">{b.status === 'cancelled' ? 'Cancelled' : 'Shown'}</span>
              </Row>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Row({ b, muted, children }: { b: BookingView; muted?: boolean; children: React.ReactNode }) {
  return (
    <li className={cn('flex flex-wrap items-center gap-x-8 gap-y-2 py-5', muted && 'opacity-70')} data-testid="booking" data-booking={b.booking} data-status={b.status}>
      <div className="min-w-0 flex-1 basis-64">
        <h3 className="text-xl leading-tight">
          <Link href={`/shows/${b.show}`} className="transition-colors hover:text-red-dark">
            {b.film}
          </Link>
        </h3>
        <p className="mt-1 text-base text-muted-foreground">
          <span className="font-semibold text-foreground tabular">{b.booking}</span> · {b.day} · {b.time} · {b.screen}
        </p>
        {b.refund && (
          <p className="mt-1 text-sm text-muted-foreground" data-testid="refund-status">
            {b.refund.status === 'pending' ? `Refund request ${b.refund.request} sent` : `Refund request ${b.refund.request}: ${b.refund.status}`}
          </p>
        )}
      </div>
      <div className="w-28">
        <p className="text-xl font-semibold tabular">{formatSeats(b.seats)}</p>
        <p className="text-sm text-muted-foreground tabular">{formatHuf(b.total)}</p>
      </div>
      <div className="flex w-24 justify-end">{children}</div>
    </li>
  );
}
