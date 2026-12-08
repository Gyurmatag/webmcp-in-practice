'use client';

import { onToolActivity } from '@webmcp-in-practice/webmcp-kit';
import { useEffect, useState } from 'react';

/** "Assistant · find_free_slots…" while a tool runs, so the user sees the agent at work. */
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
            600,
          );
      }),
    [],
  );
  const names = [...new Set(running.values())];
  if (!names.length) return null;
  return (
    <span className="flex items-center gap-2 rounded-full bg-blue px-3 py-1 text-xs font-bold text-white shadow-sm animate-in fade-in-0 zoom-in-95" data-testid="agent-activity">
      <span className="size-2 animate-pulse rounded-full bg-white" />
      Assistant · {names.join(', ')}
    </span>
  );
}
