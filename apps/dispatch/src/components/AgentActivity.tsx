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
    <span
      className="flex h-7 shrink-0 items-center gap-2 rounded-full bg-blue px-3 text-xs font-bold whitespace-nowrap text-white shadow-sm animate-in fade-in-0 zoom-in-95"
      data-testid="agent-activity"
      title={names.join(', ')}
    >
      <span className="size-2 animate-pulse rounded-full bg-white" />
      {/* The tool names only where the header has room for them (1280 px and wider). */}
      Assistant<span className="hidden xl:inline"> · {names.join(', ')}</span>
    </span>
  );
}
