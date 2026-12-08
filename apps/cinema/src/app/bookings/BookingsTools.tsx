'use client';

import { instrumentTool } from '@webmcp-in-practice/webmcp-kit';
import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { useMemo } from 'react';
import { useRole } from '@/components/RoleContext';
import { cancelBookingTool, listBookings } from '@/tools/cinema';

type Upcoming = { booking: string; film: string; when: string; seats: string[] };

/** /bookings: list_bookings, and cancel_booking for a signed-in customer (the refund form registers itself). */
export function BookingsTools({ upcoming }: { upcoming: Upcoming[] }) {
  const role = useRole();
  const key = upcoming.map((b) => b.booking).join();
  const tools = useMemo(
    () => [listBookings, ...(role === 'customer' ? [cancelBookingTool({ bookings: upcoming })] : [])].map(instrumentTool),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [role, key],
  );
  useWebMCPTools(tools, [tools]);
  return null;
}
