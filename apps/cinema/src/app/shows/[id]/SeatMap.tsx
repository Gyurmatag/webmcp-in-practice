'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { Notice, Surface } from '@/components/common';
import { useRole } from '@/components/RoleContext';
import { Button } from '@/components/ui/button';
import { ROWS, SEATS_IN_ROW, bySeat, formatHuf, formatSeats, seatRow } from '@/domain/calendar';
import type { BookingView, HoldView, SeatSuggestions, ShowDetail } from '@/domain/types';
import { holds, session } from '@/lib/api';
import { on, recallSuggestions, rememberSuggestions } from '@/lib/events';
import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';

type Look = 'free' | 'taken' | 'mine' | 'held' | 'selected' | 'suggested';

const LOOK: Record<Look, string> = {
  free: 'bg-card text-muted-foreground ring-1 ring-foreground/20 hover:ring-foreground/50',
  taken: 'bg-foreground/[0.09] text-transparent',
  mine: 'bg-navy text-white',
  held: 'bg-red text-white',
  selected: 'bg-red/10 text-red-dark ring-2 ring-red',
  suggested: 'bg-blue/10 text-blue ring-2 ring-blue',
};

const LABEL: Record<Look, string> = {
  free: 'free',
  taken: 'taken',
  mine: 'your booking',
  held: 'held for you',
  selected: 'selected',
  suggested: 'suggested by your assistant',
};

/**
 * The seat map and the summary next to it. The customer picks seats and holds them, or the assistant does
 * (hold_seats); either way the hold shows here in red and nothing is booked until the customer clicks Confirm.
 */
export function SeatMap({ show, otherHold }: { show: ShowDetail; otherHold: HoldView | null }) {
  const role = useRole();
  const router = useRouter();
  const signedIn = role === 'customer';
  const hold = show.hold;
  const [selected, setSelected] = useState<string[]>([]);
  const [suggested, setSuggested] = useState<SeatSuggestions | null>(null);
  const [booked, setBooked] = useState<BookingView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // find_seats lights seats up, here or (via sessionStorage) after the assistant opened this page
  useEffect(() => {
    setSuggested(recallSuggestions(show.show));
    return on('seats', (s) => {
      if (s?.show === show.show) setSuggested(s);
    });
  }, [show.show]);

  // A new hold (the assistant's or ours) replaces the selection and the suggestions
  const holdKey = hold?.hash ?? '';
  useEffect(() => {
    if (!holdKey) return;
    setSelected([]);
    setSuggested(null);
    rememberSuggestions(null, show.show);
  }, [holdKey, show.show]);

  const suggestedSeats = useMemo(() => new Set(suggested?.options.flatMap((o) => o.seats) ?? []), [suggested]);

  const look = (seat: string): Look => {
    const state = show.seats[seat];
    if (state === 'taken' || state === 'mine') return state;
    if (selected.includes(seat)) return 'selected';
    if (state === 'held' && selected.length === 0) return 'held';
    if (suggestedSeats.has(seat)) return 'suggested';
    return 'free';
  };

  const toggle = (seat: string) => {
    setError(null);
    setBooked(null);
    setSelected((s) => (s.includes(seat) ? s.filter((x) => x !== seat) : [...s, seat].sort(bySeat)));
  };

  const run = (fn: () => Promise<void>) =>
    startTransition(async () => {
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });

  const holdSelected = (seats: string[]) =>
    run(async () => {
      await holds.create({ show: show.show, seats });
      setSelected([]);
    });
  const confirm = () =>
    run(async () => {
      if (!hold) return;
      setBooked(await holds.confirm(hold.hold, hold.hash));
    });
  const release = () =>
    run(async () => {
      if (hold) await holds.release(hold.hold);
    });
  const signIn = () =>
    run(async () => {
      await session.setRole('customer');
      router.refresh();
    });

  const legend: Look[] = ['free', 'taken', ...(hold || selected.length ? (['held'] as Look[]) : []), ...(Object.values(show.seats).includes('mine') ? (['mine'] as Look[]) : []), ...(suggested ? (['suggested'] as Look[]) : [])];

  return (
    <div className="grid items-start gap-8 xl:grid-cols-[1fr_340px] xl:gap-10">
      <Surface className="overflow-x-auto px-4 py-6 sm:px-8 xl:py-8" data-testid="seat-map" aria-label="Seat map">
        <div className="mx-auto w-fit">
          <Screen />
          <div className="mt-8 space-y-[6px]" role="grid" aria-label={`Seats, ${show.screen}`}>
            {ROWS.map((row) => (
              <div key={row} className="flex items-center gap-3" role="row">
                <span className="w-4 text-center text-sm font-semibold text-muted-foreground" aria-hidden>
                  {row}
                </span>
                <div className="flex flex-1 justify-center gap-[5px]">
                  {Array.from({ length: SEATS_IN_ROW[row] }, (_, i) => {
                    const seat = `${row}${i + 1}`;
                    const l = look(seat);
                    const canPick = signedIn && (l === 'free' || l === 'selected' || l === 'held' || l === 'suggested');
                    return (
                      <button
                        key={seat}
                        type="button"
                        role="gridcell"
                        data-testid={`seat-${seat}`}
                        data-state={l}
                        aria-label={`${seat}, ${LABEL[l]}`}
                        aria-pressed={l === 'selected'}
                        aria-disabled={!canPick}
                        onClick={() => canPick && toggle(seat)}
                        className={cn(
                          'grid size-7 place-items-center rounded-[7px] text-[10px] font-semibold tabular transition-[box-shadow,background-color,transform] outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          LOOK[l],
                          canPick ? 'active:scale-90' : 'cursor-default',
                          (l === 'held' || l === 'suggested') && 'seat-in',
                        )}
                      >
                        {i + 1}
                      </button>
                    );
                  })}
                </div>
                {/* keeps the seats centred under the screen */}
                <span className="w-4" aria-hidden />
              </div>
            ))}
          </div>
          <ul className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground" data-testid="legend">
            {legend.map((l) => (
              <li key={l} className="flex items-center gap-2">
                <span className={cn('size-3.5 rounded-[4px]', LOOK[l].replace(/hover:\S+/g, ''))} aria-hidden />
                {l === 'held' ? 'Held for you' : LABEL[l].charAt(0).toUpperCase() + LABEL[l].slice(1)}
              </li>
            ))}
          </ul>
        </div>
      </Surface>

      {/* Next to the map on wide screens; above it, as a strip, when the window is narrow (next to DevTools). */}
      <Surface
        className="max-xl:order-first max-xl:flex max-xl:flex-wrap max-xl:items-center max-xl:gap-x-8 max-xl:gap-y-3 max-xl:py-5 xl:sticky xl:top-20 xl:space-y-5"
        data-testid="hold-summary"
        data-hold={hold?.hold ?? ''}
        aria-live="polite"
      >
        {booked ? (
          <>
            <h2 className="text-2xl">Booked</h2>
            <p className="text-base max-xl:flex-1">
              {booked.film}, {booked.day} {booked.time}. Seats <strong className="tabular">{formatSeats(booked.seats)}</strong>, booking{' '}
              <strong className="tabular" data-testid="booking-id">
                {booked.booking}
              </strong>
              .
            </p>
            <Link href="/bookings" className="inline-block text-base font-semibold underline-offset-4 hover:underline">
              See it in My bookings
            </Link>
          </>
        ) : hold && selected.length === 0 ? (
          <>
            <h2 className="text-2xl max-xl:sr-only">Your seats</h2>
            <div>
              <SeatsSummary seats={hold.seats} each={hold.price_each} />
              {hold.created_by === 'assistant' && <p className="mt-2 text-sm font-semibold text-blue">Held by your assistant</p>}
            </div>
            <div className="flex gap-2 max-xl:ml-auto xl:flex-col">
              <Button size="lg" className="h-12 px-6 text-base" onClick={confirm} disabled={pending} data-testid="confirm-hold">
                Confirm
              </Button>
              <Button size="lg" variant="ghost" className="h-12" onClick={release} disabled={pending}>
                Release seats
              </Button>
            </div>
            <p className="text-sm text-muted-foreground max-xl:basis-full">Held for you, not paid. Nothing is booked until you confirm.</p>
          </>
        ) : selected.length ? (
          <>
            <h2 className="text-2xl max-xl:sr-only">Your seats</h2>
            <SeatsSummary seats={selected} each={show.price} />
            {(otherHold || hold) && (
              <p className="text-sm text-muted-foreground max-xl:basis-full">
                Holding these replaces the seats you hold now ({formatSeats((otherHold ?? hold)!.seats)}
                {otherHold ? `, ${otherHold.film} ${otherHold.day} ${otherHold.time}` : ''}).
              </p>
            )}
            <div className="flex gap-2 max-xl:ml-auto xl:flex-col">
              <Button size="lg" className="h-12 px-6 text-base" onClick={() => holdSelected(selected)} disabled={pending} data-testid="hold-selected">
                Hold {selected.length === 1 ? 'this seat' : `${selected.length} seats`}
              </Button>
              <Button size="lg" variant="ghost" className="h-12" onClick={() => setSelected([])} disabled={pending}>
                Clear
              </Button>
            </div>
          </>
        ) : (
          <>
            <h2 className="text-2xl max-xl:sr-only">Your seats</h2>
            {signedIn ? (
              <p className="text-base text-muted-foreground">Pick seats on the map. Nothing is booked until you confirm.</p>
            ) : (
              <>
                <p className="text-base text-muted-foreground">Guests can look around. Sign in to hold seats.</p>
                <Button size="lg" variant="outline" onClick={signIn} disabled={pending}>
                  Sign in
                </Button>
              </>
            )}
            {otherHold && (
              <p className="text-sm text-muted-foreground max-xl:basis-full">
                You hold {formatSeats(otherHold.seats)} for{' '}
                <Link href={`/shows/${otherHold.show}`} className="font-semibold text-foreground underline-offset-4 hover:underline">
                  {otherHold.film}, {otherHold.day} {otherHold.time}
                </Link>
                .
              </p>
            )}
          </>
        )}

        {suggested && !booked && (hold ? selected.length > 0 : true) && (
          <div className="space-y-2 xl:pt-1" data-testid="suggestions">
            <h3 className="text-base font-semibold text-blue">Your assistant suggests</h3>
            {suggested.options.length ? (
              <ol className="space-y-1">
                {suggested.options.map((o, i) => (
                  <li key={o.seats.join()}>
                    <button
                      type="button"
                      disabled={!signedIn}
                      onClick={() => setSelected(o.seats)}
                      className="flex w-full items-baseline gap-3 rounded-lg px-2 py-1.5 text-left transition-colors enabled:hover:bg-blue/[0.06] disabled:cursor-default"
                    >
                      <span className="text-sm text-muted-foreground tabular">{i + 1}</span>
                      <span className="font-semibold tabular">{formatSeats(o.seats)}</span>
                      <span className="text-sm text-muted-foreground">{o.row}</span>
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">{suggested.next}</p>
            )}
          </div>
        )}

        {error && (
          <Notice role="alert" data-testid="seat-error">
            {error}
          </Notice>
        )}
      </Surface>
    </div>
  );
}

function SeatsSummary({ seats, each }: { seats: string[]; each: number }) {
  const rows = [...new Set(seats.map(seatRow))];
  return (
    <div>
      <p className="text-3xl font-bold tabular" data-testid="summary-seats">
        {formatSeats(seats)}
      </p>
      <p className="mt-1 text-base text-muted-foreground">
        {rows.length === 1 ? `Row ${rows[0]}` : `Rows ${rows.join(', ')}`} · {seats.length} {seats.length === 1 ? 'seat' : 'seats'} ·{' '}
        <span className="font-semibold text-foreground tabular">{formatHuf(seats.length * each)}</span>
      </p>
    </div>
  );
}

/** The screen: a soft curve at the top of the hall. */
function Screen() {
  return (
    <div className="flex flex-col items-center" aria-hidden>
      <svg viewBox="0 0 400 28" className="h-6 w-[78%]" preserveAspectRatio="none">
        <path d="M4 24 Q200 -6 396 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" className="text-foreground/25" />
      </svg>
      <span className="mt-1 text-sm font-semibold text-muted-foreground">Screen</span>
    </div>
  );
}
