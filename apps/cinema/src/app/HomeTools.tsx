'use client';

import { instrumentTool } from '@webmcp-in-practice/webmcp-kit';
import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { useMemo } from 'react';
import { findSeatsTool, findShowtimes, listBookings } from '@/tools/cinema';

/** /: find_showtimes, find_seats and list_bookings. All read-only, so a guest gets them too. */
export function HomeTools() {
  const tools = useMemo(() => [findShowtimes, findSeatsTool(), listBookings].map(instrumentTool), []);
  useWebMCPTools(tools, [tools]);
  return null;
}
