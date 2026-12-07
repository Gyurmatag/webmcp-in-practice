'use client';

import { getModelContext } from '@webmcp-in-practice/webmcp-kit';
import { useEffect, useState } from 'react';

/** Shows which WebMCP tools this page exposes right now. Changes as you navigate. */
export function ToolBadge() {
  const [tools, setTools] = useState<string[] | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const mc = getModelContext();
    if (!mc || typeof mc.getTools !== 'function') return;
    let alive = true;
    const refresh = () =>
      mc
        .getTools()
        .then((list) => alive && setTools(list.map((t) => t.name).sort()))
        .catch(() => alive && setTools([]));
    refresh();
    mc.addEventListener('toolchange', refresh);
    const timer = setTimeout(refresh, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
      mc.removeEventListener('toolchange', refresh);
    };
  }, []);

  if (tools === null)
    return (
      <span className="rounded-full border border-line px-3 py-1 text-xs font-semibold text-muted" title="This browser does not expose WebMCP">
        WebMCP off
      </span>
    );

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold"
        data-testid="tool-badge"
      >
        <span className="h-2 w-2 rounded-full bg-green" />
        WebMCP · {tools.length} {tools.length === 1 ? 'tool' : 'tools'}
      </button>
      {open && (
        <div className="absolute top-9 right-0 z-40 w-64 rounded-xl border border-line bg-white p-3 text-sm">
          <div className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Tools on this page</div>
          {tools.length === 0 ? (
            <div className="text-muted">None</div>
          ) : (
            <ul className="space-y-1 font-mono text-[13px]">
              {tools.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
