'use client';

import { onToolActivity } from '@webmcp-in-practice/webmcp-kit';
import { useEffect, useState } from 'react';

/** "Your assistant is using find_seats" while a tool runs: plain text in the header, no badge. */
export function AgentActivity() {
  const [running, setRunning] = useState<Map<number, string>>(new Map());
  useEffect(
    () =>
      onToolActivity((event) => {
        if (event.type === 'start') setRunning((m) => new Map(m).set(event.id, event.tool));
        if (event.type === 'end')
          setTimeout(
            () =>
              setRunning((m) => {
                const next = new Map(m);
                next.delete(event.id);
                return next;
              }),
            700,
          );
      }),
    [],
  );
  const names = [...new Set(running.values())];
  if (!names.length) return null;
  return (
    <span className="truncate text-sm font-semibold text-blue animate-in fade-in-0" data-testid="agent-activity" title={names.join(', ')} aria-live="polite">
      Your assistant<span className="hidden font-normal xl:inline"> is using {names.join(', ')}</span>
      <span className="xl:hidden">…</span>
    </span>
  );
}
