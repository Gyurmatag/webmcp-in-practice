'use client';

import { instrumentTool } from '@webmcp-in-practice/webmcp-kit';
import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { useRouter } from 'next/navigation';
import { useMemo } from 'react';
import { useRole } from '@/components/RoleContext';
import { cancelBooking, findSeats, findShowtimes, getFilm, holdSeatsTool, listBookings } from '@/tools/cinema';

/** The read-only tools: the same for everyone, registered once for the app's lifetime. */
const READ_TOOLS = [findShowtimes, findSeats, listBookings, getFilm].map(instrumentTool);

/**
 * The cinema's tools, registered for the whole app (in the layout), the same on every page. Only the role changes
 * the set, and only its state-dependent part: hold_seats and cancel_booking for a signed-in customer, as one batch.
 * The refund form on /bookings is the one page-bound tool (a declarative form).
 */
export function CinemaTools() {
  const role = useRole();
  const router = useRouter();
  useWebMCPTools(READ_TOOLS);
  const customerTools = useMemo(
    () =>
      role === 'customer'
        ? [holdSeatsTool({ open: (show, hold, signal) => openShow(router, show, hold, signal) }), cancelBooking].map(instrumentTool)
        : [],
    [role, router],
  );
  useWebMCPTools(customerTools);
  return null;
}

/**
 * Show the show's seat map with this hold: true once its Confirm button is on screen, false after 8 s. Throws if the
 * call was cancelled (the hold stays, as the customer's open hold).
 */
async function openShow(router: ReturnType<typeof useRouter>, show: string, hold: string, signal: AbortSignal): Promise<boolean> {
  if (location.pathname !== `/shows/${show}`) router.push(`/shows/${show}`);
  const onScreen = `[data-testid="hold-summary"][data-hold="${CSS.escape(hold)}"] [data-testid="confirm-hold"]`;
  const until = Date.now() + 8000;
  while (Date.now() < until) {
    signal.throwIfAborted();
    if (location.pathname === `/shows/${show}` && document.querySelector(onScreen)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}
