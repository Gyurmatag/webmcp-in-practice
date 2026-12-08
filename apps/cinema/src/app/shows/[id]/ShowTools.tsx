'use client';

import { instrumentTool } from '@webmcp-in-practice/webmcp-kit';
import { useWebMCPTools } from '@webmcp-in-practice/webmcp-kit/react';
import { useMemo } from 'react';
import { useRole } from '@/components/RoleContext';
import { findSeatsTool, getFilmTool, holdSeatsTool } from '@/tools/cinema';

/** A show page: find_seats and get_film for everyone, hold_seats only for a signed-in customer. */
export function ShowTools({ show, film, filmId, when }: { show: string; film: string; filmId: string; when: string }) {
  const role = useRole();
  const tools = useMemo(
    () =>
      [
        findSeatsTool({ film, when }),
        ...(role === 'customer' ? [holdSeatsTool({ show, label: `${film}, ${when}` })] : []),
        getFilmTool({ film: filmId, title: film }),
      ].map(instrumentTool),
    [role, show, film, filmId, when],
  );
  useWebMCPTools(tools, [tools]);
  return null;
}
