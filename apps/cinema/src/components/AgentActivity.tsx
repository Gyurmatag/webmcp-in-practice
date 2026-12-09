'use client';

import { onToolActivity } from '@webmcp-in-practice/webmcp-kit';
import { useEffect, useState } from 'react';

/** "Your assistant is using find_seats" while a tool runs: plain text in the header, no badge. Shorter, never cut off, when the header is narrow. */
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
    <span className="shrink-0 whitespace-nowrap text-sm font-semibold text-assistant-on-navy animate-in fade-in-0" data-testid="agent-activity" title={names.join(', ')} aria-live="polite">
      <span className="xl:hidden">Assistant working</span>
      <span className="hidden xl:inline">
        Your assistant <span className="font-normal">is using {names.join(', ')}</span>
      </span>
    </span>
  );
}
